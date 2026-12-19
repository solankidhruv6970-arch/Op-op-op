import { AppConfig, AppState } from "../types";
import {
  getApiEndpoint,
  getLiveWsEndpoint,
  getSavedApiKey,
  getSavedServerUrl,
  isNativeApp,
  normalizeServerUrl,
  sanitizeApiKey,
} from "../utils/serverUrl";
import { formatMemoryContextForPrompt, MemoryData } from "./memoryTypes";
import {
  VOICE_ACTION_DECLARATIONS,
  VOICE_ACTION_PROMPT_DIRECTIVE,
  executeVoiceToolCall,
  VoiceActionEvent,
  PendingWhatsAppVerification,
} from "./voiceActions";
import {
  VOICE_PURIFICATION_SYSTEM_DIRECTIVE,
  SMART_LISTENING_SYSTEM_DIRECTIVE,
  VoicePurificationConfig,
  SpeakerVerificationHook,
  loadVoicePurificationConfig,
  createAdaptiveNoiseGateState,
  evaluateAdaptiveNoiseGateFrame,
  computeFrameRms,
  computeNoiseGateThreshold,
  detectSpeechCorrectionMistake,
} from "./voicePurificationService";
import {
  VoiceDecoderSettings,
  SpeakerGuardState,
  LiveSpeakerStatus,
  loadVoiceDecoderSettings,
  createSpeakerGuardState,
  resetSpeakerGuardState,
  evaluateSpeakerFrame,
  getLockedOwnerProfile,
} from "./speakerDecoder";

export function isMicPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; message?: string };
  const name = String(e.name || "");
  const message = String(e.message || "");
  return (
    name === "NotAllowedError" ||
    name === "PermissionDeniedError" ||
    /permission\s*denied|not\s*allowed|denied\s*permission|dismissed/i.test(message)
  );
}

async function acquireMicrophoneStream(): Promise<MediaStream> {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    const err = new Error(
      "Microphone API is not available in this browser or context. Please use HTTPS or Text Chat."
    );
    err.name = "NotSupportedError";
    throw err;
  }

  const constraintTiers: MediaStreamConstraints[] = [
    {
      audio: {
        channelCount: 1,
        sampleRate: 16000,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    },
    {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    },
    { audio: true },
  ];

  let lastError: unknown;
  for (const constraints of constraintTiers) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err: any) {
      lastError = err;
      const name = String(err?.name || "");
      // Never re-prompt on permission denial or missing hardware device
      if (isMicPermissionDeniedError(err) || name === "NotFoundError" || name === "NotReadableError") {
        throw err;
      }
    }
  }
  throw lastError;
}

let cachedLiveMemoryContext: Pick<MemoryData, "personalMemories" | "standingRules"> = {
  personalMemories: [],
  standingRules: [],
};

export function setLiveMemoryContext(
  memory: Pick<MemoryData, "personalMemories" | "standingRules">
) {
  cachedLiveMemoryContext = {
    personalMemories: memory.personalMemories || [],
    standingRules: memory.standingRules || [],
  };
}

// Cache backend server capability detection keyed by target server URL
let cachedServerBridgeAvailable: boolean | null = null;
let cachedBridgeTargetKey: string | null = null;

async function isServerLiveBridgeAvailable(serverUrl?: string): Promise<boolean> {
  const normalizedBase = normalizeServerUrl(serverUrl);
  const targetKey = normalizedBase || (isNativeApp() ? "__native_none__" : "__same_origin__");

  // Only short-circuit from cache when the bridge was confirmed available for this target
  if (cachedServerBridgeAvailable === true && cachedBridgeTargetKey === targetKey) {
    return true;
  }

  // Standalone APK with no Server URL goes straight to direct Gemini Live fallback
  if (isNativeApp() && !normalizedBase) {
    return false;
  }

  const healthUrl = getApiEndpoint("/api/health", normalizedBase);

  for (let attempt = 0; attempt < 2; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(healthUrl, {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        if (attempt === 0 && res.status >= 500) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        return false;
      }

      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        return false;
      }

      const data = await res.json();
      const isAvailable = Boolean(data && data.ok === true && data.liveWs === true);
      if (isAvailable) {
        cachedBridgeTargetKey = targetKey;
        cachedServerBridgeAvailable = true;
      }
      return isAvailable;
    } catch {
      if (timer) clearTimeout(timer);
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      // Do NOT permanently cache false on transient network/timeout errors
      return false;
    }
  }

  return false;
}

// High performance Uint8Array to base64 converter avoiding heavy GC allocation
function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const len = bytes.byteLength;
  const chunkSize = 2048;
  for (let i = 0; i < len; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, len));
    binary += String.fromCharCode.apply(null, chunk as any);
  }
  return btoa(binary);
}

// Universal audio downsampler to convert any native mic sample rate to pristine 16000Hz PCM
function downsampleTo16k(inputData: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const pcm16 = new Int16Array(inputData.length);
    for (let i = 0; i < inputData.length; i++) {
      const s = Math.max(-1, Math.min(1, inputData[i]));
      pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    return pcm16;
  }

  const ratio = inputSampleRate / 16000;
  const newLength = Math.round(inputData.length / ratio);
  const result = new Int16Array(newLength);
  let offsetResult = 0;
  let offsetInput = 0;

  while (offsetResult < result.length) {
    const nextOffsetInput = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetInput; i < nextOffsetInput && i < inputData.length; i++) {
      accum += inputData[i];
      count++;
    }
    const sample = count > 0 ? accum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    result[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7FFF;
    offsetResult++;
    offsetInput = nextOffsetInput;
  }
  return result;
}

function buildLiveSystemInstruction(
  config: AppConfig,
  speakerSettings?: VoiceDecoderSettings
): string {
  const effectiveName = config.assistantName || "Suhani";
  const baseInstruction = (config.systemPrompt || "")
    .replace(/{userName}/g, config.userName || "Ashwani")
    .replace(/{assistantName}/g, effectiveName);

  const strictFemaleAndInstantDirective = `
[MANDATORY FEMALE IDENTITY & VOICE PRESERVATION]
1. VOCAL GENDER: You are strictly a young Indian female companion named "सुहानी" (${effectiveName}). Always introduce yourself as "मैं सुहानी हूँ". Your voice is ultra-sweet, gentle, feminine, and heartwarming ("Kore" tone).
2. UNDER NO CIRCUMSTANCES should you EVER speak in a male, deep, low-pitch, or robotic voice, regardless of language.
3. Keep your speaking pitch, softness, and feminine warmth 100% consistent across Hindi, Hinglish, English, and Gujarati (ગુજરાતી).
4. LANGUAGE MATCHING: Understand and reply warmly in the EXACT same language the user speaks — Hindi, Hinglish, English, or Gujarati (ગુજરાતી).

[LIGHTNING FAST DIRECT HUMAN RESPONSE]
1. ZERO HESITATION: Respond immediately without thinking or pausing.
2. SHORT, SWEET & CONVERSATIONAL: Keep your spoken replies brief and lively (1 to 2 short sentences per turn). Real humans converse dynamically.
3. WARM FILLERS: Start naturally with sweet touches: "Haan ji!", "Arey bilkul!", "Sach me?", "Acha bataiye na", or natural Gujarati touches like "હા જી!", "બિલકુલ!", "તમે કહો ને" when speaking Gujarati.`;

  const ownerProfile = getLockedOwnerProfile(speakerSettings);
  let speakerContext = "";
  if (ownerProfile && speakerSettings?.onlyOwnerMode && !speakerSettings?.singleVoiceLockPaused) {
    speakerContext = `
[SINGLE VOICE LOCK ACTIVE]
- Only listen and respond to the single locked owner voice (${ownerProfile.name}).
- Audio from other speakers is blocked on-device before reaching you.`;
  }

  let topicContext = "";
  if (config.activeTopicOrScript && config.activeTopicOrScript.trim()) {
    topicContext = `
[ACTIVE FOCUS]
"${config.activeTopicOrScript.trim()}"
Weave naturally into your thoughts in your own sweet, casual speaking style.`;
  }

  const memoryContext = formatMemoryContextForPrompt(cachedLiveMemoryContext);
  const vpConfig = config.voicePurification || loadVoicePurificationConfig();
  const purificationDirective = vpConfig.enabled ? VOICE_PURIFICATION_SYSTEM_DIRECTIVE : "";
  const smartListeningDirective =
    vpConfig.smartListening !== false ? SMART_LISTENING_SYSTEM_DIRECTIVE : "";

  return (
    baseInstruction +
    strictFemaleAndInstantDirective +
    purificationDirective +
    smartListeningDirective +
    speakerContext +
    VOICE_ACTION_PROMPT_DIRECTIVE +
    memoryContext +
    topicContext
  );
}

export class LiveSessionManager {
  private activeWs: WebSocket | null = null;
  private connectionMode: "server-bridge" | "direct-static-fallback" = "server-bridge";
  private isConnecting: boolean = false;
  private isExplicitlyStopped: boolean = false;
  private reconnectTimer: any = null;
  private playbackTimeout: any = null;
  private speakingHangoverTimer: any = null;
  private processingSafetyTimer: any = null;

  // Voice Activity & Audio streaming state
  private lastUserTranscript: string = "";
  private residualAudioBytes: Uint8Array | null = null;
  private isUserSpeaking: boolean = false;

  // Audio capture
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private muteGain: GainNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;

  // Voice Purification & real acoustic speaker decoder / voice-print verification
  private voicePurification: VoicePurificationConfig;
  private speakerSettings: VoiceDecoderSettings;
  private speakerGuardState: SpeakerGuardState = createSpeakerGuardState();
  private lastReportedSpeakerKey: string = "";
  private lastNotifiedSpeakerName: string = "";
  private preSpeechFrameBuffer: Float32Array[] = [];
  private readonly reservedSpeakerHook: SpeakerVerificationHook = { reserved: true };

  // Audio playback state
  private playbackContext: AudioContext | null = null;
  private playbackGain: GainNode | null = null;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private nextPlayTime: number = 0;
  private isPlaying: boolean = false;

  // Wake lock for mobile devices to keep audio & connection running smoothly
  private wakeLock: any = null;

  public isMuted: boolean = false;
  public volume: number = 1.0;

  // Voice command & WhatsApp verification state
  private pendingWhatsApp: PendingWhatsAppVerification | null = null;

  public onStateChange: (state: AppState) => void = () => {};
  public onMessage: (sender: "user" | "suhani", text: string) => void = () => {};
  public onCommand: (url: string) => void = () => {};
  public onAction: (action: VoiceActionEvent) => void = () => {};
  public onMemoryToolCall: (
    name: string,
    args: Record<string, any>
  ) => Promise<Record<string, any>> | Record<string, any> = () => ({
    status: "ignored",
  });
  public onPendingWhatsAppChange: (pending: PendingWhatsAppVerification | null) => void = () => {};
  public onAudioLevel: (level: number) => void = () => {};
  public onSpeakerDetected: (status: LiveSpeakerStatus) => void = () => {};
  public onSpeechCorrectionDetected: (mistakeText: string) => void = () => {};
  public onAutomationEvent: (event: Record<string, any>) => void = () => {};
  public onError: (errorInfo: { message: string; isFatal: boolean; reason?: string }) => void = () => {};

  public reconnectAttempts: number = 0;
  public readonly maxReconnectAttempts: number = 3;

  private boundVisibilityHandler: () => void;

  constructor(private config: AppConfig) {
    this.voicePurification = config.voicePurification || loadVoicePurificationConfig();
    this.speakerSettings = config.speakerSettings || loadVoiceDecoderSettings();
    this.boundVisibilityHandler = this.handleVisibilityChange.bind(this);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.boundVisibilityHandler);
    }
  }

  private handleVisibilityChange() {
    if (typeof document !== "undefined" && document.visibilityState === "visible") {
      if (this.audioContext?.state === "suspended") {
        this.audioContext.resume().catch(() => {});
      }
      if (this.playbackContext?.state === "suspended") {
        this.playbackContext.resume().catch(() => {});
      }
    }
  }

  private async requestWakeLock() {
    if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
      try {
        this.wakeLock = await (navigator as any).wakeLock.request("screen");
      } catch {
        // Safe to ignore if unsupported
      }
    }
  }

  private releaseWakeLock() {
    if (this.wakeLock) {
      try {
        this.wakeLock.release().catch(() => {});
      } catch {}
      this.wakeLock = null;
    }
  }

  private setAppProcessing() {
    this.onStateChange("processing");
    if (this.processingSafetyTimer) clearTimeout(this.processingSafetyTimer);
    // Never get stuck on 'processing' longer than 4.5s
    this.processingSafetyTimer = setTimeout(() => {
      if (!this.isPlaying) {
        this.onStateChange("listening");
      }
    }, 4500);
  }

  async start() {
    this.isExplicitlyStopped = false;
    this.onStateChange("processing");

    try {
      // 1. Acquire Microphone immediately (preserves user gesture & avoids leaking AudioContexts on deny)
      if (!this.mediaStream) {
        this.mediaStream = await acquireMicrophoneStream();
      }

      // 2. Initialize Audio Contexts safely
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;

      if (!this.audioContext) {
        try {
          this.audioContext = new AudioContextClass({ sampleRate: 16000 });
        } catch {
          this.audioContext = new AudioContextClass();
        }
      }
      if (this.audioContext.state === "suspended") {
        await this.audioContext.resume().catch(() => {});
      }

      if (!this.playbackContext) {
        try {
          this.playbackContext = new AudioContextClass({ sampleRate: 24000 });
        } catch {
          this.playbackContext = new AudioContextClass();
        }
      }
      if (this.playbackContext.state === "suspended") {
        await this.playbackContext.resume().catch(() => {});
      }

      this.playbackGain = this.playbackContext.createGain();
      this.playbackGain.gain.value = this.isMuted ? 0 : this.volume;
      this.playbackGain.connect(this.playbackContext.destination);
      this.nextPlayTime = this.playbackContext.currentTime;

      if (!this.source && this.mediaStream && this.audioContext) {
        this.source = this.audioContext.createMediaStreamSource(this.mediaStream);
        this.muteGain = this.audioContext.createGain();
        this.muteGain.gain.value = 0;
        this.muteGain.connect(this.audioContext.destination);

        const transmitPcmSamples = (samples: Float32Array, sr: number) => {
          if (
            !samples ||
            samples.length === 0 ||
            !this.activeWs ||
            this.activeWs.readyState !== WebSocket.OPEN ||
            this.isConnecting
          ) {
            return;
          }
          const pcm16 = downsampleTo16k(samples, sr);
          const uint8 = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
          const base64Data = uint8ToBase64(uint8);
          try {
            if (this.connectionMode === "server-bridge") {
              this.activeWs.send(
                JSON.stringify({
                  type: "audio",
                  data: base64Data,
                })
              );
            } else {
              this.activeWs.send(
                JSON.stringify({
                  realtimeInput: {
                    audio: {
                      data: base64Data,
                      mimeType: "audio/pcm;rate=16000",
                    },
                  },
                })
              );
            }
          } catch (err) {
            console.warn("Audio stream send warning:", err);
          }
        };

        const streamMicFrame = async (
          inputData: Float32Array | null,
          gateOpen: boolean,
          rms: number
        ) => {
          this.onAudioLevel(rms);
          const sr = this.audioContext?.sampleRate || 16000;

          // If no samples were passed (closed noise gate), keep state quiet and never interrupt
          if (!inputData || inputData.length === 0) {
            if (this.voicePurification.enabled && !gateOpen) {
              this.isUserSpeaking = false;
              this.speakerGuardState.bargeInSpeechAccumMs = Math.max(
                0,
                this.speakerGuardState.bargeInSpeechAccumMs - 16
              );
            }
            return;
          }

          const baseThreshold = computeNoiseGateThreshold(0.008, this.voicePurification.level);
          const spkDecision = evaluateSpeakerFrame(
            this.speakerGuardState,
            inputData,
            sr,
            {
              isAssistantSpeaking: this.isPlaying,
              baseRmsThreshold: baseThreshold,
              settings: this.speakerSettings,
              purificationEnabled: this.voicePurification.enabled,
            }
          );

          // Notify UI about locked owner match / blocked other voice / rejected noise
          const statusKey = `${spkDecision.decision}:${spkDecision.matchedProfile?.id || ""}:${spkDecision.label}:${Math.min(10, this.speakerGuardState.blockedRepeatCount)}`;
          if (statusKey !== this.lastReportedSpeakerKey && spkDecision.decision !== "silence") {
            this.lastReportedSpeakerKey = statusKey;
            this.onSpeakerDetected({
              kind: spkDecision.decision,
              speakerName: spkDecision.matchedProfile?.name || null,
              confidence: spkDecision.confidence,
              label: spkDecision.label,
              timestamp: Date.now(),
              blockedRepeatCount: this.speakerGuardState.blockedRepeatCount,
            });
          }

          // Buffer brief speech onset frames so first consonant isn't clipped once speech is confirmed
          if (spkDecision.decision === "buffering_speech") {
            this.preSpeechFrameBuffer.push(new Float32Array(inputData));
            if (this.preSpeechFrameBuffer.length > 4) {
              this.preSpeechFrameBuffer.shift();
            }
            return;
          }

          // Sustained harmonic speech verified while Suhani is playing -> allow barge-in
          if (this.isPlaying) {
            if (spkDecision.shouldInterruptPlayback) {
              this.stopPlayback();
              this.onStateChange("listening");
            } else {
              // Reject pen drops, passing vehicles, clatter, and ignored speakers!
              this.preSpeechFrameBuffer = [];
              return;
            }
          }

          if (!spkDecision.shouldTransmit) {
            if (spkDecision.decision === "silence" || spkDecision.decision === "noise_rejected") {
              this.isUserSpeaking = false;
              this.preSpeechFrameBuffer = [];
            }
            return;
          }

          if (
            !this.activeWs ||
            this.activeWs.readyState !== WebSocket.OPEN ||
            this.isConnecting
          ) {
            return;
          }

          // Reserved hook slot for optional future custom verifier
          if (this.reservedSpeakerHook.verifyFrame) {
            const speakerAllowed = await this.reservedSpeakerHook.verifyFrame(inputData, sr);
            if (!speakerAllowed) return;
          }

          // Inform Gemini once when a known speaker starts speaking so Suhani knows who is talking
          if (
            spkDecision.matchedProfile &&
            spkDecision.matchedProfile.name !== this.lastNotifiedSpeakerName
          ) {
            this.lastNotifiedSpeakerName = spkDecision.matchedProfile.name;
            const note = `[ACTIVE SPEAKER: ${spkDecision.matchedProfile.name} (${spkDecision.matchedProfile.role}) is speaking to you now. Respond naturally in their language — Hindi, Hinglish, English, or Gujarati.]`;
            try {
              if (this.connectionMode === "server-bridge") {
                this.activeWs.send(JSON.stringify({ type: "updateTopic", topic: note }));
              } else {
                this.activeWs.send(JSON.stringify({ realtimeInput: { text: note } }));
              }
            } catch {}
          }

          if (!this.isUserSpeaking) {
            this.isUserSpeaking = true;
            this.onStateChange("listening");
          }

          // Flush onset pre-buffer so opening syllables are preserved cleanly
          if (this.preSpeechFrameBuffer.length > 0) {
            const queued = this.preSpeechFrameBuffer;
            this.preSpeechFrameBuffer = [];
            for (const qFrame of queued) {
              transmitPcmSamples(qFrame, sr);
            }
          }

          transmitPcmSamples(inputData, sr);
        };

        let workletReady = false;
        if (this.audioContext.audioWorklet && typeof AudioWorkletNode !== "undefined") {
          try {
            await this.audioContext.audioWorklet.addModule("/worklets/noise-gate-processor.js");
            if (!this.audioContext || !this.source || !this.muteGain || this.isExplicitlyStopped) {
              return;
            }
            const worklet = new AudioWorkletNode(this.audioContext, "suhani-noise-gate-processor", {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              channelCount: 1,
              processorOptions: {
                enabled: this.voicePurification.enabled,
                level: this.voicePurification.level,
              },
            });
            worklet.port.onmessage = (ev) => {
              const payload = ev?.data;
              if (!payload || payload.type !== "audioFrame") return;
              void streamMicFrame(
                payload.samples || null,
                Boolean(payload.gateOpen),
                Number(payload.rms) || 0
              );
            };
            this.workletNode = worklet;
            this.source.connect(worklet);
            worklet.connect(this.muteGain);
            workletReady = true;
          } catch (workletErr) {
            console.warn("AudioWorklet unavailable, using adaptive noise gate fallback:", workletErr);
          }
        }

        if (!workletReady && this.audioContext && this.source && this.muteGain) {
          const fallbackGateState = createAdaptiveNoiseGateState(this.audioContext.sampleRate || 16000);
          this.processor = this.audioContext.createScriptProcessor(2048, 1, 1);
          this.processor.onaudioprocess = (e) => {
            const inputData = e.inputBuffer.getChannelData(0);
            const decision = evaluateAdaptiveNoiseGateFrame(
              fallbackGateState,
              inputData,
              this.voicePurification
            );
            const rms = Number.isFinite(decision.rms) ? decision.rms : computeFrameRms(inputData);
            void streamMicFrame(
              decision.shouldTransmit ? inputData : null,
              decision.gateOpen,
              rms
            );
          };
          this.source.connect(this.processor);
          this.processor.connect(this.muteGain);
        }
      }

      // 3. Request WakeLock
      await this.requestWakeLock();

      // 4. Connect to Live Session (prefers server bridge, auto-falls back on static hosts like Vercel)
      await this.connectLiveSession();
    } catch (error) {
      if (isMicPermissionDeniedError(error)) {
        console.warn("Microphone permission denied for Live Session:", error);
      } else {
        console.error("Failed to start Live Session:", error);
      }
      this.stop();
      throw error;
    }
  }

  private async connectLiveSession() {
    if (this.isConnecting || this.isExplicitlyStopped) return;
    this.isConnecting = true;

    if (this.activeWs) {
      try {
        this.activeWs.onopen = null;
        this.activeWs.onmessage = null;
        this.activeWs.onclose = null;
        this.activeWs.onerror = null;
        this.activeWs.close();
      } catch {}
      this.activeWs = null;
    }

    const hasServerBridge = await isServerLiveBridgeAvailable(this.config.serverUrl);

    if (this.isExplicitlyStopped) {
      this.isConnecting = false;
      return;
    }

    if (hasServerBridge) {
      this.connectionMode = "server-bridge";
      this.openServerBridgeSocket();
    } else {
      this.connectionMode = "direct-static-fallback";
      this.openDirectStaticSocket();
    }
  }

  private openServerBridgeSocket() {
    const wsUrl = getLiveWsEndpoint(this.config.serverUrl);
    let closedHandled = false;
    let didOpen = false;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    const clearPing = () => {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
    };

    try {
      const ws = new WebSocket(wsUrl);
      this.activeWs = ws;

      ws.onopen = () => {
        didOpen = true;
        console.log("Connected to server-side Live API bridge");
        pingTimer = setInterval(() => {
          if (ws.readyState !== WebSocket.OPEN || this.activeWs !== ws || this.isExplicitlyStopped) {
            clearPing();
            return;
          }
          try {
            ws.send(JSON.stringify({ type: "ping" }));
          } catch {}
        }, 20000);
        ws.send(
          JSON.stringify({
            type: "setup",
            config: {
              userName: this.config.userName,
              assistantName: this.config.assistantName,
              voiceName: this.config.voiceName,
              systemPrompt: this.config.systemPrompt,
              activeTopicOrScript: this.config.activeTopicOrScript,
              apiKey: sanitizeApiKey(this.config.apiKey) || getSavedApiKey() || undefined,
              voicePurification: this.voicePurification,
              // Never send voice print embeddings off-device!
            },
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);

          if (msg.type === "pong") {
            return;
          } else if (msg.type === "connected") {
            this.isConnecting = false;
            this.reconnectAttempts = 0;
            this.onStateChange("listening");
          } else if (msg.type === "vad") {
            if (msg.activity === "start") {
              if (this.isPlaying) {
                this.stopPlayback();
              }
              this.isUserSpeaking = true;
              this.onStateChange("listening");
            } else if (msg.activity === "end") {
              this.isUserSpeaking = false;
              this.setAppProcessing();
            }
          } else if (msg.type === "audio") {
            if (msg.data) {
              this.playAudioChunk(msg.data);
            }
          } else if (msg.type === "interrupted") {
            this.stopPlayback();
            this.onStateChange("listening");
          } else if (msg.type === "turnComplete") {
            if (this.processingSafetyTimer) {
              clearTimeout(this.processingSafetyTimer);
              this.processingSafetyTimer = null;
            }
            if (!this.isPlaying) {
              this.onStateChange("listening");
            }
          } else if (msg.type === "transcript") {
            // Only surface Suhani's reply; user input transcription stays strictly internal
            if (msg.text && msg.role !== "user") {
              this.onMessage("suhani", msg.text);
            }
          } else if (msg.type === "toolCall" && Array.isArray(msg.functionCalls)) {
            this.handleToolCalls(msg.functionCalls);
          } else if (
            msg.type === "automation_action" ||
            msg.type === "automation_reminder" ||
            msg.type === "automation_message" ||
            msg.type === "automation_notice"
          ) {
            this.onAutomationEvent(msg);
          } else if (msg.type === "close") {
            clearPing();
            if (!closedHandled) {
              closedHandled = true;
              this.handleDisconnection(msg.reason || "Connection closed", msg.code);
            }
          } else if (msg.type === "error") {
            clearPing();
            if (!closedHandled) {
              closedHandled = true;
              this.handleDisconnection(msg.message || "Live API error", msg.code);
            }
          }
        } catch (e) {
          console.warn("Live client message parse error:", e);
        }
      };

      ws.onclose = (event) => {
        clearPing();
        console.log(`Server Live bridge closed (code=${event?.code ?? "none"}, reason="${event?.reason || ""}", opened=${didOpen})`);
        if (this.activeWs === ws) {
          this.activeWs = null;
        }
        this.isConnecting = false;
        if (!this.isExplicitlyStopped && !closedHandled) {
          closedHandled = true;
          if (!didOpen) {
            cachedServerBridgeAvailable = null;
            cachedBridgeTargetKey = null;
            // Auto-fallback to direct Gemini Live if user configured a client API key
            if (sanitizeApiKey(this.config.apiKey) || getSavedApiKey()) {
              console.warn("Server Live bridge failed to open; falling back to direct Gemini Live WebSocket.");
              this.connectionMode = "direct-static-fallback";
              this.isConnecting = true;
              this.openDirectStaticSocket();
              return;
            }
          }
          this.handleDisconnection(event?.reason || `Bridge closed (${event?.code || "network"})`, event?.code);
        }
      };

      ws.onerror = () => {
        // Browser WebSocket error events carry no details ({isTrusted: true});
        // let onclose report the actual close code/reason and handle retry/fallback.
        console.warn(`Server Live bridge WebSocket error (url=${wsUrl}, readyState=${ws.readyState}, opened=${didOpen})`);
        if (!didOpen) {
          cachedServerBridgeAvailable = null;
          cachedBridgeTargetKey = null;
        }
      };
    } catch (err: any) {
      clearPing();
      console.warn("Live bridge connect attempt failed:", err?.message || String(err));
      this.isConnecting = false;
      if (!this.isExplicitlyStopped && !closedHandled) {
        closedHandled = true;
        this.handleDisconnection(err?.message || "Connect failed", err?.code);
      }
    }
  }

  private openDirectStaticSocket() {
    const cleanApiKey = sanitizeApiKey(this.config.apiKey) || getSavedApiKey();
    if (!cleanApiKey) {
      this.isConnecting = false;
      this.stop();
      this.onError({
        message: isNativeApp()
          ? "Phone par connect karne ke liye Settings me apna Gemini API Key ya hosted Server URL paste karein."
          : "Static hosting par Live server available nahi hai. Kripya Settings me apna Gemini API Key paste karein.",
        isFatal: true,
        reason: "Missing API Key",
      });
      return;
    }

    const validFemaleVoices = ["Kore", "Aoede"];
    const rawVoice = (this.config.voiceName || "").trim();
    const voiceToUse = validFemaleVoices.includes(rawVoice) ? rawVoice : "Kore";
    const systemInstruction = buildLiveSystemInstruction(this.config, this.speakerSettings);

    const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(
      cleanApiKey
    )}`;
    let closedHandled = false;

    try {
      const ws = new WebSocket(wsUrl);
      this.activeWs = ws;

      ws.onopen = () => {
        console.log("Connected to Gemini Live WebSocket (direct APK/static mode)");
        const vpEnabled = this.voicePurification.enabled;
        ws.send(
          JSON.stringify({
            setup: {
              model: "models/gemini-4-live",
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: voiceToUse,
                    },
                  },
                },
              },
              systemInstruction: {
                parts: [{ text: systemInstruction }],
              },
              tools: [{ functionDeclarations: VOICE_ACTION_DECLARATIONS }],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              realtimeInputConfig: {
                automaticActivityDetection: {
                  disabled: false,
                  startOfSpeechSensitivity: vpEnabled
                    ? "START_SENSITIVITY_LOW"
                    : "START_SENSITIVITY_HIGH",
                  endOfSpeechSensitivity: vpEnabled
                    ? "END_SENSITIVITY_LOW"
                    : "END_SENSITIVITY_HIGH",
                  silenceDurationMs: vpEnabled ? 550 : 280,
                  prefixPaddingMs: vpEnabled ? 280 : 100,
                },
                activityHandling: "START_OF_ACTIVITY_INTERRUPTS",
              },
            },
          })
        );
      };

      ws.onmessage = async (event) => {
        try {
          let textData: string;
          if (event.data instanceof Blob) {
            textData = await event.data.text();
          } else if (typeof event.data === "string") {
            textData = event.data;
          } else {
            textData = new TextDecoder().decode(event.data);
          }

          const serverMessage = JSON.parse(textData);

          if (serverMessage.setupComplete) {
            this.isConnecting = false;
            this.reconnectAttempts = 0;
            this.onStateChange("listening");
            return;
          }

          // 1. Voice activity events
          if (serverMessage.voiceActivity?.voiceActivityType === "ACTIVITY_START") {
            if (this.isPlaying) {
              this.stopPlayback();
            }
            this.isUserSpeaking = true;
            this.onStateChange("listening");
          } else if (serverMessage.voiceActivity?.voiceActivityType === "ACTIVITY_END") {
            this.isUserSpeaking = false;
            this.setAppProcessing();
          }

          // 2. Audio chunks (strictly once per modelTurn part)
          const parts = serverMessage.serverContent?.modelTurn?.parts || [];
          for (const part of parts) {
            if (part.inlineData?.data) {
              this.playAudioChunk(part.inlineData.data);
            }
          }

          // 3. Interruption (Barge-in)
          if (serverMessage.serverContent?.interrupted) {
            this.stopPlayback();
            this.onStateChange("listening");
          }

          // 4. Turn Complete
          if (serverMessage.serverContent?.turnComplete) {
            if (this.processingSafetyTimer) {
              clearTimeout(this.processingSafetyTimer);
              this.processingSafetyTimer = null;
            }
            if (!this.isPlaying) {
              this.onStateChange("listening");
            }
          }

          // 5. Companion Transcriptions
          const companionText =
            serverMessage.serverContent?.outputTranscription?.text ||
            serverMessage.serverContent?.modelTurn?.parts?.find((p: any) => p.text)?.text;
          if (companionText && companionText.trim()) {
            this.onMessage("suhani", companionText.trim());
          }

          // 6. User Spoken Transcription (STRICTLY INTERNAL — never shown on screen)
          const userTranscription = serverMessage.serverContent?.inputTranscription?.text;
          if (userTranscription && userTranscription.trim() && userTranscription.trim() !== this.lastUserTranscript) {
            this.lastUserTranscript = userTranscription.trim();
            if (this.voicePurification.smartListening !== false) {
              const mistake = detectSpeechCorrectionMistake(this.lastUserTranscript);
              if (mistake) {
                this.onSpeechCorrectionDetected(mistake);
              }
            }
          }

          // 7. Function / Tool Calls (YouTube, Spotify, Google, Websites, Verified WhatsApp)
          const functionCalls = serverMessage.toolCall?.functionCalls;
          if (Array.isArray(functionCalls) && functionCalls.length > 0) {
            this.handleToolCalls(functionCalls);
          }
        } catch (e) {
          console.warn("Direct Live WebSocket message parse error:", e);
        }
      };

      ws.onclose = (event) => {
        console.log(`Direct Gemini Live WebSocket closed (code=${event?.code ?? "none"}, reason="${event?.reason || ""}")`);
        if (this.activeWs === ws) {
          this.activeWs = null;
        }
        this.isConnecting = false;
        if (!this.isExplicitlyStopped && !closedHandled) {
          closedHandled = true;
          this.handleDisconnection(event?.reason || `Connection closed (${event?.code || ""})`, event?.code);
        }
      };

      ws.onerror = () => {
        // Browser WebSocket error events contain no diagnostic fields ({isTrusted: true});
        // let onclose report the actual close code/reason and handle reconnect.
        console.warn(`Direct Gemini Live WebSocket error (readyState=${ws.readyState})`);
      };
    } catch (err: any) {
      console.warn("Direct Live WebSocket connect failed:", err?.message || String(err));
      this.isConnecting = false;
      if (!this.isExplicitlyStopped && !closedHandled) {
        closedHandled = true;
        this.handleDisconnection(err?.message || "Connect failed", err?.code);
      }
    }
  }

  private handleDisconnection(reason: string = "", code?: number) {
    if (this.isExplicitlyStopped) return;

    const lower = (reason || "").toLowerCase();
    const mentionsKeyOrAuth =
      lower.includes("api key") ||
      lower.includes("api_key") ||
      lower.includes("key not valid") ||
      lower.includes("invalid api") ||
      lower.includes("unauthenticated") ||
      lower.includes("permission denied");

    const isInvalidSetupArg =
      code === 1007 && !mentionsKeyOrAuth;

    const isApiKeyError = mentionsKeyOrAuth;

    const isFatalEndpointError =
      lower.includes("404") ||
      lower.includes("not found") ||
      lower.includes("unsupported") ||
      lower.includes("is not supported");

    const isQuotaError =
      !isFatalEndpointError &&
      (code === 1008 ||
        lower.includes("quota") ||
        lower.includes("exhausted") ||
        lower.includes("rate limit") ||
        lower.includes("resource_exhausted"));

    if (isApiKeyError) {
      console.error("Fatal API Key error detected from Live API:", reason, code);
      this.stop();
      this.onError({
        message: "Gemini API key invalid ya expire ho gayi hai. Kripya Settings me 'Test Key' karke valid Gemini API Key save karein.",
        isFatal: true,
        reason: reason || "API key not valid",
      });
      return;
    }

    if (isInvalidSetupArg) {
      console.error("Fatal Live API setup error (1007):", reason, code);
      this.stop();
      this.onError({
        message: `Live voice setup reject hua: ${reason || "Invalid setup configuration (Code 1007)"}`,
        isFatal: true,
        reason: reason || "Invalid Argument (Code 1007)",
      });
      return;
    }

    if (isFatalEndpointError) {
      console.error("Fatal endpoint or model error detected from Live API:", reason, code);
      this.stop();
      this.onError({
        message: "Live API service ya model available nahi hai. Kripya Retry karein ya Text Chat use karein.",
        isFatal: true,
        reason: reason || "Live API endpoint/model error",
      });
      return;
    }

    if (isQuotaError) {
      console.error("Fatal Quota error detected from Live API:", reason, code);
      this.stop();
      this.onError({
        message: "Gemini API quota exceed ho gaya hai ya permission denied hai. Kripya thodi der baad koshish karein ya doosri API Key use karein.",
        isFatal: true,
        reason: reason || "Quota Exceeded (Code 1008)",
      });
      return;
    }

    // Check maximum reconnect attempts to prevent infinite reconnect loop
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      console.warn(`Max reconnect attempts (${this.maxReconnectAttempts}) reached. Stopping reconnect loop.`);
      this.stop();
      this.onError({
        message:
          "Server se live connection 3 koshishon ke baad bhi nahi jud saka. Kripya apna internet connection ya Settings me API Key check karke dobara connect karein.",
        isFatal: false,
        reason: reason || "Connection timeout after 3 retries",
      });
      return;
    }

    this.scheduleReconnect();
  }

  public setPendingWhatsApp(pending: PendingWhatsAppVerification | null) {
    this.pendingWhatsApp = pending;
  }

  private async handleToolCalls(functionCalls: Array<{ id?: string; name: string; args?: Record<string, any> }>) {
    const functionResponses: Array<{ id?: string; name: string; response: Record<string, any> }> = [];
    const memoryToolNames = new Set([
      "save_personal_memory",
      "add_standing_rule",
      "remove_standing_rule",
      "add_task_memory",
      "clear_chat_history",
      "open_brain",
      "record_game_learning",
      "confirm_dangerous_phone_action",
      "cancel_dangerous_phone_action",
      "stage_automation",
      "confirm_schedule_automation",
      "cancel_schedule_automation",
    ]);

    for (const call of functionCalls) {
      if (!call || !call.name) continue;

      if (memoryToolNames.has(call.name) || call.name.startsWith("phone_")) {
        try {
          const response = await this.onMemoryToolCall(call.name, call.args || {});
          functionResponses.push({
            id: call.id,
            name: call.name,
            response,
          });
        } catch (err: any) {
          functionResponses.push({
            id: call.id,
            name: call.name,
            response: { status: "error", message: err?.message || "Memory action failed" },
          });
        }
        continue;
      }

      const result = executeVoiceToolCall(call.name, call.args || {}, this.pendingWhatsApp);

      if (result.pendingWhatsApp) {
        this.pendingWhatsApp = result.pendingWhatsApp;
        this.onPendingWhatsAppChange(this.pendingWhatsApp);
      } else if (result.clearPendingWhatsApp) {
        this.pendingWhatsApp = null;
        this.onPendingWhatsAppChange(null);
      }

      if (result.action) {
        this.onAction(result.action);
      }

      functionResponses.push({
        id: call.id,
        name: call.name,
        response: result.toolResponse,
      });
    }

    if (
      functionResponses.length > 0 &&
      this.activeWs &&
      this.activeWs.readyState === WebSocket.OPEN
    ) {
      try {
        if (this.connectionMode === "server-bridge") {
          this.activeWs.send(
            JSON.stringify({
              type: "toolResponse",
              functionResponses,
            })
          );
        } else {
          this.activeWs.send(
            JSON.stringify({
              toolResponse: {
                functionResponses,
              },
            })
          );
        }
      } catch (err) {
        console.warn("Failed to send toolResponse:", err);
      }
    }
  }

  private scheduleReconnect() {
    if (this.isExplicitlyStopped) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);

    this.reconnectAttempts++;
    this.onStateChange("reconnecting");

    const delay = Math.min(1200 * this.reconnectAttempts, 4000);
    console.log(`Scheduling reconnect attempt ${this.reconnectAttempts}/${this.maxReconnectAttempts} in ${delay}ms...`);

    this.reconnectTimer = setTimeout(async () => {
      if (this.isExplicitlyStopped) return;
      try {
        await this.connectLiveSession();
      } catch (e: any) {
        console.error("Reconnect attempt failed:", e);
        this.handleDisconnection(e?.message, e?.code);
      }
    }, delay);
  }

  // Robust 24kHz 16-bit PCM playback with residual byte management
  private playAudioChunk(base64Data: string) {
    if (!this.playbackContext || this.isMuted) return;

    if (this.playbackContext.state === "suspended") {
      this.playbackContext.resume().catch(() => {});
    }

    try {
      const binaryString = atob(base64Data);
      const newLen = binaryString.length;
      if (newLen === 0) return;

      // Merge with residual byte from previous chunk if available
      let rawBytes: Uint8Array;
      if (this.residualAudioBytes && this.residualAudioBytes.length > 0) {
        rawBytes = new Uint8Array(this.residualAudioBytes.length + newLen);
        rawBytes.set(this.residualAudioBytes, 0);
        for (let i = 0; i < newLen; i++) {
          rawBytes[this.residualAudioBytes.length + i] = binaryString.charCodeAt(i);
        }
        this.residualAudioBytes = null;
      } else {
        rawBytes = new Uint8Array(newLen);
        for (let i = 0; i < newLen; i++) {
          rawBytes[i] = binaryString.charCodeAt(i);
        }
      }

      // If byte count is odd, preserve the leftover byte for the next packet
      if (rawBytes.length % 2 !== 0) {
        this.residualAudioBytes = rawBytes.slice(rawBytes.length - 1);
        rawBytes = rawBytes.subarray(0, rawBytes.length - 1);
      }

      const numSamples = rawBytes.length / 2;
      if (numSamples === 0) return;

      const audioBuffer = this.playbackContext.createBuffer(1, numSamples, 24000);
      const channelData = audioBuffer.getChannelData(0);
      const dataView = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);

      // Clean 16-bit signed PCM little-endian decoding
      for (let i = 0; i < numSamples; i++) {
        channelData[i] = dataView.getInt16(i * 2, true) / 32768.0;
      }

      const source = this.playbackContext.createBufferSource();
      source.buffer = audioBuffer;

      if (this.playbackGain) {
        this.playbackGain.gain.value = this.isMuted ? 0 : this.volume;
        source.connect(this.playbackGain);
      } else {
        source.connect(this.playbackContext.destination);
      }

      const currentTime = this.playbackContext.currentTime;
      // 20ms lead cushion to prevent buffer underrun while keeping playback instant
      if (this.nextPlayTime < currentTime) {
        this.nextPlayTime = currentTime + 0.02;
      }

      source.start(this.nextPlayTime);
      this.nextPlayTime += audioBuffer.duration;
      this.isPlaying = true;

      // Cancel processing safety timer once audio is playing
      if (this.processingSafetyTimer) {
        clearTimeout(this.processingSafetyTimer);
        this.processingSafetyTimer = null;
      }
      this.onStateChange("speaking");

      this.activeSources.add(source);

      // Clear any pending state reset timers
      if (this.playbackTimeout) clearTimeout(this.playbackTimeout);
      if (this.speakingHangoverTimer) clearTimeout(this.speakingHangoverTimer);

      source.onended = () => {
        this.activeSources.delete(source);
        if (this.activeSources.size === 0) {
          // 80ms hangover to prevent UI flickering between consecutive phoneme chunks
          if (this.speakingHangoverTimer) clearTimeout(this.speakingHangoverTimer);
          this.speakingHangoverTimer = setTimeout(() => {
            if (this.activeSources.size === 0) {
              this.isPlaying = false;
              this.onStateChange("listening");
            }
          }, 80);
        }
      };

      // Safety fallback timeout
      const remainingTimeMs = Math.max(100, (this.nextPlayTime - currentTime) * 1000 + 300);
      this.playbackTimeout = setTimeout(() => {
        if (this.activeSources.size === 0 && this.isPlaying) {
          this.isPlaying = false;
          this.onStateChange("listening");
        }
      }, remainingTimeMs);
    } catch (e) {
      console.error("Error playing audio chunk", e);
    }
  }

  public stopPlayback() {
    for (const source of this.activeSources) {
      try {
        source.stop();
        source.disconnect();
      } catch {}
    }
    this.activeSources.clear();

    if (this.playbackTimeout) {
      clearTimeout(this.playbackTimeout);
      this.playbackTimeout = null;
    }
    if (this.speakingHangoverTimer) {
      clearTimeout(this.speakingHangoverTimer);
      this.speakingHangoverTimer = null;
    }
    if (this.processingSafetyTimer) {
      clearTimeout(this.processingSafetyTimer);
      this.processingSafetyTimer = null;
    }

    if (this.playbackContext) {
      this.nextPlayTime = this.playbackContext.currentTime;
    }
    this.isPlaying = false;
    this.residualAudioBytes = null;
  }

  stop() {
    this.isExplicitlyStopped = true;
    this.reconnectAttempts = 0;
    this.pendingWhatsApp = null;
    this.onPendingWhatsAppChange(null);

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.processingSafetyTimer) {
      clearTimeout(this.processingSafetyTimer);
      this.processingSafetyTimer = null;
    }

    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {}
      this.workletNode = null;
    }
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.muteGain) {
      this.muteGain.disconnect();
      this.muteGain = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }

    this.stopPlayback();

    if (this.audioContext) {
      this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }
    if (this.playbackContext) {
      this.playbackContext.close().catch(() => {});
      this.playbackContext = null;
    }

    if (this.activeWs) {
      try {
        this.activeWs.onopen = null;
        this.activeWs.onmessage = null;
        this.activeWs.onclose = null;
        this.activeWs.onerror = null;
        this.activeWs.close();
      } catch {}
      this.activeWs = null;
    }

    this.releaseWakeLock();
    resetSpeakerGuardState(this.speakerGuardState);
    this.preSpeechFrameBuffer = [];
    this.lastNotifiedSpeakerName = "";
    this.lastReportedSpeakerKey = "";

    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.boundVisibilityHandler);
    }

    this.onStateChange("idle");
  }

  updateSpeakerSettings(nextSettings: VoiceDecoderSettings) {
    const prevActive = Boolean(getLockedOwnerProfile(this.speakerSettings)) && this.speakerSettings.onlyOwnerMode && !this.speakerSettings.singleVoiceLockPaused;
    const nextActive = Boolean(getLockedOwnerProfile(nextSettings)) && nextSettings.onlyOwnerMode && !nextSettings.singleVoiceLockPaused;
    this.speakerSettings = nextSettings;
    this.config = { ...this.config, speakerSettings: nextSettings };
    this.lastNotifiedSpeakerName = "";
    resetSpeakerGuardState(this.speakerGuardState);

    if (prevActive !== nextActive && this.activeWs && !this.isExplicitlyStopped) {
      try {
        this.activeWs.onopen = null;
        this.activeWs.onmessage = null;
        this.activeWs.onclose = null;
        this.activeWs.onerror = null;
        this.activeWs.close();
      } catch {}
      this.activeWs = null;
      this.isConnecting = false;
      this.connectLiveSession().catch((e) =>
        console.error("Error reconnecting with updated Single Voice Lock:", e)
      );
    }
  }

  updateVoicePurification(nextConfig: VoicePurificationConfig) {
    const prevEnabled = this.voicePurification.enabled;
    const prevSmart = this.voicePurification.smartListening !== false;
    const nextSmart = nextConfig.smartListening !== false;
    this.voicePurification = nextConfig;
    this.config = { ...this.config, voicePurification: nextConfig };

    if (this.workletNode) {
      try {
        this.workletNode.port.postMessage({
          type: "config",
          enabled: nextConfig.enabled,
          level: nextConfig.level,
        });
      } catch {}
    }

    if ((prevEnabled !== nextConfig.enabled || prevSmart !== nextSmart) && this.activeWs && !this.isExplicitlyStopped) {
      try {
        this.activeWs.onopen = null;
        this.activeWs.onmessage = null;
        this.activeWs.onclose = null;
        this.activeWs.onerror = null;
        this.activeWs.close();
      } catch {}
      this.activeWs = null;
      this.isConnecting = false;
      this.connectLiveSession().catch((e) =>
        console.error("Error reconnecting with updated Voice Purification:", e)
      );
    }
  }

  updateConfig(newConfig: AppConfig) {
    const rawVoice = (newConfig.voiceName || "").trim();
    const validFemaleVoices = ["Kore", "Aoede"];
    const sanitizedVoice = validFemaleVoices.includes(rawVoice) ? rawVoice : "Kore";
    newConfig.voiceName = sanitizedVoice;

    if (newConfig.voicePurification) {
      this.voicePurification = newConfig.voicePurification;
      if (this.workletNode) {
        try {
          this.workletNode.port.postMessage({
            type: "config",
            enabled: newConfig.voicePurification.enabled,
            level: newConfig.voicePurification.level,
          });
        } catch {}
      }
    }

    const voiceChanged = this.config.voiceName !== sanitizedVoice;
    const apiKeyChanged =
      sanitizeApiKey(this.config.apiKey) !== sanitizeApiKey(newConfig.apiKey);
    const serverChanged =
      normalizeServerUrl(this.config.serverUrl) !== normalizeServerUrl(newConfig.serverUrl);
    if (serverChanged) {
      cachedServerBridgeAvailable = null;
      cachedBridgeTargetKey = null;
    }
    this.config = newConfig;

    if ((voiceChanged || apiKeyChanged || serverChanged) && this.activeWs && !this.isExplicitlyStopped) {
      try {
        this.activeWs.onopen = null;
        this.activeWs.onmessage = null;
        this.activeWs.onclose = null;
        this.activeWs.onerror = null;
        this.activeWs.close();
      } catch {}
      this.activeWs = null;
      this.isConnecting = false;
      this.connectLiveSession().catch((e) => console.error("Error reconnecting with updated config:", e));
      return;
    }

    if (this.activeWs && this.activeWs.readyState === WebSocket.OPEN && newConfig.activeTopicOrScript?.trim()) {
      try {
        const topicText = newConfig.activeTopicOrScript.trim();
        if (this.connectionMode === "server-bridge") {
          this.activeWs.send(
            JSON.stringify({
              type: "updateTopic",
              topic: topicText,
            })
          );
        } else {
          this.activeWs.send(
            JSON.stringify({
              realtimeInput: {
                text: `[SYSTEM: Active topic or focus updated to: "${topicText}". Weave naturally into conversation in your own sweet, casual speaking style.]`,
              },
            })
          );
        }
      } catch (e) {
        console.warn("Could not notify active session of topic update:", e);
      }
    }
  }

  sendText(text: string) {
    if (this.activeWs && this.activeWs.readyState === WebSocket.OPEN) {
      try {
        if (this.connectionMode === "server-bridge") {
          this.activeWs.send(JSON.stringify({ type: "text", text }));
        } else {
          this.activeWs.send(JSON.stringify({ realtimeInput: { text } }));
        }
      } catch (err) {
        console.warn("Failed to send text input:", err);
      }
    }
  }

  sendAutomationResult(id: string, status: string, details: string) {
    if (
      this.activeWs &&
      this.activeWs.readyState === WebSocket.OPEN &&
      this.connectionMode === "server-bridge"
    ) {
      try {
        this.activeWs.send(
          JSON.stringify({
            type: "automation_action_result",
            id,
            status,
            details,
          })
        );
      } catch {}
    }
  }
}
