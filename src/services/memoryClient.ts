import {
  MemoryAuthStatus,
  MemoryData,
} from "./memoryTypes";
import { getApiEndpoint } from "../utils/serverUrl";

// Kept strictly in JS memory (never stored in localStorage or sessionStorage)
let inMemoryBasicAuthHeader: string | null = null;
let inMemoryUsername: string | null = null;

function encodeBasicToken(username: string, password: string): string {
  const utf8Bytes = new TextEncoder().encode(`${username}:${password}`);
  let binary = "";
  for (let i = 0; i < utf8Bytes.length; i++) {
    binary += String.fromCharCode(utf8Bytes[i]);
  }
  return `Basic ${btoa(binary)}`;
}

export function hasMemoryAuthHeader(): boolean {
  return Boolean(inMemoryBasicAuthHeader);
}

export function getMemoryAuthUsername(): string | null {
  return inMemoryUsername;
}

export function getMemoryAuthHeader(): string | null {
  return inMemoryBasicAuthHeader;
}

export function setMemoryCredentialsInSession(username: string, password: string): void {
  inMemoryBasicAuthHeader = encodeBasicToken(username, password);
  inMemoryUsername = username;
}

export function clearMemoryCredentialsInSession(): void {
  inMemoryBasicAuthHeader = null;
  inMemoryUsername = null;
}

async function parseJsonOrThrow(res: Response): Promise<any> {
  const contentType = res.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await res.json().catch(() => ({}))
    : {};
  if (!res.ok) {
    const err: any = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.authMode = data.authMode;
    throw err;
  }
  return data;
}

function buildAuthHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Requested-With": "SuhaniApp",
    ...extra,
  };
  if (inMemoryBasicAuthHeader) {
    headers["Authorization"] = inMemoryBasicAuthHeader;
  }
  return headers;
}

export async function fetchMemoryAuthStatus(serverUrl?: string): Promise<MemoryAuthStatus> {
  const res = await fetch(getApiEndpoint("/api/memory-auth/status", serverUrl), {
    method: "GET",
    cache: "no-store",
    headers: { "X-Requested-With": "SuhaniApp" },
  });
  return parseJsonOrThrow(res);
}

export async function claimMemoryAuthCredentials(
  username: string,
  password: string,
  serverUrl?: string
): Promise<void> {
  const res = await fetch(getApiEndpoint("/api/memory-auth/claim", serverUrl), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "SuhaniApp",
    },
    body: JSON.stringify({ username, password }),
  });
  await parseJsonOrThrow(res);
  setMemoryCredentialsInSession(username, password);
}

export async function unlockMemoryWithCredentials(
  username: string,
  password: string,
  serverUrl?: string
): Promise<MemoryData> {
  const candidateHeader = encodeBasicToken(username, password);
  const res = await fetch(getApiEndpoint("/memory", serverUrl), {
    method: "GET",
    cache: "no-store",
    headers: {
      "X-Requested-With": "SuhaniApp",
      Authorization: candidateHeader,
    },
  });
  const data = await parseJsonOrThrow(res);
  inMemoryBasicAuthHeader = candidateHeader;
  inMemoryUsername = username;
  return data as MemoryData;
}

export async function fetchMemory(serverUrl?: string): Promise<MemoryData> {
  const res = await fetch(getApiEndpoint("/memory", serverUrl), {
    method: "GET",
    cache: "no-store",
    headers: buildAuthHeaders(),
  });
  return parseJsonOrThrow(res);
}

export async function addMemoryEntry(
  payload:
    | { type: "personalMemories"; text: string }
    | { type: "standingRules"; rule: string }
    | { type: "taskMemory"; text: string }
    | { type: "chatHistory"; sender: "user" | "suhani" | "zoya"; text: string },
  serverUrl?: string
): Promise<{ added: any; memory: MemoryData }> {
  const res = await fetch(getApiEndpoint("/memory/add", serverUrl), {
    method: "POST",
    headers: buildAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function deleteMemoryById(
  id: string,
  serverUrl?: string
): Promise<{ deleted: boolean; memory: MemoryData }> {
  const res = await fetch(
    getApiEndpoint(`/memory/${encodeURIComponent(id)}`, serverUrl),
    {
      method: "DELETE",
      headers: buildAuthHeaders(),
    }
  );
  return parseJsonOrThrow(res);
}

export async function removeStandingRuleByVoice(
  query: string = "",
  serverUrl?: string
): Promise<{ removedRules: any[]; memory: MemoryData }> {
  const res = await fetch(getApiEndpoint("/memory/remove-rule", serverUrl), {
    method: "POST",
    headers: buildAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ query }),
  });
  return parseJsonOrThrow(res);
}

export async function clearServerChatHistory(
  serverUrl?: string
): Promise<{ cleared: boolean; memory: MemoryData }> {
  const res = await fetch(getApiEndpoint("/memory/chat", serverUrl), {
    method: "DELETE",
    headers: buildAuthHeaders(),
  });
  return parseJsonOrThrow(res);
}

export async function deleteAllServerMemory(
  serverUrl?: string
): Promise<{ cleared: boolean; memory: MemoryData }> {
  const res = await fetch(getApiEndpoint("/memory/all", serverUrl), {
    method: "DELETE",
    headers: buildAuthHeaders(),
  });
  return parseJsonOrThrow(res);
}

export interface LearningNoteItem {
  id: string;
  text: string;
  createdAt: number;
}

export interface GamingSkillItem {
  id: string;
  gameName: string;
  gamesPlayed: number;
  bestScore: number;
  lastScore: number;
  status: "new" | "learning" | "auto";
  observations: string;
  strategy: string;
  updatedAt: number;
}

export interface DailyImprovementEntry {
  id: string;
  date: string;
  summary: string;
  learnedCount: number;
  ranAt: number;
}

export interface LearningData {
  habits: LearningNoteItem[];
  likes: LearningNoteItem[];
  dislikes: LearningNoteItem[];
  mistakes: LearningNoteItem[];
  gamingSkills: GamingSkillItem[];
  dailyImprovements: DailyImprovementEntry[];
  lastDailyJobDate: string | null;
}

export async function fetchLearning(serverUrl?: string): Promise<LearningData> {
  const res = await fetch(getApiEndpoint("/learning", serverUrl), {
    method: "GET",
    cache: "no-store",
    headers: buildAuthHeaders(),
  });
  return parseJsonOrThrow(res);
}

export async function addLearningEntry(
  payload:
    | { type: "habits" | "likes" | "dislikes" | "mistakes"; text: string }
    | {
        type: "gamingSkill";
        gameName: string;
        score?: number;
        observations?: string;
        strategy?: string;
        status?: "new" | "learning" | "auto";
      },
  serverUrl?: string
): Promise<{ added: any; learning: LearningData }> {
  const res = await fetch(getApiEndpoint("/learning/add", serverUrl), {
    method: "POST",
    headers: buildAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow(res);
}

export async function triggerDailyImprovement(
  serverUrl?: string
): Promise<{ ran: boolean; date: string; summary: string; learnedCount: number; learning: LearningData }> {
  const res = await fetch(getApiEndpoint("/learning/daily-improve", serverUrl), {
    method: "POST",
    headers: buildAuthHeaders({ "Content-Type": "application/json" }),
  });
  return parseJsonOrThrow(res);
}

export async function deleteLearningById(
  id: string,
  serverUrl?: string
): Promise<{ deleted: boolean; learning: LearningData }> {
  const res = await fetch(
    getApiEndpoint(`/learning/${encodeURIComponent(id)}`, serverUrl),
    {
      method: "DELETE",
      headers: buildAuthHeaders(),
    }
  );
  return parseJsonOrThrow(res);
}

