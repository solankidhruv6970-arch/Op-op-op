import test from "node:test";
import assert from "node:assert/strict";
import { normalizeServerUrl, sanitizeApiKey } from "./serverUrl.ts";

test("sanitizeApiKey strips whitespace, newlines, quotes, zero-width chars, and env prefix", () => {
  assert.equal(sanitizeApiKey("  AIzaSyABC123\n  "), "AIzaSyABC123");
  assert.equal(sanitizeApiKey('GEMINI_API_KEY="AIzaSyABC123"'), "AIzaSyABC123");
  assert.equal(sanitizeApiKey("export API_KEY='AIzaSyABC 123'"), "AIzaSyABC123");
  assert.equal(sanitizeApiKey("\u200B\uFEFFAIzaSyXYZ999\u200D"), "AIzaSyXYZ999");
  assert.equal(sanitizeApiKey(""), "");
  assert.equal(sanitizeApiKey(undefined), "");
});

test("normalizeServerUrl handles bare domains, localhost, trailing slashes, and invalid values", () => {
  assert.equal(normalizeServerUrl("my-app.run.app/"), "https://my-app.run.app");
  assert.equal(normalizeServerUrl("http://192.168.1.5:3000/"), "http://192.168.1.5:3000");
  assert.equal(normalizeServerUrl("localhost:3000"), "http://localhost:3000");
  assert.equal(normalizeServerUrl("ftp://bad.example.com"), "");
  assert.equal(normalizeServerUrl(""), "");
});
