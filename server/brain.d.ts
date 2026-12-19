import type { MemoryData, PersonalMemoryItem } from "../src/services/memoryTypes";
import type { LearningData } from "./learningStore";
import type { MemoryStore } from "./memoryStore";
import type { LearningStore } from "./learningStore";

export function tokenizeText(text: string): string[];
export function extractPreferredNickname(
  standingRules?: Array<{ rule: string }>
): string | null;
export function selectRelevantItems<T>(
  userMessage: string,
  items: T[],
  getText: (item: T) => string,
  maxItems?: number,
  fallbackRecentCount?: number
): T[];

export function buildBrainPrompt(params: {
  userMessage?: string;
  userName?: string;
  assistantName?: string;
  baseSystemPrompt?: string;
  memory?: Partial<MemoryData>;
  learning?: Partial<LearningData>;
}): {
  systemInstruction: string;
  stats: {
    rulesIncluded: number;
    memoriesSelected: number;
    tasksSelected: number;
    learningsSelected: number;
    preferredName: string | null;
  };
};

export function summarizeAndSaveTurnInsights(params: {
  ai: any;
  userMessage: string;
  assistantReply: string;
  memoryStore: MemoryStore;
  learningStore: LearningStore;
  smartListening?: boolean;
}): Promise<{
  savedPersonal: PersonalMemoryItem | null;
  savedLearningCount: number;
}>;
