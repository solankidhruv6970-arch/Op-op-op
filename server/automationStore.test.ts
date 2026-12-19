import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { AutomationStore, isDangerousAutomationInstruction } from "./automationStore.ts";
import { dispatchAutomationItem } from "./automationScheduler.ts";

const tempFiles: string[] = [];

function makeTempFile(): string {
  const file = path.join(
    os.tmpdir(),
    `suhani-auto-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
  );
  tempFiles.push(file);
  return file;
}

afterEach(() => {
  for (const f of tempFiles.splice(0, tempFiles.length)) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {}
  }
});

describe("AutomationStore & Scheduler", () => {
  it("stores message, reminder, and action types with actionText and rejects dangerous actions", () => {
    const store = new AutomationStore(makeTempFile());

    const msgRes = store.addAutomation({
      type: "message",
      message: "सुप्रभात बॉस",
      time: "08:00",
      schedule: "daily",
    });
    assert.equal(msgRes.added.type, "message");
    assert.equal(msgRes.added.message, "सुप्रभात बॉस");

    const actRes = store.addAutomation({
      type: "action",
      actionText: "रोहन को WhatsApp पर लिखो: सुप्रभात",
      time: "08:30",
      schedule: "daily",
    });
    assert.equal(actRes.added.type, "action");
    assert.equal(actRes.added.actionText, "रोहन को WhatsApp पर लिखो: सुप्रभात");
    assert.equal(actRes.added.message, "");

    assert.equal(isDangerousAutomationInstruction("UPI से 500 रुपये भेजो"), true);
    assert.equal(isDangerousAutomationInstruction("OTP बताओ और पासवर्ड डालो"), true);
    assert.equal(isDangerousAutomationInstruction("WhatsApp डिलीट करो"), true);
    assert.equal(isDangerousAutomationInstruction("रोहन को WhatsApp पर लिखो: सुप्रभात"), false);

    assert.throws(
      () =>
        store.addAutomation({
          type: "action",
          actionText: "रवि को Google Pay से 500 रुपये भेजो",
          time: "09:00",
        }),
      /आवाज़ से हो सकता है/
    );
  });

  it("dispatches automation_action via scheduler and persists lastRun & lastResult", () => {
    const fixedNow = new Date(2026, 4, 10, 8, 15, 0, 0).getTime();
    const store = new AutomationStore(makeTempFile(), () => fixedNow);

    const { added } = store.addAutomation({
      type: "action",
      actionText: "WhatsApp खोलो",
      time: "08:15",
      schedule: "daily",
    });

    const due = store.getDueAutomations(fixedNow);
    assert.equal(due.length, 1);
    assert.equal(due[0].id, added.id);

    const dispatchedEvents: any[] = [];
    const dispatchRes = dispatchAutomationItem(
      due[0],
      store,
      (ev) => {
        dispatchedEvents.push(ev);
        return true;
      },
      fixedNow
    );

    assert.equal(dispatchRes.dispatched, true);
    assert.equal(dispatchedEvents.length, 1);
    assert.equal(dispatchedEvents[0].type, "automation_action");
    assert.equal(dispatchedEvents[0].id, added.id);
    assert.equal(dispatchedEvents[0].actionText, "WhatsApp खोलो");

    // Once dispatched on this date, should not fire again same day
    assert.equal(store.getDueAutomations(fixedNow).length, 0);

    // Record result ("सफल" | "असफल" | "रोका गया")
    const recorded = store.recordRunResult(added.id, "सफल", "WhatsApp खुल गया।", fixedNow + 2000);
    assert.ok(recorded.updated);
    assert.equal(recorded.updated?.lastRun, fixedNow);
    assert.equal(recorded.updated?.lastResult?.status, "सफल");
    assert.equal(recorded.updated?.lastResult?.details, "WhatsApp खुल गया।");
  });
});
