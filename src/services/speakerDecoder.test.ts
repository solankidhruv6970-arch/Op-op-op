import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_VOICE_DECODER_SETTINGS,
  analyzeAudioFrame,
  createSpeakerGuardState,
  enrollSpeakerFromFrames,
  evaluateSpeakerFrame,
} from "./speakerDecoder.ts";

const SR = 16000;

function makeHumanVoiceFrame(length: number, f0: number, formants: number[], amp = 0.08): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / SR;
    // Fundamental + harmonic partials biased toward human vocal formants
    let v = Math.sin(2 * Math.PI * f0 * t) * 0.5;
    for (let h = 2; h <= 8; h++) {
      const freq = f0 * h;
      let weight = 0.18;
      for (const fm of formants) {
        if (Math.abs(freq - fm) < 280) weight += 0.35;
      }
      v += Math.sin(2 * Math.PI * freq * t) * weight;
    }
    buf[i] = v * (amp / 2.2);
  }
  return buf;
}

function makePenDropImpulse(length: number): Float32Array {
  const buf = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    // High-frequency metallic click decaying rapidly (classic pen drop)
    const decay = Math.exp(-i / 180);
    buf[i] = (Math.sin(2 * Math.PI * 4600 * (i / SR)) + Math.sin(2 * Math.PI * 6100 * (i / SR))) * 0.18 * decay;
  }
  return buf;
}

function makeVehicleRumble(length: number): Float32Array {
  const buf = new Float32Array(length);
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };
  for (let i = 0; i < length; i++) {
    const t = i / SR;
    // Low engine rumble (<120Hz) + broadband tire hiss
    buf[i] = Math.sin(2 * Math.PI * 68 * t) * 0.09 + Math.sin(2 * Math.PI * 95 * t) * 0.06 + rand() * 0.05;
  }
  return buf;
}

describe("speakerDecoder", () => {
  it("rejects pen drop metallic impulses and passing vehicle rumble even when loud", () => {
    const pen = analyzeAudioFrame(makePenDropImpulse(1024), SR, 0.02);
    const vehicle = analyzeAudioFrame(makeVehicleRumble(1024), SR, 0.02);
    assert.equal(pen.isSpeechLike, false, "Pen drop should be rejected as non-speech");
    assert.equal(vehicle.isSpeechLike, false, "Vehicle rumble should be rejected as non-speech");
  });

  it("never interrupts Suhani on a single noise spike or brief sound, only on sustained human speech", () => {
    const state = createSpeakerGuardState();
    const penFrame = makePenDropImpulse(1024); // ~64ms
    const vehicleFrame = makeVehicleRumble(1024); // ~64ms
    const speechFrame = makeHumanVoiceFrame(1024, 145, [480, 1150, 2200], 0.12); // ~64ms

    // Pen drop while Suhani speaks -> MUST NOT interrupt
    for (let i = 0; i < 6; i++) {
      const d = evaluateSpeakerFrame(state, penFrame, SR, {
        isAssistantSpeaking: true,
        baseRmsThreshold: 0.02,
        settings: DEFAULT_VOICE_DECODER_SETTINGS,
        purificationEnabled: true,
      });
      assert.equal(d.shouldInterruptPlayback, false);
      assert.equal(d.shouldTransmit, false);
    }

    // Passing vehicle rumble while Suhani speaks -> MUST NOT interrupt
    for (let i = 0; i < 10; i++) {
      const d = evaluateSpeakerFrame(state, vehicleFrame, SR, {
        isAssistantSpeaking: true,
        baseRmsThreshold: 0.02,
        settings: DEFAULT_VOICE_DECODER_SETTINGS,
        purificationEnabled: true,
      });
      assert.equal(d.shouldInterruptPlayback, false);
    }

    // Single brief speech frame (64ms) -> buffer only, do NOT interrupt yet
    const firstSpeech = evaluateSpeakerFrame(state, speechFrame, SR, {
      isAssistantSpeaking: true,
      baseRmsThreshold: 0.02,
      settings: DEFAULT_VOICE_DECODER_SETTINGS,
      purificationEnabled: true,
    });
    assert.equal(firstSpeech.shouldInterruptPlayback, false);

    // Sustained speech (>280ms = 5 x 64ms frames) -> ALLOW barge-in!
    let interrupted = false;
    for (let i = 0; i < 5; i++) {
      const d = evaluateSpeakerFrame(state, speechFrame, SR, {
        isAssistantSpeaking: true,
        baseRmsThreshold: 0.02,
        settings: DEFAULT_VOICE_DECODER_SETTINGS,
        purificationEnabled: true,
      });
      if (d.shouldInterruptPlayback) interrupted = true;
    }
    assert.equal(interrupted, true, "Sustained harmonic speech should allow barge-in");
  });

  it("enrolls owner voiceprint, recognizes owner, and ignores a different speaker when onlyOwnerMode is ON", () => {
    const ownerFrames = Array.from({ length: 8 }, () =>
      makeHumanVoiceFrame(1024, 130, [420, 980, 1950], 0.11)
    );
    const otherFrames = Array.from({ length: 8 }, () =>
      makeHumanVoiceFrame(1024, 275, [760, 1750, 2950], 0.11)
    );

    const enrolled = enrollSpeakerFromFrames(ownerFrames, SR, "Dhruv", "owner");
    assert.ok(enrolled.profile, "Owner voiceprint should enroll cleanly");

    const settings = {
      ...DEFAULT_VOICE_DECODER_SETTINGS,
      onlyOwnerMode: true,
      profiles: [enrolled.profile!],
    };

    // Test owner speaking -> ALLOWED
    const ownerState = createSpeakerGuardState();
    let ownerAllowed = false;
    for (let i = 0; i < 4; i++) {
      const d = evaluateSpeakerFrame(ownerState, ownerFrames[0], SR, {
        isAssistantSpeaking: false,
        baseRmsThreshold: 0.02,
        settings,
        purificationEnabled: true,
      });
      if (d.decision === "allow_owner" && d.shouldTransmit) ownerAllowed = true;
    }
    assert.equal(ownerAllowed, true, "Owner should be recognized and allowed");

    // Test other speaker -> IGNORED
    const otherState = createSpeakerGuardState();
    let otherIgnored = false;
    for (let i = 0; i < 4; i++) {
      const d = evaluateSpeakerFrame(otherState, otherFrames[0], SR, {
        isAssistantSpeaking: false,
        baseRmsThreshold: 0.02,
        settings,
        purificationEnabled: true,
      });
      if (d.decision === "ignore_other_speaker" && !d.shouldTransmit) otherIgnored = true;
    }
    assert.equal(otherIgnored, true, "Different speaker should be ignored in onlyOwnerMode");
  });

  it("enforces 6 enrollment sentences, sensitivity thresholds (low < medium < high), and temporary pause", async () => {
    const mod = await import("./speakerDecoder.ts");
    assert.equal(mod.VOICE_LOCK_SENTENCES.length, 6);
    assert.ok(mod.sensitivityToThreshold("low") < mod.sensitivityToThreshold("medium"));
    assert.ok(mod.sensitivityToThreshold("medium") < mod.sensitivityToThreshold("high"));

    const ownerFrames = Array.from({ length: 8 }, () =>
      makeHumanVoiceFrame(1024, 130, [420, 980, 1950], 0.11)
    );
    const otherFrames = Array.from({ length: 8 }, () =>
      makeHumanVoiceFrame(1024, 275, [760, 1750, 2950], 0.11)
    );
    const enrolled = enrollSpeakerFromFrames(ownerFrames, SR, "Dhruv", "owner");
    assert.equal(enrolled.profile?.method, "mfcc-v1");

    // When temporarily paused ("फ़िल्टर अस्थायी बंद करो"), audio is allowed without deleting profile
    const pausedSettings = {
      ...DEFAULT_VOICE_DECODER_SETTINGS,
      onlyOwnerMode: true,
      singleVoiceLockPaused: true,
      profiles: [enrolled.profile!],
    };
    const state = createSpeakerGuardState();
    let allowedWhilePaused = false;
    for (let i = 0; i < 4; i++) {
      const d = evaluateSpeakerFrame(state, otherFrames[0], SR, {
        isAssistantSpeaking: false,
        baseRmsThreshold: 0.02,
        settings: pausedSettings,
        purificationEnabled: true,
      });
      if (d.shouldTransmit) allowedWhilePaused = true;
    }
    assert.equal(allowedWhilePaused, true, "Temporary pause should let speech pass while keeping locked voice");
  });
});
