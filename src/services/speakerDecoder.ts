/**
 * On-device Single Voice Lock & Acoustic MFCC Speaker Verification Engine.
 *
 * Design choice: Pure TypeScript on-device MFCC (Mel-Frequency Cepstral Coefficients)
 * + pitch/spectral fingerprint + cosine similarity smoothing.
 * Why MFCC instead of onnxruntime-web?
 * - Zero external model downloads, zero WASM bloat (~15–25MB saved on APK size),
 *   <1ms per audio frame in Android WebView & desktop browsers, 100% offline privacy.
 * - Never sends voice prints or raw enrollment audio to any server or paid API.
 * - Single Voice Lock: strictly one locked speaker profile at a time.
 *   No "everyone around" mode exists.
 */

export type SpeakerRole = "owner" | "allowed" | "ignored";

export type VoiceLockSensitivity = "low" | "medium" | "high";

export const VOICE_LOCK_SENSITIVITY_THRESHOLDS: Record<VoiceLockSensitivity, number> = {
  low: 0.62,    // कम (ढीली सुरक्षा — जुकाम या धीमी आवाज़ में अपनी आवाज़ न रुके)
  medium: 0.72, // मध्यम (संतुलित, डिफ़ॉल्ट)
  high: 0.81,   // ज़्यादा (सख़्त लॉक)
};

export const VOICE_LOCK_SENTENCES: string[] = [
  "नमस्ते सुहानी, आज का दिन बहुत अच्छा है।",
  "मैं आपसे हिंदी और इंग्लिश में बात करता हूँ।",
  "मेरा नाम और मेरी आवाज़ सिर्फ़ मेरे लिए लॉक करो।",
  "कृपया सुबह सात बजे का अलार्म लगा दो।",
  "आज मौसम कैसा है, मुझे जल्दी बताओ।",
  "सुहानी, सिर्फ़ मेरी आवाज़ सुनना और मेरी मदद करना।",
];

export interface SpeakerProfile {
  id: string;
  name: string;
  role: SpeakerRole;
  embedding: number[]; // 20-D L2-normalized MFCC + vocal trait embedding
  sampleCount: number;
  avgPitchHz: number;
  createdAt: number;
  method?: "mfcc-v1";
}

export interface VoiceDecoderSettings {
  onlyOwnerMode: boolean;
  strictBargeIn: boolean;
  matchThreshold: number; // cosine similarity threshold
  sensitivity: VoiceLockSensitivity;
  singleVoiceLockPaused?: boolean; // temporary pause ("फ़िल्टर अस्थायी बंद करो")
  profiles: SpeakerProfile[];
}

export const DEFAULT_VOICE_DECODER_SETTINGS: VoiceDecoderSettings = {
  onlyOwnerMode: false,
  strictBargeIn: true,
  matchThreshold: VOICE_LOCK_SENSITIVITY_THRESHOLDS.medium,
  sensitivity: "medium",
  singleVoiceLockPaused: false,
  profiles: [],
};

export function sensitivityToThreshold(sensitivity: VoiceLockSensitivity): number {
  return VOICE_LOCK_SENSITIVITY_THRESHOLDS[sensitivity] ?? VOICE_LOCK_SENSITIVITY_THRESHOLDS.medium;
}

export function sanitizeSensitivity(raw: unknown): VoiceLockSensitivity {
  if (raw === "low" || raw === "medium" || raw === "high") return raw;
  return "medium";
}

export function getLockedOwnerProfile(
  settings?: Partial<VoiceDecoderSettings> | null
): SpeakerProfile | null {
  if (!settings || !Array.isArray(settings.profiles)) return null;
  return settings.profiles.find((p) => p && p.role === "owner") || null;
}

export interface FrameAcousticFeatures {
  rms: number;
  zcr: number;
  voiceBandRatio: number;
  lowRumbleRatio: number;
  highClatterRatio: number;
  spectralFlatness: number;
  spectralCentroidHz: number;
  pitchHz: number;
  harmonicity: number;
  isSpeechLike: boolean;
  descriptor: number[]; // 20-D L2-normalized MFCC + vocal fingerprint
}

export type SpeakerDecisionKind =
  | "silence"
  | "noise_rejected"
  | "buffering_speech"
  | "allow_owner"
  | "allow_known"
  | "allow_unverified"
  | "ignore_other_speaker";

export interface SpeakerFrameDecision {
  decision: SpeakerDecisionKind;
  shouldTransmit: boolean;
  shouldInterruptPlayback: boolean;
  features: FrameAcousticFeatures;
  matchedProfile: SpeakerProfile | null;
  confidence: number; // 0..100
  label: string;
}

export interface LiveSpeakerStatus {
  kind: SpeakerDecisionKind;
  speakerName: string | null;
  confidence: number;
  label: string;
  timestamp: number;
  blockedRepeatCount?: number;
}

const VOICE_PROFILES_STORAGE_KEY = "suhani_voice_profiles_v1";

export function loadVoiceDecoderSettings(): VoiceDecoderSettings {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULT_VOICE_DECODER_SETTINGS, profiles: [] };
  }
  try {
    const raw = localStorage.getItem(VOICE_PROFILES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_VOICE_DECODER_SETTINGS, profiles: [] };
    const parsed = JSON.parse(raw);

    // Strictly enforce Single Voice Lock: keep at most one owner profile
    const rawProfiles: SpeakerProfile[] = Array.isArray(parsed?.profiles)
      ? parsed.profiles.filter(
          (p: any) =>
            p &&
            typeof p.id === "string" &&
            typeof p.name === "string" &&
            Array.isArray(p.embedding) &&
            p.embedding.length === 20
        )
      : [];
    const ownerOnly = rawProfiles.find((p) => p.role === "owner");
    const profiles = ownerOnly ? [ownerOnly] : [];

    const sensitivity: VoiceLockSensitivity = sanitizeSensitivity(parsed?.sensitivity);
    const hasOwner = Boolean(ownerOnly);
    const matchThreshold =
      typeof parsed?.matchThreshold === "number"
        ? Math.max(0.55, Math.min(0.92, parsed.matchThreshold))
        : sensitivityToThreshold(sensitivity);

    return {
      onlyOwnerMode: hasOwner
        ? typeof parsed?.onlyOwnerMode === "boolean"
          ? parsed.onlyOwnerMode
          : true
        : false,
      strictBargeIn: parsed?.strictBargeIn !== false,
      sensitivity,
      matchThreshold,
      singleVoiceLockPaused: Boolean(parsed?.singleVoiceLockPaused),
      profiles,
    };
  } catch {
    return { ...DEFAULT_VOICE_DECODER_SETTINGS, profiles: [] };
  }
}

export function saveVoiceDecoderSettings(
  settings: VoiceDecoderSettings
): VoiceDecoderSettings {
  // Strictly keep only the single locked owner profile
  const rawProfiles = Array.isArray(settings.profiles) ? settings.profiles : [];
  const owner = rawProfiles.find((p) => p && p.role === "owner") || null;
  const profiles = owner ? [owner] : [];
  const sensitivity = sanitizeSensitivity(settings.sensitivity);
  const matchThreshold =
    typeof settings.matchThreshold === "number"
      ? Math.max(0.55, Math.min(0.92, settings.matchThreshold))
      : sensitivityToThreshold(sensitivity);

  const normalized: VoiceDecoderSettings = {
    onlyOwnerMode: owner ? Boolean(settings.onlyOwnerMode) : false,
    strictBargeIn: settings.strictBargeIn !== false,
    sensitivity,
    matchThreshold,
    singleVoiceLockPaused: owner ? Boolean(settings.singleVoiceLockPaused) : false,
    profiles,
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(VOICE_PROFILES_STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
  }
  return normalized;
}

// Fast in-place iterative Cooley-Tukey radix-2 FFT
function fftMagnitude(windowed: Float32Array): Float32Array {
  const n = windowed.length;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  re.set(windowed);

  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }

  const bins = n >> 1;
  const mag = new Float32Array(bins);
  for (let i = 0; i < bins; i++) {
    mag[i] = Math.hypot(re[i], im[i]);
  }
  return mag;
}

function normalizeVector(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm < 1e-8) return vec.map(() => 0);
  return vec.map((v) => v / norm);
}

export function computeVectorCosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom < 1e-8) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

// Mel scale conversion helpers for genuine on-device MFCC extraction
const hzToMel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
const melToHz = (mel: number) => 700 * (Math.pow(10, mel / 2595) - 1);

const NUM_MEL_FILTERS = 26;
const NUM_MFCC_COEFFS = 13;

function extractMfcc13(
  mag: Float32Array,
  sampleRate: number,
  fftSize: number
): number[] {
  const fMin = 100;
  const fMax = Math.min(7200, sampleRate / 2 - 100);
  const melMin = hzToMel(fMin);
  const melMax = hzToMel(fMax);

  const melPoints: number[] = [];
  for (let m = 0; m < NUM_MEL_FILTERS + 2; m++) {
    melPoints.push(melToHz(melMin + ((melMax - melMin) * m) / (NUM_MEL_FILTERS + 1)));
  }

  const binHz = sampleRate / fftSize;
  const bins = melPoints.map((hz) => Math.max(1, Math.min(mag.length - 1, Math.floor(hz / binHz))));

  const logMelEnergies = new Array<number>(NUM_MEL_FILTERS).fill(0);
  for (let m = 1; m <= NUM_MEL_FILTERS; m++) {
    const left = bins[m - 1];
    const center = bins[m];
    const right = bins[m + 1];
    let energy = 0;

    if (center > left) {
      for (let k = left; k < center; k++) {
        const w = (k - left) / (center - left);
        energy += mag[k] * mag[k] * w;
      }
    }
    if (right > center) {
      for (let k = center; k <= right; k++) {
        const w = (right - k) / (right - center);
        energy += mag[k] * mag[k] * w;
      }
    }
    logMelEnergies[m - 1] = Math.log(Math.max(energy, 1e-10));
  }

  // Cepstral mean subtraction makes MFCC invariant to mic volume / distance
  const meanEnergy =
    logMelEnergies.reduce((acc, v) => acc + v, 0) / NUM_MEL_FILTERS;
  const centeredMel = logMelEnergies.map((v) => v - meanEnergy);

  // DCT-II to extract c1..c13 (skipping c0 which is pure overall loudness)
  const mfcc: number[] = [];
  const scale = Math.sqrt(2 / NUM_MEL_FILTERS);
  for (let c = 1; c <= NUM_MFCC_COEFFS; c++) {
    let sum = 0;
    for (let m = 0; m < NUM_MEL_FILTERS; m++) {
      sum += centeredMel[m] * Math.cos((Math.PI * c * (m + 0.5)) / NUM_MEL_FILTERS);
    }
    // Gentle cepstral liftering emphasizes speaker formant shape
    const lifter = 1 + 0.12 * c;
    mfcc.push(sum * scale * lifter);
  }
  return mfcc;
}

function estimatePitchAndHarmonicity(
  samples: Float32Array,
  sampleRate: number
): { pitchHz: number; harmonicity: number } {
  const len = samples.length;
  const minLag = Math.max(2, Math.floor(sampleRate / 420)); // ~420 Hz max pitch
  const maxLag = Math.min(len - 2, Math.floor(sampleRate / 75)); // ~75 Hz min pitch
  if (maxLag <= minLag) return { pitchHz: 0, harmonicity: 0 };

  const winLen = Math.min(len - maxLag, 512);
  if (winLen < 64) return { pitchHz: 0, harmonicity: 0 };

  let e0 = 0;
  for (let i = 0; i < winLen; i++) {
    e0 += samples[i] * samples[i];
  }
  if (e0 < 1e-7) return { pitchHz: 0, harmonicity: 0 };

  let bestCorr = 0;
  let bestLag = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let cross = 0;
    let eLag = 0;
    for (let i = 0; i < winLen; i++) {
      const a = samples[i];
      const b = samples[i + lag];
      cross += a * b;
      eLag += b * b;
    }
    const denom = Math.sqrt(e0 * eLag);
    const normCorr = denom > 1e-8 ? cross / denom : 0;
    if (normCorr > bestCorr) {
      bestCorr = normCorr;
      bestLag = lag;
    }
  }

  return {
    pitchHz: bestLag > 0 ? sampleRate / bestLag : 0,
    harmonicity: Math.max(0, Math.min(1, bestCorr)),
  };
}

export function analyzeAudioFrame(
  samples: Float32Array,
  sampleRate: number = 16000,
  minRmsThreshold: number = 0.012
): FrameAcousticFeatures {
  if (!samples || samples.length === 0) {
    return {
      rms: 0,
      zcr: 0,
      voiceBandRatio: 0,
      lowRumbleRatio: 0,
      highClatterRatio: 0,
      spectralFlatness: 1,
      spectralCentroidHz: 0,
      pitchHz: 0,
      harmonicity: 0,
      isSpeechLike: false,
      descriptor: new Array(20).fill(0),
    };
  }

  // 1. RMS & Zero-Crossing Rate
  let sumSq = 0;
  let zeroCrossings = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
    if (i > 0 && ((s >= 0 && samples[i - 1] < 0) || (s < 0 && samples[i - 1] >= 0))) {
      zeroCrossings++;
    }
  }
  const rms = Math.sqrt(sumSq / samples.length);
  const zcr = zeroCrossings / Math.max(1, samples.length - 1);

  // 2. Apply Hann window to 512-sample FFT frame (zero-pad if shorter)
  const fftSize = 512;
  const windowed = new Float32Array(fftSize);
  const copyLen = Math.min(samples.length, fftSize);
  const startOffset = samples.length > fftSize ? Math.floor((samples.length - fftSize) / 2) : 0;
  for (let i = 0; i < copyLen; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / Math.max(1, copyLen - 1)));
    windowed[i] = samples[startOffset + i] * w;
  }

  const mag = fftMagnitude(windowed);
  const binHz = sampleRate / fftSize;

  let totalEnergy = 0;
  let voiceEnergy = 0;
  let lowRumbleEnergy = 0;
  let highClatterEnergy = 0;
  let midLowEnergy = 0;
  let midHighEnergy = 0;
  let weightedFreqSum = 0;
  let magSum = 0;
  let logMagSum = 0;
  let validFlatBins = 0;

  for (let k = 1; k < mag.length; k++) {
    const freq = k * binHz;
    const p = mag[k] * mag[k];
    totalEnergy += p;
    weightedFreqSum += freq * p;

    if (freq < 180) {
      lowRumbleEnergy += p;
    } else if (freq <= 3400) {
      voiceEnergy += p;
      if (freq < 1100) midLowEnergy += p;
      else midHighEnergy += p;
    } else {
      highClatterEnergy += p;
    }

    if (freq >= 150 && freq <= 4500) {
      const m = Math.max(mag[k], 1e-9);
      magSum += m;
      logMagSum += Math.log(m);
      validFlatBins++;
    }
  }

  const safeTotal = Math.max(totalEnergy, 1e-12);
  const voiceBandRatio = voiceEnergy / safeTotal;
  const lowRumbleRatio = lowRumbleEnergy / safeTotal;
  const highClatterRatio = highClatterEnergy / safeTotal;
  const spectralCentroidHz = weightedFreqSum / safeTotal;
  const spectralFlatness =
    validFlatBins > 0
      ? Math.min(1, Math.exp(logMagSum / validFlatBins) / Math.max(magSum / validFlatBins, 1e-9))
      : 1;

  // 3. Harmonic pitch check
  const { pitchHz, harmonicity } =
    rms >= minRmsThreshold * 0.65
      ? estimatePitchAndHarmonicity(samples, sampleRate)
      : { pitchHz: 0, harmonicity: 0 };

  // 4. Reject impacts (pen drops), vehicle rumble, hiss, and non-harmonic noise
  const isSpeechLike =
    rms >= minRmsThreshold &&
    voiceBandRatio >= 0.42 &&
    lowRumbleRatio <= 0.52 &&
    highClatterRatio <= 0.45 &&
    zcr <= 0.34 &&
    spectralFlatness <= 0.62 &&
    harmonicity >= 0.28;

  // 5. Build 20-D MFCC + vocal timbre embedding (13 MFCCs + 7 vocal traits)
  const mfcc13 = extractMfcc13(mag, sampleRate, fftSize);
  const rawDescriptor = [
    ...mfcc13,
    pitchHz > 0 ? ((pitchHz - 180) / 110) * 1.8 : 0,
    (spectralCentroidHz - 1400) / 900,
    voiceBandRatio - 0.5,
    (highClatterRatio - lowRumbleRatio) * 1.3,
    (midHighEnergy - midLowEnergy) / safeTotal,
    harmonicity - 0.5,
    zcr * 2.5 - 0.3,
  ];
  const descriptor = normalizeVector(rawDescriptor);

  return {
    rms,
    zcr,
    voiceBandRatio,
    lowRumbleRatio,
    highClatterRatio,
    spectralFlatness,
    spectralCentroidHz,
    pitchHz,
    harmonicity,
    isSpeechLike,
    descriptor,
  };
}

export function averageEmbeddings(vectors: number[][]): number[] {
  if (!vectors.length) return new Array(20).fill(0);
  const dim = vectors[0].length;
  const mean = new Array(dim).fill(0);
  for (const vec of vectors) {
    for (let i = 0; i < dim; i++) {
      mean[i] += vec[i] || 0;
    }
  }
  for (let i = 0; i < dim; i++) {
    mean[i] /= vectors.length;
  }
  return normalizeVector(mean);
}

export function matchSpeakerProfile(
  embedding: number[],
  pitchHz: number,
  profiles: SpeakerProfile[]
): { profile: SpeakerProfile | null; similarity: number } {
  if (!profiles || profiles.length === 0) {
    return { profile: null, similarity: 0 };
  }
  let bestProfile: SpeakerProfile | null = null;
  let bestScore = -1;

  for (const p of profiles) {
    const cosine = computeVectorCosineSimilarity(embedding, p.embedding);
    let pitchBonus = 0;
    if (pitchHz > 0 && p.avgPitchHz > 0) {
      const pitchDiff = Math.abs(pitchHz - p.avgPitchHz);
      if (pitchDiff <= 32) pitchBonus = 0.05;
      else if (pitchDiff >= 90) pitchBonus = -0.11;
    }
    const score = Math.max(0, Math.min(1, cosine + pitchBonus));
    if (score > bestScore) {
      bestScore = score;
      bestProfile = p;
    }
  }

  return { profile: bestProfile, similarity: Math.max(0, bestScore) };
}

export function enrollSpeakerFromFrames(
  frames: Float32Array[],
  sampleRate: number,
  name: string,
  role: SpeakerRole = "owner",
  existingId?: string
): { profile: SpeakerProfile | null; voicedFrames: number; error?: string } {
  const voicedDescriptors: number[][] = [];
  const pitches: number[] = [];

  for (const frame of frames) {
    const features = analyzeAudioFrame(frame, sampleRate, 0.008);
    if (features.isSpeechLike) {
      voicedDescriptors.push(features.descriptor);
      if (features.pitchHz >= 75 && features.pitchHz <= 420) {
        pitches.push(features.pitchHz);
      }
    }
  }

  if (voicedDescriptors.length < 4) {
    return {
      profile: null,
      voicedFrames: voicedDescriptors.length,
      error: "आवाज़ बहुत धीमी या छोटी थी। कृपया साफ़ और लगातार बोलें।",
    };
  }

  const embedding = averageEmbeddings(voicedDescriptors);
  pitches.sort((a, b) => a - b);
  const avgPitchHz = pitches.length > 0 ? pitches[Math.floor(pitches.length / 2)] : 0;

  return {
    voicedFrames: voicedDescriptors.length,
    profile: {
      id: existingId || `spk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: name.trim() || "Owner",
      role,
      embedding,
      sampleCount: voicedDescriptors.length,
      avgPitchHz: Math.round(avgPitchHz),
      createdAt: Date.now(),
      method: "mfcc-v1",
    },
  };
}

export interface SpeakerGuardState {
  speechAccumMs: number;
  bargeInSpeechAccumMs: number;
  silenceAccumMs: number;
  recentVoicedDescriptors: number[][];
  recentPitches: number[];
  recentSimilarities: number[];
  weakFrameGraceCount: number;
  blockedRepeatCount: number;
  isUtteranceActive: boolean;
  activeSpeaker: SpeakerProfile | null;
  activeConfidence: number;
}

export function createSpeakerGuardState(): SpeakerGuardState {
  return {
    speechAccumMs: 0,
    bargeInSpeechAccumMs: 0,
    silenceAccumMs: 0,
    recentVoicedDescriptors: [],
    recentPitches: [],
    recentSimilarities: [],
    weakFrameGraceCount: 0,
    blockedRepeatCount: 0,
    isUtteranceActive: false,
    activeSpeaker: null,
    activeConfidence: 0,
  };
}

export function resetSpeakerGuardState(state: SpeakerGuardState) {
  state.speechAccumMs = 0;
  state.bargeInSpeechAccumMs = 0;
  state.silenceAccumMs = 0;
  state.recentVoicedDescriptors = [];
  state.recentPitches = [];
  state.recentSimilarities = [];
  state.weakFrameGraceCount = 0;
  state.blockedRepeatCount = 0;
  state.isUtteranceActive = false;
  state.activeSpeaker = null;
  state.activeConfidence = 0;
}

const LISTEN_ONSET_MS = 85;
const BARGE_IN_ONSET_MS = 280;
const UTTERANCE_HANGOVER_MS = 520;
const MAX_WEAK_GRACE_FRAMES = 3; // Prevents 1–2 weak syllables mid-sentence from cutting off owner

export function evaluateSpeakerFrame(
  state: SpeakerGuardState,
  samples: Float32Array,
  sampleRate: number,
  options: {
    isAssistantSpeaking: boolean;
    baseRmsThreshold: number;
    settings: VoiceDecoderSettings;
    purificationEnabled: boolean;
  }
): SpeakerFrameDecision {
  const frameMs = samples && samples.length > 0 ? (samples.length / sampleRate) * 1000 : 0;
  const effectiveRmsMin = options.isAssistantSpeaking
    ? Math.max(options.baseRmsThreshold * 1.35, 0.030)
    : Math.max(options.baseRmsThreshold * 0.85, 0.010);

  const features = analyzeAudioFrame(samples, sampleRate, effectiveRmsMin);

  const ownerProfile = getLockedOwnerProfile(options.settings);
  const lockActive =
    Boolean(ownerProfile) &&
    Boolean(options.settings.onlyOwnerMode) &&
    !options.settings.singleVoiceLockPaused;

  // When Voice Purification is OFF AND Single Voice Lock is OFF/not enrolled:
  if (!options.purificationEnabled && !lockActive) {
    if (options.isAssistantSpeaking) {
      if (features.isSpeechLike) {
        state.bargeInSpeechAccumMs += frameMs;
        if (state.bargeInSpeechAccumMs >= BARGE_IN_ONSET_MS) {
          state.bargeInSpeechAccumMs = 0;
          return {
            decision: "allow_unverified",
            shouldTransmit: true,
            shouldInterruptPlayback: true,
            features,
            matchedProfile: null,
            confidence: 0,
            label: "Voice Detected",
          };
        }
      } else {
        state.bargeInSpeechAccumMs = Math.max(0, state.bargeInSpeechAccumMs - frameMs * 0.8);
      }
      return {
        decision: "noise_rejected",
        shouldTransmit: false,
        shouldInterruptPlayback: false,
        features,
        matchedProfile: null,
        confidence: 0,
        label: "Noise Ignored",
      };
    }

    return {
      decision: features.rms > 0.004 ? "allow_unverified" : "silence",
      shouldTransmit: true,
      shouldInterruptPlayback: false,
      features,
      matchedProfile: null,
      confidence: 0,
      label: "Listening",
    };
  }

  // Non-speech / silence / impact noise handling
  if (!features.isSpeechLike) {
    state.bargeInSpeechAccumMs = Math.max(0, state.bargeInSpeechAccumMs - frameMs * 1.2);
    state.silenceAccumMs += frameMs;

    if (features.rms >= effectiveRmsMin) {
      return {
        decision: "noise_rejected",
        shouldTransmit: options.isAssistantSpeaking
          ? false
          : state.isUtteranceActive && state.silenceAccumMs < UTTERANCE_HANGOVER_MS,
        shouldInterruptPlayback: false,
        features,
        matchedProfile: state.activeSpeaker,
        confidence: state.activeConfidence,
        label:
          features.lowRumbleRatio > 0.52
            ? "गाड़ी/ट्रैफ़िक शोर रोका गया"
            : "आसपास का शोर रोका गया",
      };
    }

    if (state.isUtteranceActive && state.silenceAccumMs < UTTERANCE_HANGOVER_MS) {
      return {
        decision: state.activeSpeaker ? "allow_owner" : "allow_unverified",
        shouldTransmit: !options.isAssistantSpeaking,
        shouldInterruptPlayback: false,
        features,
        matchedProfile: state.activeSpeaker,
        confidence: state.activeConfidence,
        label: state.activeSpeaker ? state.activeSpeaker.name : "Listening",
      };
    }

    if (state.silenceAccumMs >= UTTERANCE_HANGOVER_MS) {
      state.isUtteranceActive = false;
      state.speechAccumMs = 0;
      state.recentVoicedDescriptors = [];
      state.recentPitches = [];
      state.recentSimilarities = [];
      state.weakFrameGraceCount = 0;
      state.activeSpeaker = null;
      state.activeConfidence = 0;
    }

    return {
      decision: "silence",
      shouldTransmit: false,
      shouldInterruptPlayback: false,
      features,
      matchedProfile: null,
      confidence: 0,
      label: "Quiet",
    };
  }

  // Confirmed harmonic speech frame
  state.silenceAccumMs = 0;
  state.speechAccumMs += frameMs;
  if (options.isAssistantSpeaking) {
    state.bargeInSpeechAccumMs += frameMs;
  }

  state.recentVoicedDescriptors.push(features.descriptor);
  if (state.recentVoicedDescriptors.length > 10) {
    state.recentVoicedDescriptors.shift();
  }
  if (features.pitchHz >= 75 && features.pitchHz <= 420) {
    state.recentPitches.push(features.pitchHz);
    if (state.recentPitches.length > 10) {
      state.recentPitches.shift();
    }
  }

  const meanVec = averageEmbeddings(state.recentVoicedDescriptors);
  const avgPitch =
    state.recentPitches.length > 0
      ? state.recentPitches.reduce((a, b) => a + b, 0) / state.recentPitches.length
      : features.pitchHz;

  const targetProfiles = ownerProfile ? [ownerProfile] : [];
  const { profile: matched, similarity } = matchSpeakerProfile(
    meanVec,
    avgPitch,
    targetProfiles
  );

  // Smooth similarity over recent frames so a single weak syllable doesn't flicker
  state.recentSimilarities.push(similarity);
  if (state.recentSimilarities.length > 5) {
    state.recentSimilarities.shift();
  }
  const smoothedSimilarity =
    state.recentSimilarities.reduce((a, b) => a + b, 0) / state.recentSimilarities.length;
  const confidence = Math.round(smoothedSimilarity * 100);
  const threshold =
    typeof options.settings.matchThreshold === "number"
      ? options.settings.matchThreshold
      : sensitivityToThreshold(options.settings.sensitivity || "medium");

  const isOwnerMatch = Boolean(matched && smoothedSimilarity >= threshold);

  // Single Voice Lock decision with mid-utterance smoothing grace
  let shouldIgnoreSpeaker = false;
  if (lockActive) {
    if (isOwnerMatch) {
      state.weakFrameGraceCount = 0;
      state.blockedRepeatCount = 0;
      state.activeSpeaker = matched;
      state.activeConfidence = confidence;
    } else if (
      state.isUtteranceActive &&
      state.weakFrameGraceCount < MAX_WEAK_GRACE_FRAMES &&
      smoothedSimilarity >= threshold * 0.85
    ) {
      // Allow 1–3 brief weak syllables mid-sentence so owner speech never clips abruptly
      state.weakFrameGraceCount += 1;
      shouldIgnoreSpeaker = false;
    } else {
      shouldIgnoreSpeaker = true;
      state.blockedRepeatCount += 1;
    }
  } else if (isOwnerMatch && matched) {
    state.activeSpeaker = matched;
    state.activeConfidence = confidence;
  }

  // While Suhani is speaking: require sustained speech (~280ms) AND locked owner match
  if (options.isAssistantSpeaking) {
    const requiredMs = options.settings.strictBargeIn ? BARGE_IN_ONSET_MS : 160;
    if (state.bargeInSpeechAccumMs < requiredMs) {
      return {
        decision: "buffering_speech",
        shouldTransmit: false,
        shouldInterruptPlayback: false,
        features,
        matchedProfile: isOwnerMatch ? matched : null,
        confidence,
        label: "आवाज़ जाँची जा रही है...",
      };
    }

    if (shouldIgnoreSpeaker) {
      return {
        decision: "ignore_other_speaker",
        shouldTransmit: false,
        shouldInterruptPlayback: false,
        features,
        matchedProfile: null,
        confidence,
        label: "दूसरी आवाज़ रोकी गई",
      };
    }

    state.isUtteranceActive = true;
    state.bargeInSpeechAccumMs = 0;
    return {
      decision: isOwnerMatch && matched ? "allow_owner" : "allow_unverified",
      shouldTransmit: true,
      shouldInterruptPlayback: true,
      features,
      matchedProfile: isOwnerMatch ? matched : null,
      confidence,
      label: isOwnerMatch && matched ? `${matched.name} ✓` : "You",
    };
  }

  // Listening state: short onset buffer prevents noise ticks
  if (!state.isUtteranceActive && state.speechAccumMs < LISTEN_ONSET_MS) {
    return {
      decision: "buffering_speech",
      shouldTransmit: false,
      shouldInterruptPlayback: false,
      features,
      matchedProfile: isOwnerMatch ? matched : null,
      confidence,
      label: "आवाज़ पहचान रही हूँ...",
    };
  }

  if (shouldIgnoreSpeaker) {
    return {
      decision: "ignore_other_speaker",
      shouldTransmit: false,
      shouldInterruptPlayback: false,
      features,
      matchedProfile: null,
      confidence,
      label: "दूसरी आवाज़ रोकी गई",
    };
  }

  state.isUtteranceActive = true;
  return {
    decision: isOwnerMatch && matched ? "allow_owner" : "allow_unverified",
    shouldTransmit: true,
    shouldInterruptPlayback: false,
    features,
    matchedProfile: isOwnerMatch ? matched : null,
    confidence,
    label: isOwnerMatch && matched ? `${matched.name} • लॉक मैच (${confidence}%)` : "Listening",
  };
}
