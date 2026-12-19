import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_VOICE_PURIFICATION_CONFIG,
  SMART_LISTENING_SYSTEM_DIRECTIVE,
  VOICE_PURIFICATION_SYSTEM_DIRECTIVE,
  computeNoiseGateThreshold,
  createAdaptiveNoiseGateState,
  detectSpeechCorrectionMistake,
  evaluateAdaptiveNoiseGateFrame,
  sanitizeVoicePurificationLevel,
} from "./voicePurificationService.ts";

function makeSineFrame(length: number, amplitude: number): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    buf[i] = Math.sin((i / length) * Math.PI * 8) * amplitude;
  }
  return buf;
}

describe("voicePurificationService", () => {
  it("defaults to enabled=true, level='medium', smartListening=true, and reserved voicePrintSlot", () => {
    assert.equal(DEFAULT_VOICE_PURIFICATION_CONFIG.enabled, true);
    assert.equal(DEFAULT_VOICE_PURIFICATION_CONFIG.level, "medium");
    assert.equal(DEFAULT_VOICE_PURIFICATION_CONFIG.smartListening, true);
    assert.equal(DEFAULT_VOICE_PURIFICATION_CONFIG.voicePrintSlot.status, "reserved");
    assert.equal(DEFAULT_VOICE_PURIFICATION_CONFIG.voicePrintSlot.enrolled, false);
    assert.equal(DEFAULT_VOICE_PURIFICATION_CONFIG.voicePrintSlot.profileId, null);
    assert.equal(sanitizeVoicePurificationLevel("invalid"), "medium");
    assert.match(VOICE_PURIFICATION_SYSTEM_DIRECTIVE, /क्या आपने यह कहा\?/);
    assert.match(
      SMART_LISTENING_SYSTEM_DIRECTIVE,
      /यूज़र बोलकर बात करता है। छोटी उच्चारण की ग़लतियों, दोहराव, रुकावट और Hinglish को समझदारी से सुधारकर असली मतलब निकालो।/
    );
  });

  it("detects spoken self-corrections for Learning mistakes", () => {
    const hi = detectSpeechCorrectionMistake("सुबह छह बजे नहीं, मेरा मतलब था सात बजे का अलार्म लगाओ");
    assert.ok(hi && hi.includes("सात बजे का अलार्म लगाओ"), "Should detect Hindi self-correction");

    const en = detectSpeechCorrectionMistake("call Rohan no I meant call Rahul");
    assert.ok(en && en.includes("call Rahul"), "Should detect English/Hinglish self-correction");

    const none = detectSpeechCorrectionMistake("आज मौसम बहुत अच्छा है");
    assert.equal(none, null, "Regular sentence should not create a mistake entry");
  });

  it("orders noise gate strictness strictly as low < medium < high", () => {
    const low = computeNoiseGateThreshold(0.01, "low");
    const med = computeNoiseGateThreshold(0.01, "medium");
    const high = computeNoiseGateThreshold(0.01, "high");
    assert.ok(low < med, `Expected low (${low}) < med (${med})`);
    assert.ok(med < high, `Expected med (${med}) < high (${high})`);
  });

  it("calibrates for 1 second, drops sub-threshold noise, opens immediately on speech, and holds 300ms hangover", () => {
    const state = createAdaptiveNoiseGateState(16000);
    const frameSize = 1600; // 100 ms per frame at 16kHz
    const quietAmbient = makeSineFrame(frameSize, 0.005); // RMS ~0.0035

    // 10 frames = 1000 ms (1 second) calibration of ambient noise
    for (let i = 0; i < 10; i++) {
      const res = evaluateAdaptiveNoiseGateFrame(state, quietAmbient, {
        enabled: true,
        level: "medium",
      });
      assert.equal(res.shouldTransmit, false);
    }
    assert.equal(state.isCalibrating, false);

    // Speech arrives above threshold -> gate opens immediately
    const speechFrame = makeSineFrame(frameSize, 0.08); // RMS ~0.056
    const speechDecision = evaluateAdaptiveNoiseGateFrame(state, speechFrame, {
      enabled: true,
      level: "medium",
    });
    assert.equal(speechDecision.gateOpen, true);
    assert.equal(speechDecision.shouldTransmit, true);

    // Speech stops -> 300 ms hangover (3 frames of 100 ms each) stays open so trailing words aren't clipped
    for (let i = 0; i < 3; i++) {
      const hold = evaluateAdaptiveNoiseGateFrame(state, quietAmbient, {
        enabled: true,
        level: "medium",
      });
      assert.equal(hold.gateOpen, true);
      assert.equal(hold.shouldTransmit, true);
    }

    // After 300 ms hangover expires, sub-threshold ambient noise is gated again
    const closedAfterHold = evaluateAdaptiveNoiseGateFrame(state, quietAmbient, {
      enabled: true,
      level: "medium",
    });
    assert.equal(closedAfterHold.gateOpen, false);
    assert.equal(closedAfterHold.shouldTransmit, false);
  });

  it("bypasses gating when Voice Purification is disabled (enabled=false)", () => {
    const state = createAdaptiveNoiseGateState(16000);
    const silence = new Float32Array(1024);
    const res = evaluateAdaptiveNoiseGateFrame(state, silence, {
      enabled: false,
      level: "high",
    });
    assert.equal(res.gateOpen, true);
    assert.equal(res.shouldTransmit, true);
  });
});
