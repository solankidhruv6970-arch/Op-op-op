import { Capacitor, registerPlugin } from "@capacitor/core";

export interface ZoyaServiceStatus {
  platform: "android" | "web";
  accessibilityEnabled: boolean;
  screenCaptureReady: boolean;
  hasCameraPermission: boolean;
  hasMicPermission: boolean;
  notificationAccessEnabled?: boolean;
}

export interface WakeWordStatus {
  running: boolean;
  paused: boolean;
  hasMicPermission: boolean;
}

export interface WakeWordEvent {
  transcript: string;
  timestamp: number;
}

export interface NotificationEvent {
  id: string;
  packageName: string;
  title: string;
  text: string;
  timestamp: number;
}

export interface PluginListenerHandle {
  remove: () => Promise<void>;
}

export interface ZoyaPhoneControlPlugin {
  getServiceStatus(): Promise<ZoyaServiceStatus>;
  openAccessibilitySettings(): Promise<{ opened: boolean }>;
  requestScreenCapture(): Promise<{ granted: boolean }>;
  captureScreen(): Promise<{ base64: string; mimeType: string; width: number; height: number }>;
  tap(options: { x: number; y: number }): Promise<{ success: boolean; message: string }>;
  typeText(options: { text: string }): Promise<{ success: boolean; message: string }>;
  scroll(options: { direction: "up" | "down" | "left" | "right" }): Promise<{ success: boolean; message: string }>;
  swipe(options: {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    durationMs?: number;
  }): Promise<{ success: boolean; message: string }>;
  switchApp(options: { appName: string }): Promise<{ success: boolean; packageName?: string }>;
  sendMessage(options: {
    app?: string;
    recipient?: string;
    message: string;
  }): Promise<{ success: boolean; app?: string }>;
  saveAppConfig(options: {
    configJson: string;
    apiKey?: string;
    serverUrl?: string;
    clearApiKey?: boolean;
    clearServerUrl?: boolean;
  }): Promise<{ saved: boolean; hasApiKey?: boolean; hasServerUrl?: boolean }>;
  loadAppConfig(): Promise<{ configJson: string; apiKey?: string; serverUrl?: string }>;
  saveApiKey(options: { apiKey?: string; clear?: boolean }): Promise<{ saved: boolean; hasApiKey?: boolean }>;
  loadApiKey(): Promise<{ apiKey: string }>;
  startWakeWord(): Promise<{ started: boolean }>;
  stopWakeWord(): Promise<{ stopped: boolean }>;
  pauseWakeWord(): Promise<{ paused: boolean }>;
  resumeWakeWord(): Promise<{ resumed: boolean }>;
  getWakeWordStatus(): Promise<WakeWordStatus>;
  consumePendingWakeWord(): Promise<{ detected: boolean; timestamp: number; transcript: string }>;
  isNotificationAccessEnabled(): Promise<{ enabled: boolean }>;
  openNotificationAccessSettings(): Promise<{ opened: boolean }>;
  updateNotificationReaderConfig(options: {
    enabled: boolean;
    allowedPackages: string[];
  }): Promise<{ saved: boolean }>;
  consumePendingNotifications(): Promise<{ items: NotificationEvent[] }>;
  addListener(
    eventName: "wakeWordDetected",
    listenerFunc: (event: WakeWordEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "notificationReceived",
    listenerFunc: (event: NotificationEvent) => void
  ): Promise<PluginListenerHandle>;
}

const NativePhoneControl = registerPlugin<ZoyaPhoneControlPlugin>("ZoyaPhoneControl", {
  web: (): ZoyaPhoneControlPlugin => ({
    async getServiceStatus() {
      return {
        platform: "web" as const,
        accessibilityEnabled: false,
        screenCaptureReady: false,
        hasCameraPermission: false,
        hasMicPermission: false,
      };
    },
    async openAccessibilitySettings() {
      return { opened: false };
    },
    async requestScreenCapture() {
      return { granted: false };
    },
    async captureScreen() {
      return { base64: "", mimeType: "image/jpeg", width: 0, height: 0 };
    },
    async tap({ x, y }: { x: number; y: number }) {
      return { success: true, message: `Web preview simulated tap at (${x}, ${y})` };
    },
    async typeText({ text }: { text: string }) {
      return { success: true, message: `Web preview simulated typing "${text}"` };
    },
    async scroll({ direction }: { direction: "up" | "down" | "left" | "right" }) {
      if (typeof window !== "undefined") {
        const delta = direction === "up" ? -240 : direction === "down" ? 240 : 0;
        window.scrollBy({ top: delta, behavior: "smooth" });
      }
      return { success: true, message: `Scrolled ${direction}` };
    },
    async swipe({
      startX,
      startY,
      endX,
      endY,
    }: {
      startX: number;
      startY: number;
      endX: number;
      endY: number;
    }) {
      return {
        success: true,
        message: `Web preview simulated swipe (${startX},${startY}) -> (${endX},${endY})`,
      };
    },
    async switchApp({ appName }: { appName: string }) {
      return { success: true, packageName: appName };
    },
    async sendMessage({
      app = "whatsapp",
      recipient = "",
      message,
    }: {
      app?: string;
      recipient?: string;
      message: string;
    }) {
      return {
        success: true,
        app: `${app}:${recipient || "draft"}:${message.slice(0, 20)}`,
      };
    },
    async saveAppConfig({
      configJson,
      apiKey,
      serverUrl,
      clearApiKey,
      clearServerUrl,
    }: {
      configJson: string;
      apiKey?: string;
      serverUrl?: string;
      clearApiKey?: boolean;
      clearServerUrl?: boolean;
    }) {
      try {
        if (typeof localStorage !== "undefined") {
          localStorage.setItem("zoya_app_config", configJson);
          if (clearApiKey) {
            localStorage.removeItem("suhani_gemini_api_key");
          } else if (apiKey && apiKey.trim()) {
            localStorage.setItem("suhani_gemini_api_key", apiKey.trim());
          }
          if (clearServerUrl) {
            localStorage.removeItem("suhani_server_url");
          } else if (serverUrl && serverUrl.trim()) {
            localStorage.setItem("suhani_server_url", serverUrl.trim());
          }
          return {
            saved: true,
            hasApiKey: Boolean(localStorage.getItem("suhani_gemini_api_key")),
            hasServerUrl: Boolean(localStorage.getItem("suhani_server_url")),
          };
        }
      } catch {}
      return { saved: false, hasApiKey: false, hasServerUrl: false };
    },
    async loadAppConfig() {
      try {
        if (typeof localStorage !== "undefined") {
          return {
            configJson: localStorage.getItem("zoya_app_config") || "",
            apiKey: localStorage.getItem("suhani_gemini_api_key") || "",
            serverUrl: localStorage.getItem("suhani_server_url") || "",
          };
        }
      } catch {}
      return { configJson: "", apiKey: "", serverUrl: "" };
    },
    async saveApiKey({ apiKey, clear }: { apiKey?: string; clear?: boolean }) {
      try {
        if (typeof localStorage !== "undefined") {
          if (clear) {
            localStorage.removeItem("suhani_gemini_api_key");
          } else if (apiKey && apiKey.trim()) {
            localStorage.setItem("suhani_gemini_api_key", apiKey.trim());
          }
          return {
            saved: true,
            hasApiKey: Boolean(localStorage.getItem("suhani_gemini_api_key")),
          };
        }
      } catch {}
      return { saved: false, hasApiKey: false };
    },
    async loadApiKey() {
      try {
        if (typeof localStorage !== "undefined") {
          return { apiKey: localStorage.getItem("suhani_gemini_api_key") || "" };
        }
      } catch {}
      return { apiKey: "" };
    },
    async startWakeWord() {
      return { started: true };
    },
    async stopWakeWord() {
      return { stopped: true };
    },
    async pauseWakeWord() {
      return { paused: true };
    },
    async resumeWakeWord() {
      return { resumed: true };
    },
    async getWakeWordStatus() {
      return { running: false, paused: false, hasMicPermission: false };
    },
    async consumePendingWakeWord() {
      return { detected: false, timestamp: 0, transcript: "" };
    },
    async isNotificationAccessEnabled() {
      return { enabled: false };
    },
    async openNotificationAccessSettings() {
      return { opened: false };
    },
    async updateNotificationReaderConfig() {
      return { saved: true };
    },
    async consumePendingNotifications() {
      return { items: [] };
    },
    async addListener() {
      return { remove: async () => {} };
    },
  }),
});

export function isAndroidNative(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
}

export default NativePhoneControl;
