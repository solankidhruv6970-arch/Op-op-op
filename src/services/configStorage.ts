import { AppConfig } from "../types";
import NativePhoneControl, { isAndroidNative } from "../plugins/phoneControl";
import {
  CONFIG_STORAGE_KEY,
  API_KEY_BACKUP_STORAGE_KEY,
  SERVER_URL_BACKUP_STORAGE_KEY,
  getSavedApiKey,
  getSavedServerUrl,
  normalizeServerUrl,
  sanitizeApiKey,
} from "../utils/serverUrl";

export interface PersistConfigOptions {
  allowClearApiKey?: boolean;
  allowClearServerUrl?: boolean;
}

export interface PersistConfigResult {
  localSaved: boolean;
  nativeSaved: boolean;
  apiKeyVerified: boolean;
  effectiveConfig: AppConfig;
}

export function normalizeAppConfig(raw: any, fallback: AppConfig): AppConfig {
  if (!raw || typeof raw !== "object") return fallback;

  const cleanedKey = sanitizeApiKey(raw.apiKey);
  const cleanedServerUrl = normalizeServerUrl(raw.serverUrl);
  const voiceName = raw.voiceName === "Aoede" ? "Aoede" : "Kore";
  const rawName = String(raw.assistantName || "").trim();
  const assistantName =
    !rawName || /^(zoya|z\.o\.y\.a|s\.u\.h\.a\.n\.i)$/i.test(rawName)
      ? "Suhani"
      : rawName;

  return {
    ...fallback,
    ...raw,
    apiKey: cleanedKey || undefined,
    serverUrl: cleanedServerUrl || undefined,
    userName: String(raw.userName || fallback.userName || "Ashwani").trim() || "Ashwani",
    assistantName,
    voiceName,
    systemPrompt:
      typeof raw.systemPrompt === "string" && raw.systemPrompt.trim()
        ? raw.systemPrompt
        : fallback.systemPrompt,
  };
}

export function loadAppConfigSync(fallback: AppConfig): AppConfig {
  const backupApiKey = getSavedApiKey();
  const backupServerUrl = getSavedServerUrl();

  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem(CONFIG_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        const normalized = normalizeAppConfig(parsed, fallback);
        return {
          ...normalized,
          apiKey: normalized.apiKey || backupApiKey || undefined,
          serverUrl: normalized.serverUrl || backupServerUrl || undefined,
        };
      }
    }
  } catch (e) {
    console.warn("Failed to load zoya_app_config:", e);
  }

  return {
    ...fallback,
    apiKey: backupApiKey || fallback.apiKey || undefined,
    serverUrl: backupServerUrl || fallback.serverUrl || undefined,
  };
}

export function syncConfigToLocalStorage(
  config: AppConfig,
  options?: PersistConfigOptions
): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    const cleanedKey = sanitizeApiKey(config.apiKey);
    const cleanedServer = normalizeServerUrl(config.serverUrl);
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));

    if (options?.allowClearApiKey && !cleanedKey) {
      localStorage.removeItem(API_KEY_BACKUP_STORAGE_KEY);
    } else if (cleanedKey) {
      localStorage.setItem(API_KEY_BACKUP_STORAGE_KEY, cleanedKey);
    }

    if (options?.allowClearServerUrl && !cleanedServer) {
      localStorage.removeItem(SERVER_URL_BACKUP_STORAGE_KEY);
    } else if (cleanedServer) {
      localStorage.setItem(SERVER_URL_BACKUP_STORAGE_KEY, cleanedServer);
    }

    return localStorage.getItem(CONFIG_STORAGE_KEY) !== null;
  } catch (e) {
    console.warn("Failed to save config to localStorage:", e);
    return false;
  }
}

export async function persistAppConfig(
  config: AppConfig,
  options?: PersistConfigOptions
): Promise<PersistConfigResult> {
  const allowClearApiKey = Boolean(options?.allowClearApiKey);
  const allowClearServerUrl = Boolean(options?.allowClearServerUrl);

  let effectiveKey = sanitizeApiKey(config.apiKey);
  let effectiveServer = normalizeServerUrl(config.serverUrl);

  // Never silently wipe a previously saved key/serverUrl on partial settings saves
  if (!effectiveKey && !allowClearApiKey) {
    effectiveKey = getSavedApiKey();
  }
  if (!effectiveServer && !allowClearServerUrl) {
    effectiveServer = getSavedServerUrl();
  }

  const native = isAndroidNative();
  if (native && ((!effectiveKey && !allowClearApiKey) || (!effectiveServer && !allowClearServerUrl))) {
    try {
      const existingNative = await NativePhoneControl.loadAppConfig();
      if (!effectiveKey && !allowClearApiKey) {
        effectiveKey = sanitizeApiKey(existingNative?.apiKey);
      }
      if (!effectiveServer && !allowClearServerUrl) {
        effectiveServer = normalizeServerUrl(existingNative?.serverUrl);
      }
    } catch {}
  }

  const effectiveConfig: AppConfig = {
    ...config,
    apiKey: effectiveKey || undefined,
    serverUrl: effectiveServer || undefined,
    voiceName: config.voiceName === "Aoede" ? "Aoede" : "Kore",
  };

  const serialized = JSON.stringify(effectiveConfig);
  const localSaved = syncConfigToLocalStorage(effectiveConfig, {
    allowClearApiKey,
    allowClearServerUrl,
  });

  let nativeSaved = false;
  let apiKeyVerified = !effectiveKey;

  if (native) {
    try {
      const res = await NativePhoneControl.saveAppConfig({
        configJson: serialized,
        apiKey: effectiveKey || "",
        serverUrl: effectiveServer || "",
        clearApiKey: allowClearApiKey && !effectiveKey,
        clearServerUrl: allowClearServerUrl && !effectiveServer,
      });
      nativeSaved = Boolean(res?.saved);
      if (effectiveKey) {
        apiKeyVerified = res?.hasApiKey !== false;
        if (!apiKeyVerified) {
          const fallbackSave = await NativePhoneControl.saveApiKey({ apiKey: effectiveKey });
          apiKeyVerified = Boolean(fallbackSave?.saved && fallbackSave?.hasApiKey !== false);
          nativeSaved = nativeSaved || apiKeyVerified;
        }
      }
    } catch (e) {
      console.warn("Failed to save config to Android SharedPreferences:", e);
      // Fallback: try dedicated API key store even if full JSON save failed
      if (effectiveKey) {
        try {
          const fallbackSave = await NativePhoneControl.saveApiKey({ apiKey: effectiveKey });
          apiKeyVerified = Boolean(fallbackSave?.saved && fallbackSave?.hasApiKey !== false);
          nativeSaved = apiKeyVerified;
        } catch (fallbackErr) {
          console.warn("Fallback saveApiKey failed:", fallbackErr);
        }
      }
    }
  } else {
    apiKeyVerified = !effectiveKey || localSaved;
  }

  return { localSaved, nativeSaved, apiKeyVerified, effectiveConfig };
}

export async function loadNativeBackedAppConfig(
  fallback: AppConfig
): Promise<AppConfig | null> {
  if (!isAndroidNative()) return null;

  try {
    const res = await NativePhoneControl.loadAppConfig();
    const rawJson = (res?.configJson || "").trim();
    const nativeDedicatedKey = sanitizeApiKey(res?.apiKey);
    const nativeDedicatedServer = normalizeServerUrl(res?.serverUrl);
    const localBackupKey = getSavedApiKey();
    const localBackupServer = getSavedServerUrl();

    let parsed: any = null;
    if (rawJson) {
      try {
        parsed = JSON.parse(rawJson);
      } catch {
        parsed = null;
      }
    }

    const base = parsed ? normalizeAppConfig(parsed, fallback) : { ...fallback };
    const mergedKey =
      nativeDedicatedKey || sanitizeApiKey(base.apiKey) || localBackupKey || "";
    const mergedServer =
      nativeDedicatedServer || normalizeServerUrl(base.serverUrl) || localBackupServer || "";

    // Also probe dedicated native API key method if still empty
    let finalKey = mergedKey;
    if (!finalKey) {
      try {
        const keyRes = await NativePhoneControl.loadApiKey();
        finalKey = sanitizeApiKey(keyRes?.apiKey);
      } catch {}
    }

    if (!parsed && !finalKey && !mergedServer) {
      return null;
    }

    const normalized: AppConfig = {
      ...base,
      apiKey: finalKey || undefined,
      serverUrl: mergedServer || undefined,
    };

    // Keep localStorage + backup keys in sync with native storage
    syncConfigToLocalStorage(normalized);

    // Upgrade migration: if localStorage had a key missing from native SharedPreferences, backfill it
    if (finalKey && !nativeDedicatedKey) {
      void NativePhoneControl.saveApiKey({ apiKey: finalKey }).catch(() => {});
    }

    return normalized;
  } catch (e) {
    console.warn("Failed to load config from Android SharedPreferences:", e);
    return null;
  }
}
