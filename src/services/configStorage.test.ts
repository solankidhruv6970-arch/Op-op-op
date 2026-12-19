import test from "node:test";
import assert from "node:assert/strict";
import type { AppConfig } from "../types.ts";
import {
  loadAppConfigSync,
  normalizeAppConfig,
  persistAppConfig,
} from "./configStorage.ts";
import {
  API_KEY_BACKUP_STORAGE_KEY,
  CONFIG_STORAGE_KEY,
  SERVER_URL_BACKUP_STORAGE_KEY,
  getSavedApiKey,
  getSavedServerUrl,
} from "../utils/serverUrl.ts";

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const mock = {
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
    removeItem(key: string) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: mock,
    configurable: true,
    writable: true,
  });
  return mock;
}

const FALLBACK: AppConfig = {
  userName: "Ashwani",
  assistantName: "Suhani",
  voiceName: "Kore",
  systemPrompt: "You are Suhani.",
};

test("persistAppConfig mirrors API key and serverUrl into dedicated backup keys", async () => {
  const storage = installMockLocalStorage();
  const result = await persistAppConfig({
    ...FALLBACK,
    apiKey: '  GEMINI_API_KEY="AIzaSyTestKey12345" \n',
    serverUrl: "https://example.run.app/",
  });

  assert.equal(result.localSaved, true);
  assert.equal(result.apiKeyVerified, true);
  assert.equal(result.effectiveConfig.apiKey, "AIzaSyTestKey12345");
  assert.equal(result.effectiveConfig.serverUrl, "https://example.run.app");
  assert.equal(storage.getItem(API_KEY_BACKUP_STORAGE_KEY), "AIzaSyTestKey12345");
  assert.equal(storage.getItem(SERVER_URL_BACKUP_STORAGE_KEY), "https://example.run.app");
  assert.equal(getSavedApiKey(), "AIzaSyTestKey12345");
  assert.equal(getSavedServerUrl(), "https://example.run.app");
});

test("persistAppConfig never wipes saved API key or serverUrl on partial settings save", async () => {
  const storage = installMockLocalStorage();
  await persistAppConfig({
    ...FALLBACK,
    apiKey: "AIzaSyKeepMe999",
    serverUrl: "https://keep.example.com",
  });

  // Simulate a voice/wake-word/morning-briefing update with undefined apiKey & serverUrl
  const res = await persistAppConfig({
    ...FALLBACK,
    voiceName: "Aoede",
    apiKey: undefined,
    serverUrl: undefined,
  });

  assert.equal(res.effectiveConfig.apiKey, "AIzaSyKeepMe999");
  assert.equal(res.effectiveConfig.serverUrl, "https://keep.example.com");
  assert.equal(storage.getItem(API_KEY_BACKUP_STORAGE_KEY), "AIzaSyKeepMe999");
  assert.equal(storage.getItem(SERVER_URL_BACKUP_STORAGE_KEY), "https://keep.example.com");

  const storedMain = JSON.parse(storage.getItem(CONFIG_STORAGE_KEY) || "{}");
  assert.equal(storedMain.apiKey, "AIzaSyKeepMe999");
  assert.equal(storedMain.voiceName, "Aoede");
});

test("persistAppConfig clears API key and serverUrl only when explicitly allowed", async () => {
  const storage = installMockLocalStorage();
  await persistAppConfig({
    ...FALLBACK,
    apiKey: "AIzaSyDeleteMe",
    serverUrl: "https://delete.example.com",
  });

  const res = await persistAppConfig(
    { ...FALLBACK, apiKey: undefined, serverUrl: undefined },
    { allowClearApiKey: true, allowClearServerUrl: true }
  );

  assert.equal(res.effectiveConfig.apiKey, undefined);
  assert.equal(res.effectiveConfig.serverUrl, undefined);
  assert.equal(storage.getItem(API_KEY_BACKUP_STORAGE_KEY), null);
  assert.equal(storage.getItem(SERVER_URL_BACKUP_STORAGE_KEY), null);
  assert.equal(getSavedApiKey(), "");
  assert.equal(getSavedServerUrl(), "");
});

test("loadAppConfigSync recovers API key even if zoya_app_config is removed or corrupted", () => {
  const storage = installMockLocalStorage();
  storage.setItem(API_KEY_BACKUP_STORAGE_KEY, "AIzaSyRecovered777");
  storage.setItem(SERVER_URL_BACKUP_STORAGE_KEY, "https://recovered.example.com");

  // Missing main config (e.g. after ErrorBoundary reset)
  const recoveredMissing = loadAppConfigSync(FALLBACK);
  assert.equal(recoveredMissing.apiKey, "AIzaSyRecovered777");
  assert.equal(recoveredMissing.serverUrl, "https://recovered.example.com");

  // Corrupted main config JSON
  storage.setItem(CONFIG_STORAGE_KEY, "{broken-json");
  const recoveredCorrupt = loadAppConfigSync(FALLBACK);
  assert.equal(recoveredCorrupt.apiKey, "AIzaSyRecovered777");
  assert.equal(recoveredCorrupt.serverUrl, "https://recovered.example.com");
});

test("normalizeAppConfig sanitizes key and preserves assistant defaults", () => {
  const normalized = normalizeAppConfig(
    {
      apiKey: "  'AIzaSyCleanMe'  ",
      assistantName: "Z.O.Y.A",
      voiceName: "invalid-voice",
    },
    FALLBACK
  );
  assert.equal(normalized.apiKey, "AIzaSyCleanMe");
  assert.equal(normalized.assistantName, "Suhani");
  assert.equal(normalized.voiceName, "Kore");
  assert.equal(normalized.userName, "Ashwani");
});
