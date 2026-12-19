import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  ChatHistoryItem,
  MemoryData,
  PersonalMemoryItem,
  StandingRuleItem,
  TASK_TTL_MS,
  TaskMemoryItem,
  computeDaysLeft,
} from "../src/services/memoryTypes";

export type AddMemoryPayload =
  | { type: "personalMemories" | "personal"; text: string }
  | { type: "standingRules" | "rule"; rule?: string; text?: string }
  | { type: "taskMemory" | "task"; text: string }
  | { type: "chatHistory" | "chat"; sender: "user" | "suhani" | "zoya"; text: string };

function createEmptyMemory(): MemoryData {
  return {
    personalMemories: [],
    standingRules: [],
    taskMemory: [],
    chatHistory: [],
  };
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
}

export class MemoryStore {
  private filePath: string;
  private nowFn: () => number;

  constructor(
    filePath: string = path.resolve(process.cwd(), "memory.json"),
    nowFn: () => number = () => Date.now()
  ) {
    this.filePath = filePath;
    this.nowFn = nowFn;
  }

  private ensureFile(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(this.filePath)) {
      this.writeRaw(createEmptyMemory());
    }
  }

  private writeRaw(data: MemoryData): void {
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(tmpPath, this.filePath);
  }

  private pruneAndNormalize(raw: Partial<MemoryData> | null | undefined): {
    data: MemoryData;
    changed: boolean;
  } {
    const now = this.nowFn();
    let changed = false;

    const personalMemories: PersonalMemoryItem[] = Array.isArray(raw?.personalMemories)
      ? raw!.personalMemories
          .filter((item) => item && typeof item.text === "string" && item.text.trim())
          .map((item) => ({
            id: typeof item.id === "string" && item.id ? item.id : makeId("pm"),
            text: item.text.trim(),
            createdAt: typeof item.createdAt === "number" ? item.createdAt : now,
          }))
      : [];

    const standingRules: StandingRuleItem[] = Array.isArray(raw?.standingRules)
      ? raw!.standingRules
          .filter((item) => item && typeof item.rule === "string" && item.rule.trim())
          .map((item) => ({
            id: typeof item.id === "string" && item.id ? item.id : makeId("sr"),
            rule: item.rule.trim(),
            createdAt: typeof item.createdAt === "number" ? item.createdAt : now,
          }))
      : [];

    const rawTasks = Array.isArray(raw?.taskMemory) ? raw!.taskMemory : [];
    const taskMemory: TaskMemoryItem[] = [];
    for (const item of rawTasks) {
      if (!item || typeof item.text !== "string" || !item.text.trim()) {
        changed = true;
        continue;
      }
      const createdAt = typeof item.createdAt === "number" ? item.createdAt : now;
      const expiresAt =
        typeof item.expiresAt === "number" ? item.expiresAt : createdAt + TASK_TTL_MS;
      const daysLeft = computeDaysLeft(expiresAt, now);
      if (daysLeft <= 0) {
        changed = true;
        continue;
      }
      if (item.daysLeft !== daysLeft) {
        changed = true;
      }
      taskMemory.push({
        id: typeof item.id === "string" && item.id ? item.id : makeId("tm"),
        text: item.text.trim(),
        createdAt,
        expiresAt,
        daysLeft,
      });
    }

    const chatHistory: ChatHistoryItem[] = Array.isArray(raw?.chatHistory)
      ? raw!.chatHistory
          .filter((item) => {
            const rawSender = (item as any)?.sender;
            return (
              item &&
              (rawSender === "user" || rawSender === "suhani" || rawSender === "zoya") &&
              typeof item.text === "string" &&
              item.text.trim()
            );
          })
          .slice(-200)
          .map((item) => {
            const rawSender = (item as any).sender;
            if (rawSender === "zoya") {
              changed = true;
            }
            return {
              id: typeof item.id === "string" && item.id ? item.id : makeId("ch"),
              sender: rawSender === "user" ? ("user" as const) : ("suhani" as const),
              text: item.text.trim(),
              createdAt: typeof item.createdAt === "number" ? item.createdAt : now,
            };
          })
      : [];

    return {
      data: { personalMemories, standingRules, taskMemory, chatHistory },
      changed,
    };
  }

  public getMemory(): MemoryData {
    this.ensureFile();
    try {
      const content = fs.readFileSync(this.filePath, "utf-8");
      const parsed = JSON.parse(content);
      const { data, changed } = this.pruneAndNormalize(parsed);
      if (changed) {
        this.writeRaw(data);
      }
      return data;
    } catch {
      const empty = createEmptyMemory();
      this.writeRaw(empty);
      return empty;
    }
  }

  public addMemory(payload: AddMemoryPayload): {
    added: PersonalMemoryItem | StandingRuleItem | TaskMemoryItem | ChatHistoryItem;
    memory: MemoryData;
  } {
    const memory = this.getMemory();
    const now = this.nowFn();

    if (payload.type === "personalMemories" || payload.type === "personal") {
      const clean = (payload.text || "").trim();
      if (!clean) {
        throw new Error("Memory text cannot be empty");
      }
      const existing = memory.personalMemories.find(
        (m) => m.text.toLowerCase() === clean.toLowerCase()
      );
      if (existing) {
        return { added: existing, memory };
      }
      const item: PersonalMemoryItem = {
        id: makeId("pm"),
        text: clean.slice(0, 2000),
        createdAt: now,
      };
      memory.personalMemories.unshift(item);
      this.writeRaw(memory);
      return { added: item, memory };
    }

    if (payload.type === "standingRules" || payload.type === "rule") {
      const clean = (payload.rule || payload.text || "").trim();
      if (!clean) {
        throw new Error("Standing rule cannot be empty");
      }
      const existing = memory.standingRules.find(
        (r) => r.rule.toLowerCase() === clean.toLowerCase()
      );
      if (existing) {
        return { added: existing, memory };
      }
      const item: StandingRuleItem = {
        id: makeId("sr"),
        rule: clean.slice(0, 1000),
        createdAt: now,
      };
      memory.standingRules.unshift(item);
      this.writeRaw(memory);
      return { added: item, memory };
    }

    if (payload.type === "taskMemory" || payload.type === "task") {
      const clean = (payload.text || "").trim();
      if (!clean) {
        throw new Error("Task text cannot be empty");
      }
      const expiresAt = now + TASK_TTL_MS;
      const item: TaskMemoryItem = {
        id: makeId("tm"),
        text: clean.slice(0, 1000),
        createdAt: now,
        expiresAt,
        daysLeft: computeDaysLeft(expiresAt, now),
      };
      memory.taskMemory.unshift(item);
      this.writeRaw(memory);
      return { added: item, memory };
    }

    if (payload.type === "chatHistory" || payload.type === "chat") {
      const clean = (payload.text || "").trim();
      if (!clean) {
        throw new Error("Chat message cannot be empty");
      }
      const sender =
        payload.sender === "suhani" || payload.sender === "zoya" ? "suhani" : "user";
      const item: ChatHistoryItem = {
        id: makeId("ch"),
        sender,
        text: clean.slice(0, 4000),
        createdAt: now,
      };
      memory.chatHistory.push(item);
      if (memory.chatHistory.length > 200) {
        memory.chatHistory = memory.chatHistory.slice(-200);
      }
      this.writeRaw(memory);
      return { added: item, memory };
    }

    throw new Error("Invalid memory type");
  }

  public deleteById(id: string): { deleted: boolean; memory: MemoryData } {
    const cleanId = (id || "").trim();
    if (!cleanId) {
      return { deleted: false, memory: this.getMemory() };
    }
    const memory = this.getMemory();
    const beforeCount =
      memory.personalMemories.length +
      memory.standingRules.length +
      memory.taskMemory.length +
      memory.chatHistory.length;

    memory.personalMemories = memory.personalMemories.filter((m) => m.id !== cleanId);
    memory.standingRules = memory.standingRules.filter((r) => r.id !== cleanId);
    memory.taskMemory = memory.taskMemory.filter((t) => t.id !== cleanId);
    memory.chatHistory = memory.chatHistory.filter((c) => c.id !== cleanId);

    const afterCount =
      memory.personalMemories.length +
      memory.standingRules.length +
      memory.taskMemory.length +
      memory.chatHistory.length;

    const deleted = afterCount < beforeCount;
    if (deleted) {
      this.writeRaw(memory);
    }
    return { deleted, memory };
  }

  public removeStandingRuleByQuery(query?: string): {
    removedRules: StandingRuleItem[];
    memory: MemoryData;
  } {
    const memory = this.getMemory();
    if (memory.standingRules.length === 0) {
      return { removedRules: [], memory };
    }

    const q = (query || "").trim().toLowerCase();
    let removedRules: StandingRuleItem[] = [];

    if (!q || /^(all|sab|saare|sare)$/i.test(q)) {
      if (/^(all|sab|saare|sare)$/i.test(q)) {
        removedRules = [...memory.standingRules];
        memory.standingRules = [];
      } else {
        // Remove the most recently added standing rule
        const [latest, ...rest] = memory.standingRules;
        removedRules = [latest];
        memory.standingRules = rest;
      }
    } else {
      const words = q.split(/\s+/).filter((w) => w.length >= 2);
      const remaining: StandingRuleItem[] = [];
      for (const item of memory.standingRules) {
        const lowerRule = item.rule.toLowerCase();
        const matches =
          lowerRule.includes(q) ||
          (words.length > 0 && words.some((w) => lowerRule.includes(w)));
        if (matches) {
          removedRules.push(item);
        } else {
          remaining.push(item);
        }
      }
      if (removedRules.length === 0) {
        // Fallback: remove latest if no partial text matched
        const [latest, ...rest] = memory.standingRules;
        removedRules = [latest];
        memory.standingRules = rest;
      } else {
        memory.standingRules = remaining;
      }
    }

    if (removedRules.length > 0) {
      this.writeRaw(memory);
    }
    return { removedRules, memory };
  }

  public clearChatHistory(): MemoryData {
    const memory = this.getMemory();
    memory.chatHistory = [];
    this.writeRaw(memory);
    return memory;
  }

  public deleteAll(): MemoryData {
    const empty = createEmptyMemory();
    this.ensureFile();
    this.writeRaw(empty);
    return empty;
  }
}

export const defaultMemoryStore = new MemoryStore();
