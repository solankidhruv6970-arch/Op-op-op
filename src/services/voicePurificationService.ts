export type VoicePurificationLevel = "low" | "medium" | "high";

/**
 * Reserved extension slot for future speaker-specific voice print verification.
 * Intentionally unimplemented right now (placeholder only).
 */
export interface VoicePrintSlotConfig {
  status: "reserved";
  enrolled: false;
  profileId: string | null;
}

export interface SpeakerVerificationHook {
  readonly reserved: true;
  verifyFrame?: (samples: Float32Array, sampleRate: number) => Promise<boolean> | boolean;
}

export interface VoicePurificationConfig {
  enabled: boolean;
  level: VoicePurificationLevel;
  smartListening?: boolean;
  voicePrintSlot: VoicePrintSlotConfig;
}

export const VOICE_PURIFICATION_STORAGE_KEY = "suhani_voice_purification_config";
export const NOISE_GATE_CALIBRATION_MS = 1000;
export const NOISE_GATE_HANGOVER_MS = 300;

export const VOICE_PURIFICATION_SYSTEM_DIRECTIVE = `
[VOICE PURIFICATION, NOISE REJECTION & FOCUS ON MAIN SPEAKER]
- सिर्फ़ मुख्य यूज़र की आवाज़ पर ध्यान दो। पीछे की धीमी या दूर की आवाज़ों को अनदेखा करो।
- पेन/चीज़ गिरने की आवाज़, दरवाज़ा बंद होना, गाड़ी/हॉर्न/ट्रैफ़िक, पंखे या खांसी जैसी नॉन-स्पीच आवाज़ों पर कभी मत रुको और न ही जवाब दो।
- अगर कोई दूसरे लोग आपस में बात कर रहे हों और तुमसे बात नहीं कर रहे हों, तो चुप रहो और उन्हें अनदेखा करो।
- यूज़र जिस भाषा में बात करे — हिंदी, Hinglish, English या ગુજરાતી (Gujarati) — उसी भाषा में प्यार से जवाब दो।
- अगर बात साफ़ न सुनाई दे या अधूरी लगे, तो अंदाज़ा मत लगाओ, यूज़र से पूछो: 'क्या आपने यह कहा?'`;

export const SMART_LISTENING_SYSTEM_DIRECTIVE = `
[स्मार्ट सुनना — SMART LISTENING & SELF-CORRECTION]
यूज़र बोलकर बात करता है। छोटी उच्चारण की ग़लतियों, दोहराव, रुकावट और Hinglish को समझदारी से सुधारकर असली मतलब निकालो। मतलब साफ़ न हो तो अंदाज़ा मत लगाओ, एक छोटा सवाल पूछो। ख़तरनाक काम (पैसे, डिलीट, मैसेज भेजना) पर हमेशा दोहराकर पुष्टि लो।
- अगर यूज़र रुक-रुककर बोले या बीच में अपनी बात बदल दे (जैसे "नहीं, मेरा मतलब था...", "सॉरी...", "I meant..."), तो सिर्फ़ आखिरी सही मतलब पर ध्यान दो।
- हिंदी, Hinglish, English और ગુજરાતી (Gujarati) के मिले-जुले शब्दों को स्वाभाविक रूप से समझो।`;

export const DEFAULT_VOICE_PURIFICATION_CONFIG: VoicePurificationConfig = {
  enabled: true,
  level: "medium",
  smartListening: true,
  voicePrintSlot: {
    status: "reserved",
    enrolled: false,
    profileId: null,
  },
};

export function sanitizeVoicePurificationLevel(raw: unknown): VoicePurificationLevel {
  if (raw === "low" || raw === "medium" || raw === "high") {
    return raw;
  }
  return "medium";
}

export function loadVoicePurificationConfig(): VoicePurificationConfig {
  if (typeof localStorage === "undefined") {
    return {
      ...DEFAULT_VOICE_PURIFICATION_CONFIG,
      voicePrintSlot: { ...DEFAULT_VOICE_PURIFICATION_CONFIG.voicePrintSlot },
    };
  }
  try {
    const raw = localStorage.getItem(VOICE_PURIFICATION_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_VOICE_PURIFICATION_CONFIG,
        voicePrintSlot: { ...DEFAULT_VOICE_PURIFICATION_CONFIG.voicePrintSlot },
      };
    }
    const parsed = JSON.parse(raw);
    return {
      enabled: typeof parsed?.enabled === "boolean" ? parsed.enabled : true,
      level: sanitizeVoicePurificationLevel(parsed?.level),
      smartListening: typeof parsed?.smartListening === "boolean" ? parsed.smartListening : true,
      voicePrintSlot: {
        status: "reserved",
        enrolled: false,
        profileId: null,
      },
    };
  } catch {
    return {
      ...DEFAULT_VOICE_PURIFICATION_CONFIG,
      voicePrintSlot: { ...DEFAULT_VOICE_PURIFICATION_CONFIG.voicePrintSlot },
    };
  }
}

export function saveVoicePurificationConfig(config: VoicePurificationConfig): VoicePurificationConfig {
  const normalized: VoicePurificationConfig = {
    enabled: Boolean(config.enabled),
    level: sanitizeVoicePurificationLevel(config.level),
    smartListening: typeof config.smartListening === "boolean" ? config.smartListening : true,
    voicePrintSlot: {
      status: "reserved",
      enrolled: false,
      profileId: null,
    },
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(VOICE_PURIFICATION_STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
  }
  return normalized;
}

export function computeNoiseGateThreshold(
  ambientFloorRms: number,
  level: VoicePurificationLevel
): number {
  const safeFloor = Math.max(0.001, Number.isFinite(ambientFloorRms) ? ambientFloorRms : 0.006);
  if (level === "high") {
    return Math.max(0.024, Math.min(0.125, safeFloor * 3.4));
  }
  if (level === "low") {
    return Math.max(0.008, Math.min(0.055, safeFloor * 1.65));
  }
  return Math.max(0.014, Math.min(0.085, safeFloor * 2.35));
}

export function computeFrameRms(samples: Float32Array): number {
  if (!samples || samples.length === 0) return 0;
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSquares += s * s;
  }
  return Math.sqrt(sumSquares / samples.length);
}

/**
 * Lightweight detector for spoken self-corrections so they can be recorded under
 * Learning -> "mistakes" to help Suhani adapt to how the user speaks over time.
 */
export function detectSpeechCorrectionMistake(rawText: string): string | null {
  const text = (rawText || "").replace(/\s+/g, " ").trim();
  if (text.length < 8) return null;

  const patterns = [
    /(?:नहीं|नही|अरे नहीं)[, ]*(?:मेरा\s+मतलब(?:\s+था)?|मतलब\s+था)\s+(.{3,100})/i,
    /(?:nahi|nahin|no)[, ]*(?:mera\s+matlab(?:\s+tha)?|i\s+meant|i\s+mean)\s+(.{3,100})/i,
    /(?:sorry|सॉरी)[, ]*(?:मेरा\s+मतलब|mera\s+matlab|i\s+meant|i\s+mean)\s+(.{3,100})/i,
    /(?:बोलना\s+चाह\s+रहा\s+था|bolna\s+chah\s+raha\s+tha)\s+(.{3,100})/i,
  ];

  for (const re of patterns) {
    const match = text.match(re);
    if (match && match[1]) {
      const corrected = match[1].trim().replace(/[.।!?]+$/, "");
      if (corrected.length >= 2) {
        const snippet = text.length > 120 ? text.slice(0, 117) + "..." : text;
        return `बोलने में सुधार: "${snippet}" → सही मतलब: "${corrected}"`;
      }
    }
  }
  return null;
}

export interface AdaptiveNoiseGateState {
  isCalibrating: boolean;
  calibrationSamplesCount: number;
  calibrationSamplesTarget: number;
  calibrationRmsHistory: number[];
  ambientFloorRms: number;
  hangoverRemainingSamples: number;
  hangoverSamplesTarget: number;
  gateOpen: boolean;
}

export function createAdaptiveNoiseGateState(sampleRate: number = 16000): AdaptiveNoiseGateState {
  return {
    isCalibrating: true,
    calibrationSamplesCount: 0,
    calibrationSamplesTarget: Math.round(sampleRate * (NOISE_GATE_CALIBRATION_MS / 1000)),
    calibrationRmsHistory: [],
    ambientFloorRms: 0.006,
    hangoverRemainingSamples: 0,
    hangoverSamplesTarget: Math.round(sampleRate * (NOISE_GATE_HANGOVER_MS / 1000)),
    gateOpen: false,
  };
}

export function evaluateAdaptiveNoiseGateFrame(
  state: AdaptiveNoiseGateState,
  samples: Float32Array,
  config: Pick<VoicePurificationConfig, "enabled" | "level">
): {
  gateOpen: boolean;
  shouldTransmit: boolean;
  rms: number;
  threshold: number;
  ambientFloorRms: number;
  isCalibrating: boolean;
} {
  const rms = computeFrameRms(samples);

  if (state.isCalibrating) {
    state.calibrationSamplesCount += samples.length;
    state.calibrationRmsHistory.push(rms);
    const sorted = state.calibrationRmsHistory.slice().sort((a, b) => a - b);
    const keepCount = Math.max(1, Math.floor(sorted.length * 0.7));
    let sum = 0;
    for (let i = 0; i < keepCount; i++) {
      sum += sorted[i];
    }
    state.ambientFloorRms = Math.max(0.002, Math.min(0.045, sum / keepCount));
    if (state.calibrationSamplesCount >= state.calibrationSamplesTarget) {
      state.isCalibrating = false;
    }
  } else if (!state.gateOpen) {
    state.ambientFloorRms = state.ambientFloorRms * 0.985 + Math.min(rms, 0.04) * 0.015;
  }

  const openThreshold = computeNoiseGateThreshold(state.ambientFloorRms, config.level);
  const closeThreshold = openThreshold * 0.82;

  if (!config.enabled) {
    state.gateOpen = true;
    state.hangoverRemainingSamples = 0;
    return {
      gateOpen: true,
      shouldTransmit: true,
      rms,
      threshold: openThreshold,
      ambientFloorRms: state.ambientFloorRms,
      isCalibrating: state.isCalibrating,
    };
  }

  const activeThreshold = state.gateOpen ? closeThreshold : openThreshold;
  if (rms >= activeThreshold) {
    state.gateOpen = true;
    state.hangoverRemainingSamples = state.hangoverSamplesTarget;
  } else if (state.hangoverRemainingSamples > 0) {
    state.gateOpen = true;
    state.hangoverRemainingSamples = Math.max(0, state.hangoverRemainingSamples - samples.length);
  } else {
    state.gateOpen = false;
  }

  return {
    gateOpen: state.gateOpen,
    shouldTransmit: state.gateOpen,
    rms,
    threshold: openThreshold,
    ambientFloorRms: state.ambientFloorRms,
    isCalibrating: state.isCalibrating,
  };
}
