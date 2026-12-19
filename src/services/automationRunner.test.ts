import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import {
  executeAutomationAction,
  PHONE_CONTROL_OFF_SPEECH,
  resetAutomationActionLockForTests,
} from "./automationRunner.ts";
import {
  AUTOMATION_DANGEROUS_BLOCK_MESSAGE,
  DEFAULT_DEVICE_PERMISSIONS,
} from "./phoneControlService.ts";

beforeEach(() => {
  resetAutomationActionLockForTests();
});

function createBaseDeps(overrides: Partial<Parameters<typeof executeAutomationAction>[1]> = {}) {
  const spoken: string[] = [];
  const notifications: Array<{ title: string; body: string; status: string }> = [];
  const logs: Array<{ action: string; details: string; status: string }> = [];
  const reported: Array<{ id: string; status: string; details: string }> = [];

  const deps: Parameters<typeof executeAutomationAction>[1] = {
    getPermissions: () => ({ ...DEFAULT_DEVICE_PERMISSIONS, screen: true, touch: true }),
    isAutomationPhoneControlEnabled: () => true,
    getServiceStatus: async () => ({ platform: "web", accessibilityEnabled: true }),
    isAndroidNative: () => false,
    executeViaVoiceCommandPath: async (actionText) => ({
      ok: true,
      reply: `Completed: ${actionText}`,
    }),
    speak: async (text) => {
      spoken.push(text);
    },
    notify: (title, body, status) => {
      notifications.push({ title, body, status });
    },
    appendActionLog: (entry) => {
      logs.push({ action: entry.action, details: entry.details, status: entry.status });
    },
    reportResult: async (id, status, details) => {
      reported.push({ id, status, details });
    },
    ...overrides,
  };

  return { deps, spoken, notifications, logs, reported };
}

describe("automationRunner security & execution pipeline", () => {
  it("never executes payment, delete, password, or OTP actions and returns रोका गया", async () => {
    const { deps, notifications, reported } = createBaseDeps();
    const res = await executeAutomationAction(
      { id: "a1", actionText: "Google Pay से 500 रुपये भेजो" },
      deps
    );
    assert.equal(res.status, "रोका गया");
    assert.equal(res.details, AUTOMATION_DANGEROUS_BLOCK_MESSAGE);
    assert.equal(reported[0]?.status, "रोका गया");
    assert.equal(notifications[0]?.status, "रोका गया");
  });

  it("blocks action when 'ऑटोमेशन से फ़ोन कंट्रोल की अनुमति' toggle is OFF", async () => {
    const { deps, spoken, reported } = createBaseDeps({
      isAutomationPhoneControlEnabled: () => false,
    });
    const res = await executeAutomationAction(
      { id: "a2", actionText: "रोहन को WhatsApp पर लिखो: सुप्रभात" },
      deps
    );
    assert.equal(res.status, "रोका गया");
    assert.ok(spoken.includes(PHONE_CONTROL_OFF_SPEECH));
    assert.equal(reported[0]?.status, "रोका गया");
  });

  it("blocks when Touch/Screen or native Accessibility is OFF, speaks exact Hindi alert and notifies", async () => {
    const { deps, spoken, notifications, logs, reported } = createBaseDeps({
      getPermissions: () => ({ ...DEFAULT_DEVICE_PERMISSIONS, screen: true, touch: false }),
      isAndroidNative: () => true,
      getServiceStatus: async () => ({ platform: "android", accessibilityEnabled: false }),
    });
    const res = await executeAutomationAction(
      { id: "a3", actionText: "WhatsApp खोलो" },
      deps
    );
    assert.equal(res.status, "रोका गया");
    assert.equal(spoken[0], PHONE_CONTROL_OFF_SPEECH);
    assert.equal(notifications.length, 1);
    assert.equal(logs[0]?.status, "blocked_by_permission");
    assert.equal(reported[0]?.status, "रोका गया");
  });

  it("speaks before and after executing safe action and reports सफल", async () => {
    const executedCommands: string[] = [];
    const { deps, spoken, reported, logs } = createBaseDeps({
      executeViaVoiceCommandPath: async (cmd) => {
        executedCommands.push(cmd);
        return { ok: true, reply: "रोहन को WhatsApp पर संदेश भेज दिया गया।" };
      },
    });
    const res = await executeAutomationAction(
      { id: "a4", actionText: "रोहन को WhatsApp पर लिखो: सुप्रभात" },
      deps
    );
    assert.equal(res.status, "सफल");
    assert.deepEqual(executedCommands, ["रोहन को WhatsApp पर लिखो: सुप्रभात"]);
    assert.equal(spoken.length, 2);
    assert.ok(spoken[0].includes("शुरू कर रही हूँ"));
    assert.ok(spoken[1].includes("पूरा हो गया"));
    assert.equal(reported[0]?.status, "सफल");
    assert.equal(logs[0]?.status, "executed");
  });

  it("enforces single-action lock and aborts if stuck beyond timeout", async () => {
    let releaseFirst: (() => void) | null = null;
    const { deps } = createBaseDeps({
      executeViaVoiceCommandPath: () =>
        new Promise((resolve) => {
          releaseFirst = () => resolve({ ok: true, reply: "done" });
        }),
      timeoutMs: 80,
    });

    const firstPromise = executeAutomationAction(
      { id: "a5", actionText: "WhatsApp खोलो" },
      deps
    );

    // Give microtask a turn so lock is acquired before calling second action
    await new Promise((r) => setTimeout(r, 10));
    const concurrentRes = await executeAutomationAction(
      { id: "a6", actionText: "Spotify खोलो" },
      deps
    );
    assert.equal(concurrentRes.status, "रोका गया");
    assert.ok(concurrentRes.details.includes("पहले से एक ऑटोमेशन"));

    const firstRes = await firstPromise;
    assert.equal(firstRes.status, "असफल");
    assert.ok(firstRes.details.includes("60 सेकंड"));
    if (releaseFirst) (releaseFirst as () => void)();
  });
});
