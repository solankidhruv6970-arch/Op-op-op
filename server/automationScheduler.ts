import { AutomationItem, AutomationStore, isDangerousAutomationInstruction } from "./automationStore.ts";

export interface AutomationSchedulerOptions {
  store: AutomationStore;
  dispatchToClient: (event: Record<string, any>) => boolean;
  intervalMs?: number;
  nowFn?: () => number;
}

export function dispatchAutomationItem(
  item: AutomationItem,
  store: AutomationStore,
  dispatchToClient: (event: Record<string, any>) => boolean,
  nowTs: number = Date.now()
): { dispatched: boolean; blockedDangerous?: boolean } {
  store.markDispatched(item.id, nowTs);
  const runId = `run_${item.id}_${nowTs}`;

  if (item.type === "action") {
    if (isDangerousAutomationInstruction(item.actionText)) {
      const blockedMsg = "यह काम सिर्फ़ आपकी मौजूदगी में आवाज़ से हो सकता है";
      store.recordRunResult(item.id, "रोका गया", blockedMsg, nowTs);
      dispatchToClient({
        type: "automation_notice",
        id: item.id,
        runId,
        status: "रोका गया",
        title: item.title,
        message: blockedMsg,
      });
      return { dispatched: false, blockedDangerous: true };
    }

    const sent = dispatchToClient({
      type: "automation_action",
      id: item.id,
      runId,
      title: item.title,
      actionText: item.actionText,
      time: item.time,
    });
    if (!sent) {
      store.recordRunResult(
        item.id,
        "असफल",
        "ऐप सर्वर से कनेक्ट नहीं था, इसलिए तय समय पर काम नहीं चल सका।",
        nowTs
      );
    }
    return { dispatched: sent };
  }

  const sent = dispatchToClient({
    type: item.type === "reminder" ? "automation_reminder" : "automation_message",
    id: item.id,
    runId,
    title: item.title,
    message: item.message,
    time: item.time,
  });
  store.recordRunResult(
    item.id,
    sent ? "सफल" : "असफल",
    sent ? `सुहानी ने तय समय (${item.time}) पर संदेश सुनाया।` : "ऐप कनेक्ट नहीं था।",
    nowTs
  );
  return { dispatched: sent };
}

export function startAutomationScheduler(opts: AutomationSchedulerOptions) {
  const intervalMs = opts.intervalMs ?? 15_000;
  const nowFn = opts.nowFn ?? (() => Date.now());

  const tick = () => {
    try {
      const now = nowFn();
      const dueItems = opts.store.getDueAutomations(now);
      for (const item of dueItems) {
        dispatchAutomationItem(item, opts.store, opts.dispatchToClient, now);
      }
    } catch (err) {
      console.warn("Automation scheduler tick error:", err);
    }
  };

  const timer = setInterval(tick, intervalMs);
  if (typeof (timer as any).unref === "function") {
    (timer as any).unref();
  }
  return {
    tick,
    stop: () => clearInterval(timer),
  };
}
