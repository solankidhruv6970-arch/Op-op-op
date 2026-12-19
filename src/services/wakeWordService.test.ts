import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WAKE_WORD_CONFIG,
  WAKE_WORD_BATTERY_WARNING,
  matchesWakeWordPhrase,
} from "./wakeWordService.ts";

describe("wakeWordService", () => {
  it("defaults to OFF with a clear Hindi battery warning", () => {
    assert.equal(DEFAULT_WAKE_WORD_CONFIG.enabled, false);
    assert.match(WAKE_WORD_BATTERY_WARNING, /बैटरी/);
  });

  it("matches Hindi, Hinglish, and Gujarati wake word variations", () => {
    assert.equal(matchesWakeWordPhrase("सुहानी"), true);
    assert.equal(matchesWakeWordPhrase("अरे सुहानी सुनो"), true);
    assert.equal(matchesWakeWordPhrase("Hey Suhani"), true);
    assert.equal(matchesWakeWordPhrase("ok suhaani"), true);
    assert.equal(matchesWakeWordPhrase("સુહાની"), true);
    assert.equal(matchesWakeWordPhrase("नमस्ते दोस्त"), false);
    assert.equal(matchesWakeWordPhrase(""), false);
  });
});
