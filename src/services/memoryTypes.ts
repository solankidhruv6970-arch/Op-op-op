export const TASK_TTL_DAYS = 7;
export const TASK_TTL_MS = TASK_TTL_DAYS * 24 * 60 * 60 * 1000;

export type MemoryCategory =
  | "personalMemories"
  | "standingRules"
  | "taskMemory"
  | "chatHistory";

export interface PersonalMemoryItem {
  id: string;
  text: string;
  createdAt: number;
}

export interface StandingRuleItem {
  id: string;
  rule: string;
  createdAt: number;
}

export interface TaskMemoryItem {
  id: string;
  text: string;
  createdAt: number;
  expiresAt: number;
  daysLeft: number;
}

export interface ChatHistoryItem {
  id: string;
  sender: "user" | "suhani";
  text: string;
  createdAt: number;
}

export interface MemoryData {
  personalMemories: PersonalMemoryItem[];
  standingRules: StandingRuleItem[];
  taskMemory: TaskMemoryItem[];
  chatHistory: ChatHistoryItem[];
}

export interface MemoryAuthStatus {
  configured: boolean;
  mode: "env" | "claimed" | "unclaimed";
}

export function computeDaysLeft(expiresAt: number, now: number = Date.now()): number {
  const diff = expiresAt - now;
  if (diff <= 0) return 0;
  return Math.min(TASK_TTL_DAYS, Math.max(1, Math.ceil(diff / (24 * 60 * 60 * 1000))));
}

export function formatMemoryContextForPrompt(memory: Pick<MemoryData, "personalMemories" | "standingRules">): string {
  const sections: string[] = [];

  if (memory.standingRules.length > 0) {
    const rulesLines = memory.standingRules
      .map((r, idx) => `${idx + 1}. ${r.rule}`)
      .join("\n");
    sections.push(
      `[STANDING RULES - ALWAYS FOLLOW STRICTLY]\n` +
        `The user gave these permanent instructions. Follow them in every response until removed:\n${rulesLines}`
    );
  }

  if (memory.personalMemories.length > 0) {
    const memoryLines = memory.personalMemories
      .map((m, idx) => `- ${m.text}`)
      .join("\n");
    sections.push(
      `[PERSONAL MEMORIES ABOUT USER]\n` +
        `Remember these facts, preferences, and details about the user naturally:\n${memoryLines}`
    );
  }

  if (sections.length === 0) {
    return "";
  }

  return "\n\n" + sections.join("\n\n");
}
