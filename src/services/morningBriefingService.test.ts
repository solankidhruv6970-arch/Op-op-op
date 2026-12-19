import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildMorningBriefingText,
  DEFAULT_MORNING_BRIEFING_CONFIG,
  getLocalDateKey,
  normalizeTimeString,
  shouldRunMorningBriefingNow,
  wmoCodeToHindi,
} from "./morningBriefingService";

describe("morningBriefingService", () => {
  it("defaults to OFF at 07:00 and normalizes invalid times safely", () => {
    assert.equal(DEFAULT_MORNING_BRIEFING_CONFIG.enabled, false);
    assert.equal(DEFAULT_MORNING_BRIEFING_CONFIG.time, "07:00");
    assert.equal(DEFAULT_MORNING_BRIEFING_CONFIG.lastRunDate, null);
    assert.equal(normalizeTimeString("7:05"), "07:05");
    assert.equal(normalizeTimeString("bad"), "07:00");
  });

  it("maps WMO weather codes to concise Hindi labels", () => {
    assert.equal(wmoCodeToHindi(0), "साफ़ आसमान");
    assert.equal(wmoCodeToHindi(61), "बारिश");
    assert.equal(wmoCodeToHindi(95), "आंधी और गरज-चमक");
  });

  it("builds a concise <30s Hindi briefing with tasks, reminders, and weather", () => {
    const text = buildMorningBriefingText({
      userName: "Ashwani",
      tasks: ["दवाई लेना", "बैंक कॉल", "प्रोजेक्ट रिव्यू", "चौथा अतिरिक्त काम"],
      reminders: [
        { time: "09:30", message: "मीटिंग" },
        { time: "14:00", message: "लंच ब्रेक" },
      ],
      weather: {
        temperatureC: 24,
        tempMaxC: 31,
        weatherCode: 0,
        conditionHindi: "साफ़ आसमान",
      },
    });
    assert.match(text, /सुप्रभात/);
    assert.match(text, /साफ़ आसमान/);
    assert.match(text, /24 डिग्री/);
    assert.match(text, /दवाई लेना/);
    assert.match(text, /09:30 बजे मीटिंग/);
    // Extra 4th task trimmed to keep spoken briefing under 30 seconds
    assert.equal(text.includes("चौथा अतिरिक्त काम"), false);
  });

  it("gracefully speaks tasks and reminders when weather is unavailable", () => {
    const text = buildMorningBriefingText({
      tasks: ["सुबह की वॉक"],
      reminders: [{ time: "10:00", message: "डॉक्टर अपॉइंटमेंट" }],
      weather: null,
    });
    assert.match(text, /मौसम की जानकारी उपलब्ध नहीं है/);
    assert.match(text, /सुबह की वॉक/);
    assert.match(text, /डॉक्टर अपॉइंटमेंट/);
  });

  it("triggers strictly once per day at the matching time", () => {
    const now = new Date(2026, 4, 10, 7, 0, 15); // 2026-05-10 07:00
    const todayKey = getLocalDateKey(now);

    assert.equal(
      shouldRunMorningBriefingNow({ enabled: false, time: "07:00", lastRunDate: null }, now),
      false
    );
    assert.equal(
      shouldRunMorningBriefingNow({ enabled: true, time: "07:00", lastRunDate: null }, now),
      true
    );
    assert.equal(
      shouldRunMorningBriefingNow({ enabled: true, time: "07:00", lastRunDate: todayKey }, now),
      false
    );
    assert.equal(
      shouldRunMorningBriefingNow({ enabled: true, time: "07:30", lastRunDate: null }, now),
      false
    );
  });
});
