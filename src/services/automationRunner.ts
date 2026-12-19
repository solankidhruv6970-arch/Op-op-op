import { AutomationResultStatus } from "./automationClient";
import {
  ActionSessionLogEntry,
  AUTOMATION_DANGEROUS_BLOCK_MESSAGE,
  detectBlockedAutomationAction,
  DevicePermissionsState,
} from "./phoneControlService";

export const AUTOMATION_ACTION_TIMEOUT_MS = 60_000;
export const PHONE_CONTROL_OFF_SPEECH = "बॉस, फ़ोन कंट्रोल बंद है, इसलिए काम नहीं हो पाया";

export interface AutomationActionEventPayload {
  id: string;
  runId?: string;
  title?: string;
  actionText: string;
  time?: string;
}

export interface AutomationExecutionDeps {
  getPermissions: () => DevicePermissionsState;
  isAutomationPhoneControlEnabled: () => boolean;
  getServiceStatus: () => Promise<{ platform: "android" | "web"; accessibilityEnabled: boolean }>;
  isAndroidNative: () => boolean;
  executeViaVoiceCommandPath: (actionText: string) => Promise<{ ok: boolean; reply: string }>;
  speak: (text: string) => Promise<void>;
  notify: (title: string, body: string, status: AutomationResultStatus) => void;
  appendActionLog: (entry: Omit<ActionSessionLogEntry, "id" | "timestamp">) => void;
  reportResult: (id: string, status: AutomationResultStatus, details: string) => Promise<void> | void;
  timeoutMs?: number;
}

export interface AutomationExecutionOutcome {
  status: AutomationResultStatus;
  details: string;
}

let activeAutomationLock = false;

export function isAutomationActionRunning(): boolean {
  return activeAutomationLock;
}

export function resetAutomationActionLockForTests() {
  activeAutomationLock = false;
}

export async function executeAutomationAction(
  event: AutomationActionEventPayload,
  deps: AutomationExecutionDeps
): Promise<AutomationExecutionOutcome> {
  const actionText = String(event.actionText || "").trim();
  const timeoutMs = deps.timeoutMs ?? AUTOMATION_ACTION_TIMEOUT_MS;

  const finalize = async (
    status: AutomationResultStatus,
    details: string,
    logStatus: ActionSessionLogEntry["status"],
    dangerous: boolean = false
  ): Promise<AutomationExecutionOutcome> => {
    deps.appendActionLog({
      action: `Automation (${status})`,
      details: `${actionText || event.title || event.id} — ${details}`,
      status: logStatus,
      dangerous,
    });
    deps.notify(
      status === "सफल"
        ? "सुहानी: काम पूरा हुआ"
        : status === "रोका गया"
        ? "सुहानी: काम रोका गया"
        : "सुहानी: काम असफल रहा",
      details,
      status
    );
    try {
      await deps.reportResult(event.id, status, details);
    } catch {}
    return { status, details };
  };

  if (!actionText) {
    return finalize("असफल", "काम का विवरण (actionText) खाली था।", "failed");
  }

  // 1. Strict Safety Check: NEVER run payments, delete, password, or OTP actions via automation
  const dangerCheck = detectBlockedAutomationAction(actionText);
  if (dangerCheck.blocked) {
    await deps.speak(AUTOMATION_DANGEROUS_BLOCK_MESSAGE);
    return finalize("रोका गया", AUTOMATION_DANGEROUS_BLOCK_MESSAGE, "blocked_by_permission", true);
  }

  // 2. Single-action concurrency guard (one automation runs at a time)
  if (activeAutomationLock) {
    const busyMsg = "पहले से एक ऑटोमेशन काम चल रहा है, इसलिए नया काम अभी रोका गया।";
    return finalize("रोका गया", busyMsg, "cancelled");
  }

  // 3. Dedicated toggle check: "ऑटोमेशन से फ़ोन कंट्रोल की अनुमति" (OFF by default)
  if (!deps.isAutomationPhoneControlEnabled()) {
    const toggleOffMsg =
      "ऑटोमेशन से फ़ोन कंट्रोल की अनुमति बंद है। Settings > Permissions में जाकर इसे चालू करें।";
    await deps.speak(PHONE_CONTROL_OFF_SPEECH);
    return finalize("रोका गया", toggleOffMsg, "blocked_by_permission");
  }

  // 4. Accessibility Service & Permissions Toggles (Screen, Touch, etc.) check
  const permissions = deps.getPermissions();
  let accessibilityOk = true;
  if (deps.isAndroidNative()) {
    try {
      const nativeStatus = await deps.getServiceStatus();
      accessibilityOk = Boolean(nativeStatus?.accessibilityEnabled);
    } catch {
      accessibilityOk = false;
    }
  }

  if (!accessibilityOk || !permissions.touch || !permissions.screen) {
    await deps.speak(PHONE_CONTROL_OFF_SPEECH);
    return finalize("रोका गया", PHONE_CONTROL_OFF_SPEECH, "blocked_by_permission");
  }

  activeAutomationLock = true;
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;

  try {
    // 5. Announce aloud BEFORE starting work
    await deps.speak(`बॉस, मैं तय समय का यह काम शुरू कर रही हूँ: ${actionText}`);

    // 6. Execute through the exact same voice-command -> phone-control pipeline with a 60s hard timeout
    const timeoutPromise = new Promise<{ ok: boolean; reply: string; timedOut?: boolean }>((resolve) => {
      timeoutHandle = setTimeout(() => {
        resolve({
          ok: false,
          timedOut: true,
          reply: "काम 60 सेकंड में पूरा नहीं हो सका, इसलिए समय सीमा के कारण अपने-आप रोक दिया गया।",
        });
      }, timeoutMs);
    });

    const execResult: { ok: boolean; reply: string; timedOut?: boolean } = await Promise.race([
      deps.executeViaVoiceCommandPath(actionText),
      timeoutPromise,
    ]);

    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }

    // Re-check if the executed path blocked it due to danger or permissions
    if (execResult.reply.includes(AUTOMATION_DANGEROUS_BLOCK_MESSAGE)) {
      await deps.speak(AUTOMATION_DANGEROUS_BLOCK_MESSAGE);
      return finalize("रोका गया", AUTOMATION_DANGEROUS_BLOCK_MESSAGE, "blocked_by_permission", true);
    }

    if (execResult.timedOut) {
      await deps.speak(`बॉस, यह काम अटक गया था इसलिए 60 सेकंड बाद रोक दिया गया।`);
      return finalize("असफल", execResult.reply, "failed");
    }

    if (execResult.ok) {
      const successMsg = execResult.reply || `काम पूरा हो गया: ${actionText}`;
      await deps.speak(`बॉस, काम पूरा हो गया है। ${successMsg}`);
      return finalize("सफल", successMsg, "executed");
    } else {
      const failMsg = execResult.reply || "काम पूरा नहीं हो पाया।";
      await deps.speak(`बॉस, यह काम पूरा नहीं हो पाया। ${failMsg}`);
      return finalize("असफल", failMsg, "failed");
    }
  } catch (err: any) {
    const errMsg = err?.message || "काम चलाते समय तकनीकी त्रुटि आ गई।";
    await deps.speak(`बॉस, यह काम पूरा नहीं हो पाया।`);
    return finalize("असफल", errMsg, "failed");
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    activeAutomationLock = false;
  }
}
