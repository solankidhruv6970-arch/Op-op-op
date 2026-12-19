import fs from "fs";
import path from "path";

export type AutomationType = "message" | "reminder" | "action";
export type AutomationSchedule = "daily" | "once" | "weekdays";
export type AutomationResultStatus = "सफल" | "असफल" | "रोका गया";

export interface AutomationRunResult {
  status: AutomationResultStatus;
  details: string;
  timestamp: number;
}

export interface AutomationItem {
  id: string;
  title: string;
  type: AutomationType;
  message: string;
  actionText: string;
  time: string; // "HH:MM" 24-hour
  schedule: AutomationSchedule;
  enabled: boolean;
  createdAt: number;
  lastRun: number | null;
  lastRunDateKey: string | null;
  lastResult: AutomationRunResult | null;
}

export interface AddAutomationPayload {
  title?: string;
  type: AutomationType;
  message?: string;
  actionText?: string;
  time: string;
  schedule?: AutomationSchedule;
  enabled?: boolean;
}

export const DEFAULT_AUTOMATIONS_FILE = path.resolve(process.cwd(), "automations.json");

const DANGEROUS_AUTOMATION_REGEX =
  /(?:पैसे|पेमेंट|यूपीआई|ट्रांसफर|ट्रांज़ैक्शन|बैंक|खाते|भुगतान|डिलीट|हटाओ|हटाना|मिटाओ|फ़ॉर्मेट|रीसेट|अनइंस्टॉल|पासवर्ड|पिन|ओटीपी|सीवीवी|pay|payment|upi|gpay|phonepe|paytm|bhim|send\s+money|bank\s+transfer|transfer\s+money|delete|remove|erase|wipe|format|factory\s*reset|uninstall|password|passcode|otp|cvv|pin\s*number)/i;

export function isDangerousAutomationInstruction(text: string): boolean {
  return DANGEROUS_AUTOMATION_REGEX.test((text || "").trim());
}

function generateId(): string {
  return `auto_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeTimeHHMM(rawTime: string): string {
  const cleaned = (rawTime || "").trim();
  const match = cleaned.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) {
    throw new Error("Invalid time format. Use HH:MM (24-hour).");
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (Number.isNaN(hours) || Number.isNaN(minutes) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    throw new Error("Time must be between 00:00 and 23:59.");
  }
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatLocalDateKey(ts: number): string {
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function formatLocalTimeHHMM(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export class AutomationStore {
  private filePath: string;
  private nowFn: () => number;

  constructor(filePath: string = DEFAULT_AUTOMATIONS_FILE, nowFn: () => number = () => Date.now()) {
    this.filePath = filePath;
    this.nowFn = nowFn;
  }

  private ensureParentDir() {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  private readAll(): AutomationItem[] {
    if (!fs.existsSync(this.filePath)) {
      return [];
    }
    try {
      const raw = fs.readFileSync(this.filePath, "utf-8");
      if (!raw.trim()) return [];
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.automations) ? parsed.automations : [];
      return list
        .filter((item: any) => item && typeof item.id === "string")
        .map((item: any) => {
          const validType: AutomationType =
            item.type === "action" || item.type === "reminder" || item.type === "message"
              ? item.type
              : "message";
          const validSchedule: AutomationSchedule =
            item.schedule === "once" || item.schedule === "weekdays" || item.schedule === "daily"
              ? item.schedule
              : "daily";
          const lastResult =
            item.lastResult &&
            (item.lastResult.status === "सफल" ||
              item.lastResult.status === "असफल" ||
              item.lastResult.status === "रोका गया")
              ? {
                  status: item.lastResult.status as AutomationResultStatus,
                  details: String(item.lastResult.details || ""),
                  timestamp: Number(item.lastResult.timestamp) || this.nowFn(),
                }
              : null;

          return {
            id: String(item.id),
            title: String(item.title || "").trim() || "सुहानी ऑटोमेशन",
            type: validType,
            message: String(item.message || ""),
            actionText: String(item.actionText || ""),
            time: typeof item.time === "string" ? item.time : "08:00",
            schedule: validSchedule,
            enabled: item.enabled !== false,
            createdAt: Number(item.createdAt) || this.nowFn(),
            lastRun: typeof item.lastRun === "number" ? item.lastRun : null,
            lastRunDateKey: typeof item.lastRunDateKey === "string" ? item.lastRunDateKey : null,
            lastResult,
          };
        });
    } catch {
      return [];
    }
  }

  private writeAll(items: AutomationItem[]): void {
    this.ensureParentDir();
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify({ automations: items }, null, 2), "utf-8");
    fs.renameSync(tmpPath, this.filePath);
  }

  getAutomations(): AutomationItem[] {
    return this.readAll();
  }

  addAutomation(payload: AddAutomationPayload): { added: AutomationItem; automations: AutomationItem[] } {
    const type: AutomationType =
      payload.type === "action" || payload.type === "reminder" || payload.type === "message"
        ? payload.type
        : "message";
    const time = normalizeTimeHHMM(payload.time);
    const schedule: AutomationSchedule =
      payload.schedule === "once" || payload.schedule === "weekdays" || payload.schedule === "daily"
        ? payload.schedule
        : "daily";

    const message = String(payload.message || "").trim();
    const actionText = String(payload.actionText || "").trim();

    if (type === "action") {
      if (!actionText) {
        throw new Error("क्या काम करना है (actionText) खाली नहीं हो सकता।");
      }
      if (isDangerousAutomationInstruction(actionText)) {
        throw new Error("यह काम सिर्फ़ आपकी मौजूदगी में आवाज़ से हो सकता है");
      }
    } else if (!message) {
      throw new Error("संदेश या रिमाइंडर का टेक्स्ट खाली नहीं हो सकता।");
    }

    const title =
      String(payload.title || "").trim() ||
      (type === "action" ? actionText.slice(0, 48) : message.slice(0, 48));

    const item: AutomationItem = {
      id: generateId(),
      title,
      type,
      message: type === "action" ? "" : message,
      actionText: type === "action" ? actionText : "",
      time,
      schedule,
      enabled: payload.enabled !== false,
      createdAt: this.nowFn(),
      lastRun: null,
      lastRunDateKey: null,
      lastResult: null,
    };

    const items = this.readAll();
    items.unshift(item);
    this.writeAll(items);
    return { added: item, automations: items };
  }

  toggleAutomation(id: string, enabled?: boolean): { updated: AutomationItem | null; automations: AutomationItem[] } {
    const items = this.readAll();
    const target = items.find((a) => a.id === id) || null;
    if (!target) {
      return { updated: null, automations: items };
    }
    target.enabled = typeof enabled === "boolean" ? enabled : !target.enabled;
    this.writeAll(items);
    return { updated: target, automations: items };
  }

  deleteAutomation(id: string): { deleted: boolean; automations: AutomationItem[] } {
    const items = this.readAll();
    const filtered = items.filter((a) => a.id !== id);
    if (filtered.length === items.length) {
      return { deleted: false, automations: items };
    }
    this.writeAll(filtered);
    return { deleted: true, automations: filtered };
  }

  markDispatched(id: string, runTs: number = this.nowFn()): AutomationItem | null {
    const items = this.readAll();
    const target = items.find((a) => a.id === id) || null;
    if (!target) return null;
    target.lastRun = runTs;
    target.lastRunDateKey = formatLocalDateKey(runTs);
    if (target.schedule === "once") {
      target.enabled = false;
    }
    this.writeAll(items);
    return target;
  }

  recordRunResult(
    id: string,
    status: AutomationResultStatus,
    details: string,
    runTs: number = this.nowFn()
  ): { updated: AutomationItem | null; automations: AutomationItem[] } {
    const items = this.readAll();
    const target = items.find((a) => a.id === id) || null;
    if (!target) {
      return { updated: null, automations: items };
    }
    const validStatus: AutomationResultStatus =
      status === "सफल" || status === "असफल" || status === "रोका गया" ? status : "असफल";
    target.lastRun = target.lastRun || runTs;
    target.lastRunDateKey = target.lastRunDateKey || formatLocalDateKey(runTs);
    target.lastResult = {
      status: validStatus,
      details: String(details || "").trim(),
      timestamp: runTs,
    };
    this.writeAll(items);
    return { updated: target, automations: items };
  }

  getDueAutomations(nowTs: number = this.nowFn()): AutomationItem[] {
    const currentHHMM = formatLocalTimeHHMM(nowTs);
    const currentDateKey = formatLocalDateKey(nowTs);
    const dayOfWeek = new Date(nowTs).getDay(); // 0=Sun, 6=Sat

    return this.readAll().filter((item) => {
      if (!item.enabled) return false;
      if (item.time !== currentHHMM) return false;
      if (item.lastRunDateKey === currentDateKey) return false;
      if (item.schedule === "weekdays" && (dayOfWeek === 0 || dayOfWeek === 6)) {
        return false;
      }
      return true;
    });
  }
}

export const defaultAutomationStore = new AutomationStore();
