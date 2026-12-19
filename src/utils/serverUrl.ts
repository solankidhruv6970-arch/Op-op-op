import { Capacitor } from "@capacitor/core";

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function sanitizeApiKey(rawKey?: string): string {
  if (!rawKey) return "";
  let cleaned = String(rawKey)
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim();

  // Strip accidental "GEMINI_API_KEY=" or "API_KEY=" prefix
  cleaned = cleaned.replace(/^(?:export\s+)?(?:GEMINI_API_KEY|API_KEY)\s*=\s*/i, "").trim();

  // Strip wrapping single or double quotes
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Strip internal whitespace / newlines introduced by copy-paste on mobile
  cleaned = cleaned.replace(/\s+/g, "");
  return cleaned;
}

export function normalizeServerUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) return "";

  let candidate = trimmed.replace(/\/+$/, "");
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate) && !/^https?:\/\//i.test(candidate)) {
    return "";
  }
  if (!/^https?:\/\//i.test(candidate)) {
    const isLocalHost =
      /^localhost\b/i.test(candidate) ||
      /^127\.0\.0\.1\b/.test(candidate) ||
      /^10\.\d+\.\d+\.\d+/.test(candidate) ||
      /^192\.168\.\d+\.\d+/.test(candidate);
    candidate = `${isLocalHost ? "http" : "https"}://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "";
    }
    return `${parsed.protocol}//${parsed.host}${parsed.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
}

export const CONFIG_STORAGE_KEY = "zoya_app_config";
export const API_KEY_BACKUP_STORAGE_KEY = "suhani_gemini_api_key";
export const SERVER_URL_BACKUP_STORAGE_KEY = "suhani_server_url";

export function getSavedApiKey(): string {
  if (typeof localStorage === "undefined") return "";
  try {
    const backup = sanitizeApiKey(localStorage.getItem(API_KEY_BACKUP_STORAGE_KEY) || "");
    if (backup) return backup;
  } catch {}
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    return sanitizeApiKey(parsed?.apiKey);
  } catch {
    return "";
  }
}

export function getSavedServerUrl(): string {
  if (typeof localStorage === "undefined") return "";
  try {
    const backup = normalizeServerUrl(localStorage.getItem(SERVER_URL_BACKUP_STORAGE_KEY) || "");
    if (backup) return backup;
  } catch {}
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    return normalizeServerUrl(parsed?.serverUrl);
  } catch {
    return "";
  }
}

export function getApiEndpoint(path: string, explicitServerUrl?: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const base = normalizeServerUrl(explicitServerUrl);
  if (base) {
    return `${base}${normalizedPath}`;
  }
  return normalizedPath;
}

export function getLiveWsEndpoint(explicitServerUrl?: string): string {
  const base = normalizeServerUrl(explicitServerUrl);
  if (base) {
    const wsBase = base.replace(/^https:/i, "wss:").replace(/^http:/i, "ws:");
    return `${wsBase}/api/live-ws`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/api/live-ws`;
}
