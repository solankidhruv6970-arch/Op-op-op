import NativePhoneControl from "../plugins/phoneControl";
import NativeExtras from "../plugins/phoneExtras";
import ContactCall from "../plugins/contactCall";
import { PHONE_CALL_TOOL_NAME, runCallContact, resolveRecipientNumber } from "./contactCallTool";

export interface DevicePermissionsState {
  screen: boolean;
  touch: boolean;
  mic: boolean;
  frontCamera: boolean;
  backCamera: boolean;
  location: boolean;
  notifications: boolean;
}

export type PermissionKey = keyof DevicePermissionsState;

export type ActionLogStatus =
  | "executed"
  | "blocked_by_permission"
  | "awaiting_voice_confirmation"
  | "cancelled"
  | "failed";

export interface ActionSessionLogEntry {
  id: string;
  timestamp: number;
  action: string;
  details: string;
  status: ActionLogStatus;
  dangerous?: boolean;
}

export interface PendingDangerousAction {
  id: string;
  toolName: string;
  args: Record<string, any>;
  summary: string;
  spokenEcho?: string;
  reason: string;
  createdAt: number;
}

const PERMISSIONS_STORAGE_KEY = "zoya_device_permissions";
const ACTION_LOG_STORAGE_KEY = "zoya_action_session_log";
const AUTOMATION_PHONE_CONTROL_KEY = "suhani_automation_phone_control";

export const AUTOMATION_DANGEROUS_BLOCK_MESSAGE =
  "यह काम सिर्फ़ आपकी मौजूदगी में आवाज़ से हो सकता है";

export function loadAutomationPhoneControlEnabled(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(AUTOMATION_PHONE_CONTROL_KEY) === "true";
  } catch {
    return false;
  }
}

export function saveAutomationPhoneControlEnabled(enabled: boolean): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(AUTOMATION_PHONE_CONTROL_KEY, enabled ? "true" : "false");
  } catch {}
}

export const DEFAULT_DEVICE_PERMISSIONS: DevicePermissionsState = {
  screen: false,
  touch: false,
  mic: true,
  frontCamera: false,
  backCamera: false,
  location: false,
  notifications: false,
};

export function loadDevicePermissions(): DevicePermissionsState {
  if (typeof localStorage === "undefined") return { ...DEFAULT_DEVICE_PERMISSIONS };
  try {
    const raw = localStorage.getItem(PERMISSIONS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DEVICE_PERMISSIONS };
    const parsed = JSON.parse(raw);
    return {
      screen: Boolean(parsed?.screen),
      touch: Boolean(parsed?.touch),
      mic: parsed?.mic === undefined ? true : Boolean(parsed.mic),
      frontCamera: Boolean(parsed?.frontCamera),
      backCamera: Boolean(parsed?.backCamera),
      location: Boolean(parsed?.location),
      notifications: Boolean(parsed?.notifications),
    };
  } catch {
    return { ...DEFAULT_DEVICE_PERMISSIONS };
  }
}

export function saveDevicePermissions(perms: DevicePermissionsState): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(PERMISSIONS_STORAGE_KEY, JSON.stringify(perms));
  } catch {}
}

export function loadActionSessionLog(): ActionSessionLogEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(ACTION_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 150) : [];
  } catch {
    return [];
  }
}

export function saveActionSessionLog(entries: ActionSessionLogEntry[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(ACTION_LOG_STORAGE_KEY, JSON.stringify(entries.slice(0, 150)));
  } catch {}
}

const DANGEROUS_KEYWORDS_REGEX =
  /(?:पैसे|पेमेंट|यूपीआई|ट्रांसफर|रुपये|बैंक|खाते|भुगतान|भेज\s*दो|डिलीट|हटाओ|मिटाओ|फ़ॉर्मेट|रीसेट|अनइंस्टॉल|pay|payment|upi|gpay|phonepe|paytm|send\s+money|transfer|delete|remove|erase|format|factory\s*reset|uninstall)/i;

const AUTOMATION_BLOCKED_SENSITIVE_REGEX =
  /(?:पैसे|पेमेंट|यूपीआई|ट्रांसफर|ट्रांज़ैक्शन|बैंक|खाते|भुगतान|डिलीट|हटाओ|हटाना|मिटाओ|फ़ॉर्मेट|रीसेट|अनइंस्टॉल|पासवर्ड|पिन|ओटीपी|सीवीवी|pay|payment|upi|gpay|phonepe|paytm|bhim|send\s+money|bank\s+transfer|transfer\s+money|delete|remove|erase|wipe|format|factory\s*reset|uninstall|password|passcode|otp|cvv|pin\s*number)/i;

export function detectBlockedAutomationAction(
  textOrSummary: string,
  toolName?: string,
  args: Record<string, any> = {}
): { blocked: boolean; reason: string } {
  const combined = `${textOrSummary || ""} ${toolName || ""} ${JSON.stringify(args || {})}`;
  if (args?.isDangerous === true || AUTOMATION_BLOCKED_SENSITIVE_REGEX.test(combined)) {
    return {
      blocked: true,
      reason: AUTOMATION_DANGEROUS_BLOCK_MESSAGE,
    };
  }
  return { blocked: false, reason: "" };
}

export function detectDangerousPhoneAction(
  toolName: string,
  args: Record<string, any> = {}
): { dangerous: boolean; reason: string } {
  const serialized = JSON.stringify(args || {}).toLowerCase();

  if (args?.isDangerous === true) {
    return { dangerous: true, reason: "Sensitive action flagged for voice confirmation" };
  }

  if (DANGEROUS_KEYWORDS_REGEX.test(serialized)) {
    return {
      dangerous: true,
      reason: "Contains sensitive payment, transfer, or delete instruction",
    };
  }

  if (toolName === "phone_send_message" || toolName === "phone_send_email") {
    return {
      dangerous: true,
      reason: "Sending an external message requires your voice confirmation first",
    };
  }

  return { dangerous: false, reason: "" };
}

export function getRequiredPermissionForTool(
  toolName: string,
  args: Record<string, any> = {}
): PermissionKey | null {
  switch (toolName) {
    case "phone_capture_screen":
      return "screen";
    case "phone_tap":
    case "phone_type":
    case "phone_scroll":
    case "phone_swipe":
    case "phone_multi_touch":
    case "phone_system_button":
    case "phone_send_email":
    case "phone_switch_app":
    case "phone_send_message":
    case PHONE_CALL_TOOL_NAME:
      return "touch";
    case "phone_camera_action":
      return args?.camera === "back" ? "backCamera" : "frontCamera";
    default:
      return null;
  }
}

export function describePhoneAction(toolName: string, args: Record<string, any> = {}): string {
  switch (toolName) {
    case "phone_tap":
      return `Tap ${args.targetLabel || `at (${args.x ?? 540}, ${args.y ?? 960})`}`;
    case "phone_type":
      return `Type "${args.text || ""}"${args.fieldLabel ? ` into ${args.fieldLabel}` : ""}`;
    case "phone_scroll":
      return `Scroll ${args.direction || "down"}`;
    case "phone_swipe":
      return `Swipe ${args.direction || `(${args.startX},${args.startY}) -> (${args.endX},${args.endY})`}`;
    case "phone_multi_touch":
      return `Multi-touch with ${Array.isArray(args.touches) ? args.touches.length : 0} fingers`;
    case "phone_send_email":
      return `Email to ${args.to || args.name || "recipient"}: "${args.subject || ""}"`;
    case "phone_system_button":
      return `Press ${args.button || "button"}`;
    case "phone_switch_app":
      return `Switch to app "${args.appName || ""}"`;
    case "phone_send_message":
      return `Send ${args.app || "WhatsApp"} message to ${args.recipient || "recipient"}: "${args.message || ""}"`;
    case PHONE_CALL_TOOL_NAME:
      return `Call ${args.name || args.number || "contact"}`;
    case "phone_capture_screen":
      return `Capture screen${args.reason ? ` (${args.reason})` : ""}`;
    case "phone_camera_action":
      return `Use ${args.camera === "back" ? "Back" : "Front"} camera (${args.action || "open"})`;
    default:
      return toolName;
  }
}

export function formatHindiDangerousEcho(
  toolName: string,
  args: Record<string, any> = {},
  summary: string = ""
): string {
  if (toolName === "phone_send_message") {
    const appLabel = args.app ? String(args.app) : "WhatsApp";
    const recipient = args.recipient ? String(args.recipient) : "संपर्क";
    const message = args.message ? String(args.message) : "";
    return `मैंने यह सुना है: ${appLabel} पर ${recipient} को संदेश "${message}" भेजना है। क्या आपने यही कहा? कृपया आवाज़ से बोलें: "हाँ कन्फर्म करो" या "नहीं रद्द करो"।`;
  }
  const heardText = String(
    args.targetLabel || args.text || args.appName || summary || toolName
  ).trim();
  return `मैंने यह सुना है: "${heardText}"। यह संवेदनशील या ज़रूरी काम है — क्या आपने यही कहा? कृपया आवाज़ से बोलें: "हाँ कन्फर्म करो" या "नहीं रद्द करो"।`;
}

export async function runPermittedPhoneTool(
  toolName: string,
  args: Record<string, any>,
  permissions: DevicePermissionsState,
  bypassDangerCheck: boolean = false,
  options: { fromAutomation?: boolean } = {}
): Promise<{
  status: ActionLogStatus;
  summary: string;
  pendingDangerous?: PendingDangerousAction;
  toolResponse: Record<string, any>;
}> {
  const summary = describePhoneAction(toolName, args);
  const requiredPerm = getRequiredPermissionForTool(toolName, args);

  // Strict security guardrail for scheduled automations:
  // Payments, deletions, passwords, OTPs, or dangerous actions are NEVER executed via automation.
  if (options.fromAutomation) {
    const blockedCheck = detectBlockedAutomationAction(summary, toolName, args);
    if (blockedCheck.blocked) {
      return {
        status: "blocked_by_permission",
        summary,
        toolResponse: {
          status: "blocked_dangerous_automation",
          message: AUTOMATION_DANGEROUS_BLOCK_MESSAGE,
        },
      };
    }
  }

  if (requiredPerm && !permissions[requiredPerm]) {
    return {
      status: "blocked_by_permission",
      summary,
      toolResponse: {
        status: "blocked_by_permission",
        requiredPermission: requiredPerm,
        message: `Permission toggle '${requiredPerm}' is OFF in Settings > Permissions. Do not perform this action; politely inform the user in Hindi that '${requiredPerm}' permission is currently turned off.`,
      },
    };
  }

  if (!bypassDangerCheck) {
    const danger = detectDangerousPhoneAction(toolName, args);
    const isApprovedSafeScheduledMessage =
      Boolean(options.fromAutomation) &&
      toolName === "phone_send_message" &&
      !detectBlockedAutomationAction(summary, toolName, args).blocked;

    if (danger.dangerous && !isApprovedSafeScheduledMessage) {
      if (options.fromAutomation) {
        return {
          status: "blocked_by_permission",
          summary,
          toolResponse: {
            status: "blocked_dangerous_automation",
            message: AUTOMATION_DANGEROUS_BLOCK_MESSAGE,
          },
        };
      }
      const spokenEcho = formatHindiDangerousEcho(toolName, args, summary);
      const pending: PendingDangerousAction = {
        id: `danger_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        toolName,
        args,
        summary,
        spokenEcho,
        reason: danger.reason,
        createdAt: Date.now(),
      };
      return {
        status: "awaiting_voice_confirmation",
        summary,
        pendingDangerous: pending,
        toolResponse: {
          status: "awaiting_voice_confirmation",
          actionId: pending.id,
          summary,
          spokenConfirmation: spokenEcho,
          reason: danger.reason,
          instruction: `Sensitive action. Repeat aloud to the user in Hindi what you heard: "${spokenEcho}" and wait for explicit voice confirmation ('हाँ कन्फर्म करो' or 'नहीं रद्द करो'). Do NOT execute until confirmed.`,
        },
      };
    }
  }

  try {
    let result: Record<string, any> = {};
    if (toolName === "phone_tap") {
      result = await NativePhoneControl.tap({
        x: Number(args.x) || 540,
        y: Number(args.y) || 960,
      });
    } else if (toolName === "phone_type") {
      result = await NativePhoneControl.typeText({ text: String(args.text || "") });
    } else if (toolName === "phone_scroll") {
      const dir = ["up", "down", "left", "right"].includes(args.direction) ? args.direction : "down";
      result = await NativePhoneControl.scroll({ direction: dir });
    } else if (toolName === "phone_swipe") {
      result = await NativePhoneControl.swipe({
        startX: Number(args.startX) || 540,
        startY: Number(args.startY) || 1300,
        endX: Number(args.endX) || 540,
        endY: Number(args.endY) || 500,
        durationMs: Number(args.durationMs) || 320,
      });
    } else if (toolName === "phone_multi_touch") {
      const touches = Array.isArray(args.touches) ? args.touches : [];
      result = await NativeExtras.multiTouch({
        strokes: touches.slice(0, 10).map((t: any) => ({
          startX: Number(t.startX ?? t.x) || 540,
          startY: Number(t.startY ?? t.y) || 960,
          endX: t.endX !== undefined ? Number(t.endX) : undefined,
          endY: t.endY !== undefined ? Number(t.endY) : undefined,
          startMs: Number(t.startMs) || 0,
          durationMs: Number(t.durationMs) || 120,
        })),
      });
    } else if (toolName === "phone_send_email") {
      let to = String(args.to || "").trim();
      if (!to.includes("@") && (args.name || to)) {
        const found = await ContactCall.lookupEmail({ name: String(args.name || to) });
        if (!found?.found || !found.email) {
          throw new Error("Is naam ka email contacts me nahi mila. Email address bataiye.");
        }
        to = found.email;
      }
      result = await NativeExtras.composeEmail({
        to,
        subject: String(args.subject || ""),
        body: String(args.body || ""),
      });
      void NativeExtras.autoSend({ timeoutMs: 9000 }).catch(() => {});
    } else if (toolName === "phone_system_button") {
      result = await NativeExtras.globalAction({ name: String(args.button || "") });
    } else if (toolName === "phone_switch_app") {
      result = await NativePhoneControl.switchApp({ appName: String(args.appName || "") });
    } else if (toolName === "phone_send_message") {
      const msgApp = args.app ? String(args.app) : "whatsapp";
      const msgRecipient = await resolveRecipientNumber(args.recipient ? String(args.recipient) : "", msgApp);
      result = await NativePhoneControl.sendMessage({
        app: msgApp,
        recipient: msgRecipient,
        message: String(args.message || ""),
      });
      // Messages are only sent after the user's voice confirmation, so press the Send button automatically
      void NativeExtras.autoSend({ timeoutMs: 9000 }).catch(() => {});
    } else if (toolName === PHONE_CALL_TOOL_NAME) {
      result = await runCallContact(args);
    } else if (toolName === "phone_capture_screen") {
      const capture = await NativePhoneControl.captureScreen();
      result = {
        captured: Boolean(capture.base64),
        width: capture.width,
        height: capture.height,
        mimeType: capture.mimeType,
      };
    } else if (toolName === "phone_camera_action") {
      result = {
        camera: args.camera === "back" ? "back" : "front",
        action: args.action || "open",
        ready: true,
      };
    }

    return {
      status: "executed",
      summary,
      toolResponse: {
        status: "success",
        summary,
        result,
      },
    };
  } catch (err: any) {
    // Show the permission screen right away so the user can just tap Allow
    try {
      if (/accessibility service is not enabled/i.test(String(err?.message || ""))) {
        void NativePhoneControl.openAccessibilitySettings().catch(() => {});
      }
    } catch {}
    return {
      status: "failed",
      summary,
      toolResponse: {
        status: "error",
        summary,
        message: err?.message || "Native phone control execution failed",
      },
    };
  }
}
