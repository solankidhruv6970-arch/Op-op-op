/**
 * Wake Word ("सुहानी") Configuration & Matching Service.
 *
 * Uses Android's built-in free on-device SpeechRecognizer inside a Foreground Service
 * (SuhaniWakeWordService) with a persistent notification ("सुहानी सुन रही है").
 * On web preview, supports optional Web Speech API listening when toggled ON.
 * Default state: OFF (battery-friendly opt-in).
 */

export interface WakeWordConfig {
  enabled: boolean; // default false
}

export const WAKE_WORD_STORAGE_KEY = "suhani_wake_word_config";

export const DEFAULT_WAKE_WORD_CONFIG: WakeWordConfig = {
  enabled: false,
};

export const WAKE_WORD_BATTERY_WARNING =
  "चेतावनी: वेक वर्ड चालू रखने से बैकग्राउंड में माइक सुनता रहता है और फ़ोन की बैटरी थोड़ी ज़्यादा खर्च हो सकती है।";

export function loadWakeWordConfig(): WakeWordConfig {
  if (typeof localStorage === "undefined") {
    return { ...DEFAULT_WAKE_WORD_CONFIG };
  }
  try {
    const raw = localStorage.getItem(WAKE_WORD_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_WAKE_WORD_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed?.enabled),
    };
  } catch {
    return { ...DEFAULT_WAKE_WORD_CONFIG };
  }
}

export function saveWakeWordConfig(config: WakeWordConfig): WakeWordConfig {
  const normalized: WakeWordConfig = {
    enabled: Boolean(config?.enabled),
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(WAKE_WORD_STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
  }
  return normalized;
}

export function matchesWakeWordPhrase(transcript: string): boolean {
  if (!transcript || typeof transcript !== "string") return false;
  const lower = transcript.toLowerCase().trim();
  if (!lower) return false;
  return (
    lower.includes("सुहानी") ||
    lower.includes("suhani") ||
    lower.includes("suhaani") ||
    lower.includes("sohani") ||
    lower.includes("suhni") ||
    lower.includes("સુહાની")
  );
}
