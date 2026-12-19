import type { VoicePurificationConfig } from "./services/voicePurificationService";
import type { VoiceDecoderSettings } from "./services/speakerDecoder";
import type { WakeWordConfig } from "./services/wakeWordService";
import type { MorningBriefingConfig } from "./services/morningBriefingService";
import type { NotificationReaderConfig } from "./services/notificationReaderService";

export interface AppConfig {
  apiKey?: string;
  serverUrl?: string;
  userName: string;
  assistantName: string;
  systemPrompt: string;
  voiceName?: string;
  activeTopicOrScript?: string;
  voicePurification?: VoicePurificationConfig;
  speakerSettings?: VoiceDecoderSettings;
  wakeWord?: WakeWordConfig;
  morningBriefing?: MorningBriefingConfig;
  notificationReader?: NotificationReaderConfig;
}

export type AppState = "idle" | "listening" | "processing" | "speaking" | "reconnecting";
