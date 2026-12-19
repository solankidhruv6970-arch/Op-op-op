import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Volume2,
  X,
  Check,
  Sparkles,
  CheckCircle2,
  AudioLines,
  Fingerprint,
  SlidersHorizontal,
  Mic,
  Trash2,
  ShieldCheck,
  Loader2,
  AlertCircle,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Lock,
  Brain,
  Radio,
  BatteryWarning,
  BellRing,
} from "lucide-react";
import {
  loadVoicePurificationConfig,
  saveVoicePurificationConfig,
  VoicePurificationConfig,
  VoicePurificationLevel,
} from "../services/voicePurificationService";
import {
  enrollSpeakerFromFrames,
  getLockedOwnerProfile,
  loadVoiceDecoderSettings,
  saveVoiceDecoderSettings,
  sensitivityToThreshold,
  VOICE_LOCK_SENTENCES,
  VoiceDecoderSettings,
  VoiceLockSensitivity,
} from "../services/speakerDecoder";
import {
  loadWakeWordConfig,
  saveWakeWordConfig,
  WAKE_WORD_BATTERY_WARNING,
  WakeWordConfig,
} from "../services/wakeWordService";
import {
  loadNotificationReaderConfig,
  NOTIFICATION_APP_OPTIONS,
  NotificationReaderConfig,
  saveNotificationReaderConfig,
} from "../services/notificationReaderService";

interface VoiceSelectorModalProps {
  isOpen?: boolean;
  assistantName?: string;
  userName?: string;
  currentVoice?: string;
  voicePurification?: VoicePurificationConfig;
  speakerSettings?: VoiceDecoderSettings;
  wakeWord?: WakeWordConfig;
  notificationReader?: NotificationReaderConfig;
  onSelectVoice: (voiceName: string) => void;
  onChangeVoicePurification?: (config: VoicePurificationConfig) => void;
  onChangeSpeakerSettings?: (settings: VoiceDecoderSettings) => void;
  onChangeWakeWord?: (config: WakeWordConfig) => void;
  onChangeNotificationReader?: (config: NotificationReaderConfig) => void;
  onClose: () => void;
}

export const FEMALE_VOICES = [
  {
    id: "Kore",
    name: "Kore",
    hindiName: "मोहिनी (Mohini)",
    badge: "सबसे मीठी 🌸",
    tagline: "Most Sweet & Heart-Touching",
    desc: "बहुत ही मीठी, कोमल और दिल को छू लेने वाली आवाज़। गर्मजोशी और अपनापन।",
    recommended: true,
    languages: "Hindi • Hinglish • English • ગુજરાતી",
  },
  {
    id: "Aoede",
    name: "Aoede",
    hindiName: "सुरीली (Surili)",
    badge: "मधुर 🎵",
    tagline: "Melodic & Expressive",
    desc: "खुली, सुरीली और स्पष्ट आवाज़। तेज़ और स्वाभाविक बातचीत का अंदाज़।",
    recommended: false,
    languages: "Hindi • Hinglish • English • ગુજરાતી",
  },
];

const PURIFICATION_LEVELS: Array<{
  id: VoicePurificationLevel;
  label: string;
  code: string;
  desc: string;
}> = [
  {
    id: "low",
    label: "कम",
    code: "LOW",
    desc: "हल्का फ़िल्टर — शांत कमरे में धीमी आवाज़ भी साफ़ पकड़े",
  },
  {
    id: "medium",
    label: "मध्यम",
    code: "MED",
    desc: "संतुलित फ़िल्टर — रोज़ाना बातचीत के लिए (डिफ़ॉल्ट)",
  },
  {
    id: "high",
    label: "ज़्यादा",
    code: "HIGH",
    desc: "सख़्त नॉइज़ गेट — पेन गिरना, गाड़ी और शोर पूरी तरह रोके",
  },
];

const SENSITIVITY_OPTIONS: Array<{
  id: VoiceLockSensitivity;
  label: string;
  code: string;
  index: number;
  desc: string;
}> = [
  {
    id: "low",
    label: "कम",
    code: "0.62",
    index: 0,
    desc: "ढीली सुरक्षा — जुकाम या धीमी आवाज़ में भी आपकी आवाज़ न रुके",
  },
  {
    id: "medium",
    label: "मध्यम",
    code: "0.72",
    index: 1,
    desc: "संतुलित लॉक — रोज़ाना के लिए सबसे बेहतर (डिफ़ॉल्ट)",
  },
  {
    id: "high",
    label: "ज़्यादा",
    code: "0.81",
    index: 2,
    desc: "सख़्त लॉक — दूसरी कोई भी आवाज़ पूरी तरह रोक दी जाएगी",
  },
];

export default function VoiceSelectorModal({
  isOpen = true,
  assistantName,
  userName = "Owner",
  currentVoice = "Kore",
  voicePurification,
  speakerSettings,
  wakeWord,
  notificationReader,
  onSelectVoice,
  onChangeVoicePurification,
  onChangeSpeakerSettings,
  onChangeWakeWord,
  onChangeNotificationReader,
  onClose,
}: VoiceSelectorModalProps) {
  const sanitizedCurrent = currentVoice === "Aoede" ? "Aoede" : "Kore";
  const [selectedVoice, setSelectedVoice] = useState(sanitizedCurrent);
  const [purification, setPurification] = useState<VoicePurificationConfig>(
    () => voicePurification || loadVoicePurificationConfig()
  );
  const [decoderSettings, setDecoderSettings] = useState<VoiceDecoderSettings>(
    () => speakerSettings || loadVoiceDecoderSettings()
  );
  const [wakeWordState, setWakeWordState] = useState<WakeWordConfig>(
    () => wakeWord || loadWakeWordConfig()
  );
  const [notifReaderState, setNotifReaderState] = useState<NotificationReaderConfig>(
    () => notificationReader || loadNotificationReaderConfig()
  );
  const [isSaved, setIsSaved] = useState(false);

  // 6-Sentence Single Voice Lock enrollment flow
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [sentenceIndex, setSentenceIndex] = useState(0);
  const [collectedFrames, setCollectedFrames] = useState<Float32Array[]>([]);
  const [isRecording, setIsRecording] = useState(false);
  const [recordProgress, setRecordProgress] = useState(0);
  const [enrollStatus, setEnrollStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(
    null
  );
  const [confirmDeleteVoice, setConfirmDeleteVoice] = useState(false);

  const recordingCleanupRef = useRef<(() => void) | null>(null);
  const collectedFramesRef = useRef<Float32Array[]>([]);

  useEffect(() => {
    setSelectedVoice(currentVoice === "Aoede" ? "Aoede" : "Kore");
  }, [currentVoice]);

  useEffect(() => {
    if (voicePurification) setPurification(voicePurification);
  }, [voicePurification]);

  useEffect(() => {
    if (speakerSettings) setDecoderSettings(speakerSettings);
  }, [speakerSettings]);

  useEffect(() => {
    if (wakeWord) setWakeWordState(wakeWord);
  }, [wakeWord]);

  useEffect(() => {
    if (notificationReader) setNotifReaderState(notificationReader);
  }, [notificationReader]);

  useEffect(() => {
    return () => {
      recordingCleanupRef.current?.();
      recordingCleanupRef.current = null;
    };
  }, []);

  const companionName = assistantName?.trim() || "Suhani";
  const activeVoiceObj = FEMALE_VOICES.find((v) => v.id === selectedVoice) || FEMALE_VOICES[0];
  const ownerProfile = getLockedOwnerProfile(decoderSettings);
  const activeSensitivity = decoderSettings.sensitivity || "medium";
  const activeSensObj =
    SENSITIVITY_OPTIONS.find((s) => s.id === activeSensitivity) || SENSITIVITY_OPTIONS[1];
  const smartListeningOn = purification.smartListening !== false;

  const updateDecoder = (next: VoiceDecoderSettings) => {
    const saved = saveVoiceDecoderSettings(next);
    setDecoderSettings(saved);
    onChangeSpeakerSettings?.(saved);
  };

  const updatePurification = (
    patch: Partial<Pick<VoicePurificationConfig, "enabled" | "level" | "smartListening">>
  ) => {
    const next = saveVoicePurificationConfig({
      ...purification,
      ...patch,
    });
    setPurification(next);
    onChangeVoicePurification?.(next);
  };

  const updateWakeWord = (enabled: boolean) => {
    const next = saveWakeWordConfig({ enabled });
    setWakeWordState(next);
    onChangeWakeWord?.(next);
  };

  const updateNotificationReader = (nextPartial: Partial<NotificationReaderConfig>) => {
    const next = saveNotificationReaderConfig({
      ...notifReaderState,
      ...nextPartial,
    });
    setNotifReaderState(next);
    onChangeNotificationReader?.(next);
  };

  const toggleAllowedAppPackage = (pkg: string) => {
    const exists = notifReaderState.allowedPackages.includes(pkg);
    const updated = exists
      ? notifReaderState.allowedPackages.filter((p) => p !== pkg)
      : [...notifReaderState.allowedPackages, pkg];
    updateNotificationReader({ allowedPackages: updated });
  };

  const stopActiveRecording = () => {
    recordingCleanupRef.current?.();
    recordingCleanupRef.current = null;
    setIsRecording(false);
    setRecordProgress(0);
  };

  const openEnrollmentFlow = () => {
    stopActiveRecording();
    collectedFramesRef.current = [];
    setCollectedFrames([]);
    setSentenceIndex(0);
    setEnrollStatus(null);
    setConfirmDeleteVoice(false);
    setEnrollOpen(true);
  };

  const cancelEnrollmentFlow = () => {
    stopActiveRecording();
    collectedFramesRef.current = [];
    setCollectedFrames([]);
    setSentenceIndex(0);
    setEnrollOpen(false);
    setEnrollStatus(null);
  };

  const recordCurrentSentence = async () => {
    if (isRecording) return;
    setEnrollStatus(null);

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setEnrollStatus({ kind: "error", text: "इस डिवाइस पर माइक्रोफ़ोन उपलब्ध नहीं है।" });
      return;
    }

    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let processor: ScriptProcessorNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let progressTimer: ReturnType<typeof setInterval> | null = null;
    let doneTimer: ReturnType<typeof setTimeout> | null = null;
    const stepFrames: Float32Array[] = [];
    let finished = false;

    const cleanup = () => {
      if (progressTimer) clearInterval(progressTimer);
      if (doneTimer) clearTimeout(doneTimer);
      try { processor?.disconnect(); } catch {}
      try { source?.disconnect(); } catch {}
      try { stream?.getTracks().forEach((t) => t.stop()); } catch {}
      try { audioCtx?.close().catch(() => {}); } catch {}
    };

    recordingCleanupRef.current = () => {
      finished = true;
      cleanup();
    };

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      try {
        audioCtx = new AudioContextClass({ sampleRate: 16000 });
      } catch {
        audioCtx = new AudioContextClass();
      }
      if (audioCtx.state === "suspended") {
        await audioCtx.resume().catch(() => {});
      }

      const sr = audioCtx.sampleRate || 16000;
      source = audioCtx.createMediaStreamSource(stream);
      processor = audioCtx.createScriptProcessor(2048, 1, 1);
      const muteGain = audioCtx.createGain();
      muteGain.gain.value = 0;

      processor.onaudioprocess = (ev) => {
        if (finished) return;
        const ch = ev.inputBuffer.getChannelData(0);
        stepFrames.push(new Float32Array(ch));
      };

      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(audioCtx.destination);

      setIsRecording(true);
      setRecordProgress(5);

      const durationMs = 2600;
      const startedAt = Date.now();
      progressTimer = setInterval(() => {
        const pct = Math.min(100, Math.round(((Date.now() - startedAt) / durationMs) * 100));
        setRecordProgress(pct);
      }, 90);

      doneTimer = setTimeout(() => {
        if (finished) return;
        finished = true;
        cleanup();
        recordingCleanupRef.current = null;
        setIsRecording(false);
        setRecordProgress(0);

        const quickCheck = enrollSpeakerFromFrames(stepFrames, sr, userName || "Owner", "owner");
        if (!quickCheck.profile) {
          setEnrollStatus({
            kind: "error",
            text: "इस वाक्य में आवाज़ बहुत धीमी थी। कृपया थोड़ा साफ़ बोलकर दोबारा रिकॉर्ड करें।",
          });
          return;
        }

        const merged = [...collectedFramesRef.current, ...stepFrames];
        collectedFramesRef.current = merged;
        setCollectedFrames(merged);

        const isLastSentence = sentenceIndex >= VOICE_LOCK_SENTENCES.length - 1;
        if (!isLastSentence) {
          setSentenceIndex((prev) => prev + 1);
          setEnrollStatus({
            kind: "ok",
            text: `वाक्य ${sentenceIndex + 1}/6 सेव हुआ ✓ अब अगला वाक्य बोलें।`,
          });
          return;
        }

        // Finalize single locked voice print (replaces any old voice print cleanly!)
        const finalResult = enrollSpeakerFromFrames(
          merged,
          sr,
          userName || "Owner",
          "owner"
        );
        if (!finalResult.profile) {
          setEnrollStatus({
            kind: "error",
            text: finalResult.error || "आवाज़ लॉक नहीं हो सकी। कृपया दोबारा कोशिश करें।",
          });
          return;
        }

        updateDecoder({
          ...decoderSettings,
          profiles: [finalResult.profile], // strictly one voice locked
          onlyOwnerMode: true, // default ON after lock
          singleVoiceLockPaused: false,
          matchThreshold: sensitivityToThreshold(activeSensitivity),
        });

        collectedFramesRef.current = [];
        setCollectedFrames([]);
        setEnrollOpen(false);
        setSentenceIndex(0);
        setEnrollStatus({
          kind: "ok",
          text: `आपकी आवाज़ सफलतापूर्वक लॉक हो गई (${finalResult.voicedFrames} MFCC samples, ~${finalResult.profile.avgPitchHz}Hz) ✓`,
        });
      }, durationMs);
    } catch (err: any) {
      cleanup();
      recordingCleanupRef.current = null;
      setIsRecording(false);
      setRecordProgress(0);
      setEnrollStatus({
        kind: "error",
        text: err?.message || "माइक परमिशन नहीं मिली। कृपया Allow करें।",
      });
    }
  };

  const handleDeleteLockedVoice = () => {
    stopActiveRecording();
    updateDecoder({
      ...decoderSettings,
      profiles: [],
      onlyOwnerMode: false,
      singleVoiceLockPaused: false,
    });
    setConfirmDeleteVoice(false);
    setEnrollOpen(false);
    setEnrollStatus({
      kind: "ok",
      text: "लॉक की हुई आवाज़ मिटा दी गई है। अभी फ़िल्टर बंद है।",
    });
  };

  const handleSensitivitySlider = (idx: number) => {
    const picked = SENSITIVITY_OPTIONS[idx] || SENSITIVITY_OPTIONS[1];
    updateDecoder({
      ...decoderSettings,
      sensitivity: picked.id,
      matchThreshold: sensitivityToThreshold(picked.id),
    });
  };

  const handleApplyVoice = (voiceId: string) => {
    setSelectedVoice(voiceId);
    onSelectVoice(voiceId);
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 1200);
  };

  const handleConfirm = () => {
    onSelectVoice(selectedVoice);
    const savedVp = saveVoicePurificationConfig(purification);
    onChangeVoicePurification?.(savedVp);
    const savedSpk = saveVoiceDecoderSettings(decoderSettings);
    onChangeSpeakerSettings?.(savedSpk);
    const savedWake = saveWakeWordConfig(wakeWordState);
    onChangeWakeWord?.(savedWake);
    const savedNotif = saveNotificationReaderConfig(notifReaderState);
    onChangeNotificationReader?.(savedNotif);
    setIsSaved(true);
    setTimeout(() => {
      setIsSaved(false);
      onClose();
    }, 300);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[60] flex justify-end bg-black/85 backdrop-blur-sm font-sans"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Voice Settings and Single Voice Lock"
        >
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full bg-[#04070B] border-l border-cyan-400/40 shadow-[-12px_0_45px_rgba(0,212,255,0.18)] flex flex-col text-white relative overflow-hidden"
          >
            {/* Top Cyan Neon Line */}
            <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-cyan-400 to-cyan-200 shrink-0" />

            {/* Fixed Drawer Header */}
            <div className="shrink-0 px-5 py-4 border-b border-cyan-500/25 bg-[#070B12] flex items-center justify-between gap-3 relative z-10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/45 flex items-center justify-center text-cyan-300 shadow-[0_0_18px_rgba(34,211,238,0.25)] shrink-0">
                  <Volume2 size={20} />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold tracking-wider uppercase text-white truncate">
                      Voice / आवाज़
                    </h2>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-400/40 shrink-0">
                      {companionName.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-cyan-300/75 truncate">
                    SINGLE VOICE LOCK • SMART LISTENING • MFCC
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg bg-white/5 hover:bg-cyan-500/15 border border-cyan-400/20 text-white/80 hover:text-cyan-200 transition-colors cursor-pointer shrink-0"
                aria-label="Close Voice Settings"
                title="Close"
              >
                <X size={18} />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4 relative z-10">
              {/* SECTION 1: SINGLE VOICE LOCK (ON-DEVICE MFCC) */}
              <section
                aria-label="Single Voice Lock"
                className="rounded-2xl bg-[#070C14] border border-cyan-400/40 p-4 space-y-3.5 shadow-[0_0_26px_rgba(34,211,238,0.12)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/45 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
                      <Fingerprint size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold tracking-wider uppercase text-white">
                          Single Voice Lock
                        </h3>
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            ownerProfile && decoderSettings.onlyOwnerMode && !decoderSettings.singleVoiceLockPaused
                              ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/50"
                              : ownerProfile && decoderSettings.singleVoiceLockPaused
                              ? "bg-amber-500/15 text-amber-200 border-amber-400/40"
                              : "bg-white/5 text-white/50 border-white/15"
                          }`}
                        >
                          {ownerProfile
                            ? decoderSettings.singleVoiceLockPaused
                              ? "PAUSED"
                              : decoderSettings.onlyOwnerMode
                              ? "LOCKED"
                              : "OFF"
                            : "NOT SET"}
                        </span>
                      </div>
                      <p className="text-xs text-white/65 mt-0.5 leading-snug">
                        सुहानी सिर्फ़ आपकी लॉक की हुई आवाज़ पकड़ेगी। बाकी सबकी आवाज़ फ़ोन पर ही रोक दी जाती है।
                      </p>
                    </div>
                  </div>

                  {/* Single Voice Lock ON / OFF Switch */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(ownerProfile && decoderSettings.onlyOwnerMode)}
                    aria-label="Single Voice Lock ON/OFF"
                    disabled={!ownerProfile}
                    onClick={() =>
                      updateDecoder({
                        ...decoderSettings,
                        onlyOwnerMode: !decoderSettings.onlyOwnerMode,
                        singleVoiceLockPaused: false,
                      })
                    }
                    className={`relative z-10 w-12 h-6 rounded-full transition-colors cursor-pointer disabled:opacity-35 shrink-0 border mt-1 ${
                      ownerProfile && decoderSettings.onlyOwnerMode && !decoderSettings.singleVoiceLockPaused
                        ? "bg-cyan-500 border-cyan-300 shadow-[0_0_14px_rgba(34,211,238,0.5)]"
                        : "bg-white/10 border-white/25"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        ownerProfile && decoderSettings.onlyOwnerMode && !decoderSettings.singleVoiceLockPaused
                          ? "translate-x-6"
                          : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                {/* Locked Status Summary or First-Time Prompt */}
                {ownerProfile ? (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-cyan-950/30 border border-cyan-400/25 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <Lock size={14} className="text-cyan-300 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-semibold text-cyan-100 truncate">
                          {ownerProfile.name} की आवाज़ लॉक है
                        </div>
                        <div className="text-[10px] font-mono text-cyan-300/70">
                          MFCC ON-DEVICE • ~{ownerProfile.avgPitchHz || 0}Hz • {ownerProfile.sampleCount} samples
                        </div>
                      </div>
                    </div>
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 shrink-0">
                      LOCAL ONLY
                    </span>
                  </div>
                ) : (
                  <div className="px-3 py-2 rounded-xl bg-cyan-500/10 border border-cyan-400/30 text-[11px] text-cyan-100 flex items-center gap-2">
                    <ShieldCheck size={14} className="text-cyan-300 shrink-0" />
                    <span>आवाज़ लॉक नहीं है — अभी फ़िल्टर बंद है। नीचे 6 छोटे वाक्य बोलकर लॉक करें।</span>
                  </div>
                )}

                {/* 6-Sentence Enrollment Wizard */}
                {!enrollOpen ? (
                  <div className="space-y-2">
                    {!ownerProfile ? (
                      <button
                        type="button"
                        onClick={openEnrollmentFlow}
                        className="w-full py-2.5 px-3.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[0_0_20px_rgba(34,211,238,0.35)] active:scale-[0.98]"
                      >
                        <Mic size={16} />
                        <span>मेरी आवाज़ लॉक करो</span>
                      </button>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={openEnrollmentFlow}
                          className="py-2.5 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/45 text-cyan-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <RotateCcw size={13} className="text-cyan-300" />
                          <span>दोबारा रिकॉर्ड करो</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteVoice((v) => !v)}
                          className="py-2.5 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/35 text-rose-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Trash2 size={13} className="text-rose-300" />
                          <span>आवाज़ मिटाओ</span>
                        </button>
                      </div>
                    )}

                    {/* Inline in-app delete confirmation (never window.confirm) */}
                    {confirmDeleteVoice && ownerProfile && (
                      <div className="p-2.5 rounded-xl bg-rose-950/40 border border-rose-400/40 flex items-center justify-between gap-2 text-xs">
                        <span className="text-rose-100">क्या लॉक की हुई आवाज़ मिटाएँ?</span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteVoice(false)}
                            className="px-2.5 py-1 rounded-lg bg-white/10 text-white/80 text-[11px] cursor-pointer"
                          >
                            नहीं
                          </button>
                          <button
                            type="button"
                            onClick={handleDeleteLockedVoice}
                            className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-bold text-[11px] cursor-pointer"
                          >
                            हाँ, मिटाओ
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-xl bg-black/70 border border-cyan-400/50 space-y-3 shadow-[0_0_22px_rgba(34,211,238,0.18)]">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-cyan-300 uppercase tracking-wider">
                        वाक्य {sentenceIndex + 1} / {VOICE_LOCK_SENTENCES.length}
                      </span>
                      <button
                        type="button"
                        onClick={cancelEnrollmentFlow}
                        className="text-[11px] text-white/55 hover:text-white cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>

                    {/* Step Progress Pills */}
                    <div className="grid grid-cols-6 gap-1.5">
                      {VOICE_LOCK_SENTENCES.map((_, idx) => (
                        <div
                          key={idx}
                          className={`h-1.5 rounded-full transition-colors ${
                            idx < sentenceIndex
                              ? "bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.7)]"
                              : idx === sentenceIndex
                              ? "bg-cyan-300 animate-pulse"
                              : "bg-white/15"
                          }`}
                        />
                      ))}
                    </div>

                    <div className="p-3 rounded-xl bg-[#071019] border border-cyan-400/25 text-center">
                      <p className="text-[10px] font-mono text-cyan-300/70 uppercase mb-1">
                        इसे साफ़ आवाज़ में बोलें
                      </p>
                      <p className="text-base font-semibold text-white leading-snug">
                        “{VOICE_LOCK_SENTENCES[sentenceIndex]}”
                      </p>
                    </div>

                    {isRecording && (
                      <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-cyan-500 to-cyan-200 transition-all duration-100"
                          style={{ width: `${recordProgress}%` }}
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => (isRecording ? stopActiveRecording() : void recordCurrentSentence())}
                      className="w-full py-2.5 px-3.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[0_0_16px_rgba(34,211,238,0.35)]"
                    >
                      {isRecording ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          <span>सुन रही हूँ... ({recordProgress}%) — रोकें</span>
                        </>
                      ) : (
                        <>
                          <Mic size={14} />
                          <span>
                            {sentenceIndex === VOICE_LOCK_SENTENCES.length - 1
                              ? "आख़िरी वाक्य बोलें और लॉक करें"
                              : `वाक्य ${sentenceIndex + 1} रिकॉर्ड करें`}
                          </span>
                        </>
                      )}
                    </button>

                    <p className="text-[10px] font-mono text-cyan-200/60 text-center">
                      फ़ोन पर ही सेव होगा • {collectedFrames.length} frames captured
                    </p>
                  </div>
                )}

                {enrollStatus && (
                  <div
                    className={`p-2.5 rounded-xl text-[11px] flex items-start gap-2 ${
                      enrollStatus.kind === "ok"
                        ? "bg-cyan-500/15 border border-cyan-400/35 text-cyan-100"
                        : "bg-rose-500/15 border border-rose-400/35 text-rose-200"
                    }`}
                  >
                    {enrollStatus.kind === "ok" ? (
                      <Check size={14} className="shrink-0 mt-0.5 text-cyan-300" />
                    ) : (
                      <AlertCircle size={14} className="shrink-0 mt-0.5 text-rose-300" />
                    )}
                    <span>{enrollStatus.text}</span>
                  </div>
                )}

                {/* Sensitivity Slider (कम / मध्यम / ज़्यादा) */}
                <div className="pt-2.5 border-t border-cyan-500/15 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                      <SlidersHorizontal size={13} />
                      संवेदनशीलता (Sensitivity)
                    </span>
                    <span className="font-mono text-[10px] text-cyan-200">
                      {activeSensObj.label} • ≥ {activeSensObj.code}
                    </span>
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={1}
                    value={activeSensObj.index}
                    onChange={(e) => handleSensitivitySlider(Number(e.target.value))}
                    aria-label="Single Voice Lock Sensitivity"
                    className="w-full accent-cyan-400 cursor-pointer h-1.5 bg-white/15 rounded-lg"
                  />

                  <div className="flex items-center justify-between text-[11px] font-mono">
                    {SENSITIVITY_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSensitivitySlider(opt.index)}
                        className={`cursor-pointer transition-colors ${
                          activeSensitivity === opt.id
                            ? "text-cyan-300 font-bold"
                            : "text-white/45 hover:text-white/80"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <p className="text-[11px] text-cyan-100/70 leading-snug">{activeSensObj.desc}</p>
                </div>

                {/* Temporary Pause Button ("फ़िल्टर अस्थायी बंद करो") */}
                {ownerProfile && (
                  <button
                    type="button"
                    onClick={() =>
                      updateDecoder({
                        ...decoderSettings,
                        singleVoiceLockPaused: !decoderSettings.singleVoiceLockPaused,
                      })
                    }
                    className={`w-full py-2 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                      decoderSettings.singleVoiceLockPaused
                        ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 hover:bg-cyan-500/30"
                        : "bg-white/5 border-white/15 text-white/80 hover:border-cyan-400/40 hover:text-cyan-200"
                    }`}
                  >
                    {decoderSettings.singleVoiceLockPaused ? (
                      <>
                        <PlayCircle size={14} className="text-cyan-300" />
                        <span>फ़िल्टर फिर से चालू करो</span>
                      </>
                    ) : (
                      <>
                        <PauseCircle size={14} className="text-cyan-300" />
                        <span>फ़िल्टर अस्थायी बंद करो</span>
                      </>
                    )}
                  </button>
                )}

                <p className="text-[10px] font-mono text-cyan-300/60 text-center">
                  दूसरी आवाज़ रुकने पर स्क्रीन पर हल्की cyan झिलमिल दिखेगी
                </p>
              </section>

              {/* SECTION 2: स्मार्ट सुनना (SMART LISTENING) */}
              <section
                aria-label="Smart Listening"
                className="rounded-2xl bg-[#070C14] border border-cyan-400/35 p-4 shadow-[0_0_20px_rgba(34,211,238,0.08)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
                      <Brain size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold tracking-wider uppercase text-white">
                          स्मार्ट सुनना
                        </h3>
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            smartListeningOn
                              ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/45"
                              : "bg-white/5 text-white/50 border-white/15"
                          }`}
                        >
                          {smartListeningOn ? "ON" : "OFF"}
                        </span>
                      </div>
                      <p className="text-xs text-white/65 mt-0.5 leading-snug">
                        रुक-रुककर, Hinglish या बीच में बदलकर (“नहीं, मेरा मतलब था...”) बोलने पर भी सही मतलब समझकर सुधारे गए शब्द Learning में सेव करती है।
                      </p>
                      <p className="text-[10px] font-mono text-cyan-300/70 mt-1">
                        INTERNAL TRANSCRIPTION ONLY • NO SCREEN TEXT
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={smartListeningOn}
                    aria-label="Smart Listening ON/OFF"
                    onClick={() => updatePurification({ smartListening: !smartListeningOn })}
                    className={`relative z-10 w-12 h-6 rounded-full transition-colors cursor-pointer shrink-0 border mt-1 ${
                      smartListeningOn
                        ? "bg-cyan-500 border-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.45)]"
                        : "bg-white/10 border-white/25"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        smartListeningOn ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
              </section>

              {/* SECTION 2B: वेक वर्ड ("सुहानी") */}
              <section
                aria-label="Wake Word Suhani"
                className="rounded-2xl bg-[#070C14] border border-cyan-400/35 p-4 space-y-3 shadow-[0_0_20px_rgba(34,211,238,0.08)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
                      <Radio size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold tracking-wider uppercase text-white">
                          वेक वर्ड
                        </h3>
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            wakeWordState.enabled
                              ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/45"
                              : "bg-white/5 text-white/50 border-white/15"
                          }`}
                        >
                          {wakeWordState.enabled ? "ON" : "OFF"}
                        </span>
                      </div>
                      <p className="text-xs text-white/65 mt-0.5 leading-snug">
                        बिना बटन दबाए &ldquo;सुहानी&rdquo; बोलकर ऐप जगाएँ और तुरंत सुनना शुरू करें।
                      </p>
                      <p className="text-[10px] font-mono text-cyan-300/70 mt-1">
                        ANDROID SPEECHRECOGNIZER • FREE ON-DEVICE • SINGLE VOICE LOCK READY
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={wakeWordState.enabled}
                    aria-label="वेक वर्ड ON/OFF"
                    onClick={() => updateWakeWord(!wakeWordState.enabled)}
                    className={`relative z-10 w-12 h-6 rounded-full transition-colors cursor-pointer shrink-0 border mt-1 ${
                      wakeWordState.enabled
                        ? "bg-cyan-500 border-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.45)]"
                        : "bg-white/10 border-white/25"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        wakeWordState.enabled ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-400/30 flex items-start gap-2 text-[11px] text-amber-100/90 leading-snug">
                  <BatteryWarning size={14} className="text-amber-300 shrink-0 mt-0.5" />
                  <span>{WAKE_WORD_BATTERY_WARNING}</span>
                </div>

                {ownerProfile && (
                  <p className="text-[10px] font-mono text-cyan-200/75">
                    Single Voice Lock चालू होने पर केवल आपकी लॉक की गई आवाज़ ही सुहानी से बात कर सकेगी।
                  </p>
                )}
              </section>

              {/* SECTION 2C: मैसेज पढ़ना (NOTIFICATION READER & VOICE REPLY) */}
              <section
                aria-label="Notification Reader"
                className="rounded-2xl bg-[#070C14] border border-cyan-400/35 p-4 space-y-3 shadow-[0_0_20px_rgba(34,211,238,0.08)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
                      <BellRing size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold tracking-wider uppercase text-white">
                          मैसेज पढ़ना
                        </h3>
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            notifReaderState.enabled
                              ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/45"
                              : "bg-white/5 text-white/50 border-white/15"
                          }`}
                        >
                          {notifReaderState.enabled ? "ON" : "OFF"}
                        </span>
                      </div>
                      <p className="text-xs text-white/65 mt-0.5 leading-snug">
                        चुने हुए ऐप्स के नए मैसेज बोलकर सुनाएगी और &ldquo;जवाब देना है?&rdquo; पूछेगी।
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={notifReaderState.enabled}
                    aria-label="मैसेज पढ़ना ON/OFF"
                    onClick={() => updateNotificationReader({ enabled: !notifReaderState.enabled })}
                    className={`relative z-10 w-12 h-6 rounded-full transition-colors cursor-pointer shrink-0 border mt-1 ${
                      notifReaderState.enabled
                        ? "bg-cyan-500 border-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.45)]"
                        : "bg-white/10 border-white/25"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        notifReaderState.enabled ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                {/* App Selector Chips */}
                <div className="space-y-1.5 pt-1 border-t border-cyan-500/15">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-cyan-300/80">
                    किन ऐप्स के मैसेज पढ़ें
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {NOTIFICATION_APP_OPTIONS.map((app) => {
                      const active = notifReaderState.allowedPackages.includes(app.packageName);
                      return (
                        <button
                          key={app.packageName}
                          type="button"
                          onClick={() => toggleAllowedAppPackage(app.packageName)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                            active
                              ? "bg-cyan-500/20 border-cyan-400 text-cyan-100"
                              : "bg-black/40 border-white/15 text-white/55 hover:border-cyan-400/40"
                          }`}
                        >
                          {active ? "✓ " : ""}
                          {app.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <p className="text-[10px] font-mono text-cyan-200/70 leading-snug">
                  OTP, बैंक, UPI या पैसे वाले मैसेज कभी पढ़े नहीं जाते — केवल &ldquo;एक संवेदनशील मैसेज आया है।&rdquo; बोला जाता है। पढ़े गए मैसेज chat history या memory में सेव नहीं होते।
                </p>
              </section>

              {/* SECTION 3: VOICE PURIFICATION */}
              <section
                aria-label="Voice Purification"
                className="rounded-2xl bg-[#070C14] border border-cyan-400/25 p-4 space-y-3.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-cyan-500/10 border border-cyan-400/35 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
                      <AudioLines size={18} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold tracking-wider uppercase text-white">
                          Voice Purification
                        </h3>
                        <span
                          className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                            purification.enabled
                              ? "bg-cyan-500/20 text-cyan-300 border-cyan-400/45"
                              : "bg-white/5 text-white/50 border-white/15"
                          }`}
                        >
                          {purification.enabled ? "ON" : "OFF"}
                        </span>
                      </div>
                      <p className="text-xs text-white/60 mt-0.5 leading-snug">
                        पेन गिरने, गाड़ी गुजरने और आसपास के शोर को रोककर सिर्फ़ असली इंसानी आवाज़ सुनता है।
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={purification.enabled}
                    aria-label="Voice Purification ON/OFF"
                    onClick={() => updatePurification({ enabled: !purification.enabled })}
                    className={`relative z-10 w-12 h-6 rounded-full transition-colors cursor-pointer shrink-0 border mt-1 ${
                      purification.enabled
                        ? "bg-cyan-500 border-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.45)]"
                        : "bg-white/10 border-white/25"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        purification.enabled ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                {/* Level Selector */}
                <div className="space-y-2 pt-2 border-t border-cyan-500/15">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold uppercase tracking-wider text-cyan-300">
                      नॉइज़ गेट स्तर
                    </span>
                    <span className="font-mono text-[10px] text-cyan-300/80">
                      280ms SPEECH GUARD
                    </span>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Voice Purification Level"
                    className="grid grid-cols-3 gap-2"
                  >
                    {PURIFICATION_LEVELS.map((lvl) => {
                      const active = purification.level === lvl.id;
                      return (
                        <button
                          key={lvl.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={!purification.enabled}
                          onClick={() => updatePurification({ level: lvl.id })}
                          className={`px-3 py-2 rounded-xl border text-center transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            active
                              ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.2)]"
                              : "bg-black/40 border-white/10 text-white/70 hover:border-cyan-400/40 hover:text-white"
                          }`}
                        >
                          <div className="text-sm font-bold leading-tight">{lvl.label}</div>
                          <div className="text-[10px] font-mono tracking-wider opacity-75 mt-0.5">
                            {lvl.code}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <p className="text-[11px] text-cyan-200/75 leading-snug">
                    {PURIFICATION_LEVELS.find((l) => l.id === purification.level)?.desc}
                  </p>
                </div>

                {/* Anti-Noise Stop Toggle */}
                <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white">
                      शोर पर बीच में मत रुको (Anti-Noise Stop)
                    </div>
                    <p className="text-[10px] text-white/55">
                      लगातार 0.28s असली आवाज़ पर ही रुकेगी — पेन/गाड़ी पर नहीं
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={decoderSettings.strictBargeIn}
                    onClick={() =>
                      updateDecoder({
                        ...decoderSettings,
                        strictBargeIn: !decoderSettings.strictBargeIn,
                      })
                    }
                    className={`w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 border ${
                      decoderSettings.strictBargeIn
                        ? "bg-cyan-500 border-cyan-300"
                        : "bg-white/10 border-white/25"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        decoderSettings.strictBargeIn ? "translate-x-5" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>
              </section>

              {/* SECTION 4: FEMALE VOICE SELECTION */}
              <section aria-label="Sweet Female Voices" className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
                    <Sparkles size={13} />
                    सुहानी की आवाज़ (Female Voices)
                  </h3>
                  <span className="text-[10px] font-mono text-cyan-300/70">
                    HI • EN • GU
                  </span>
                </div>

                <div className="space-y-2.5">
                  {FEMALE_VOICES.map((voice) => {
                    const isSelected = selectedVoice === voice.id;
                    return (
                      <button
                        key={voice.id}
                        type="button"
                        onClick={() => handleApplyVoice(voice.id)}
                        className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col gap-2 ${
                          isSelected
                            ? "bg-cyan-500/15 border-cyan-400/70 shadow-[0_0_20px_rgba(34,211,238,0.16)]"
                            : "bg-[#070C14] border-white/10 hover:border-cyan-400/35"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-base font-bold text-white">{voice.name}</span>
                              <span className="text-xs font-semibold text-cyan-300">
                                • {voice.hindiName}
                              </span>
                            </div>
                            <span className="text-[11px] font-mono text-white/50">
                              {voice.tagline}
                            </span>
                          </div>

                          {isSelected ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-cyan-200 bg-cyan-500/25 px-2.5 py-1 rounded-lg border border-cyan-400/50 shrink-0">
                              <Check size={12} className="stroke-[3]" />
                              ACTIVE
                            </span>
                          ) : (
                            <span className="text-[11px] font-mono text-white/45 shrink-0">
                              SELECT
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-white/75 leading-relaxed">{voice.desc}</p>

                        <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px]">
                          <span className="font-mono text-cyan-300/80">{voice.languages}</span>
                          <span className="text-cyan-200 font-semibold">{voice.badge}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Sticky Footer */}
            <div className="shrink-0 bg-[#070B12] border-t border-cyan-500/25 px-4 py-3.5 flex items-center justify-between gap-3 safe-bottom relative z-20">
              <div className="min-w-0">
                <p className="text-[10px] font-mono uppercase text-cyan-300/60">Active Profile</p>
                <p className="text-xs font-semibold text-cyan-200 truncate">
                  {activeVoiceObj.name} •{" "}
                  {ownerProfile
                    ? decoderSettings.singleVoiceLockPaused
                      ? "Lock Paused"
                      : decoderSettings.onlyOwnerMode
                      ? `Locked (${activeSensObj.label})`
                      : "Lock OFF"
                    : "No Lock"}{" "}
                  • {smartListeningOn ? "Smart ON" : "Smart OFF"} •{" "}
                  {wakeWordState.enabled ? "Wake ON" : "Wake OFF"}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/75 hover:text-white text-xs font-semibold border border-white/10 transition-colors cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold shadow-[0_0_16px_rgba(34,211,238,0.35)] flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  {isSaved ? (
                    <>
                      <CheckCircle2 size={15} />
                      <span>Saved!</span>
                    </>
                  ) : (
                    <>
                      <Check size={15} className="stroke-[3]" />
                      <span>Save</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
