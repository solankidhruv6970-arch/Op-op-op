import type { GoogleGenAI } from "@google/genai";
import type { MemoryStore } from "./memoryStore";
import type { LearningStore } from "./learningStore";

export function getLocalDateKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export async function runDailyImprovementJob(params: {
  ai: GoogleGenAI | null;
  memoryStore: MemoryStore;
  learningStore: LearningStore;
  force?: boolean;
  nowMs?: number;
}): Promise<{
  ran: boolean;
  date: string;
  summary: string;
  learnedCount: number;
}> {
  const { ai, memoryStore, learningStore, force = false, nowMs = Date.now() } = params;
  const dateKey = getLocalDateKey(nowMs);
  const learning = learningStore.getLearning();

  if (!force && learning.lastDailyJobDate === dateKey) {
    return {
      ran: false,
      date: dateKey,
      summary: "Daily improvement already ran today.",
      learnedCount: 0,
    };
  }

  const memory = memoryStore.getMemory();
  const startOfDay = new Date(nowMs);
  startOfDay.setHours(0, 0, 0, 0);
  const todaysChats = memory.chatHistory.filter((c) => c.createdAt >= startOfDay.getTime());
  const relevantChats = todaysChats.length > 0 ? todaysChats : memory.chatHistory.slice(-20);

  if (relevantChats.length === 0) {
    const summary = "No conversations recorded today; existing learnings preserved.";
    learningStore.recordDailyImprovement({
      date: dateKey,
      summary,
      learnedCount: 0,
    });
    return { ran: true, date: dateKey, summary, learnedCount: 0 };
  }

  if (!ai) {
    const summary = `Reviewed ${relevantChats.length} messages offline and preserved current learnings.`;
    learningStore.recordDailyImprovement({
      date: dateKey,
      summary,
      learnedCount: 0,
    });
    return { ran: true, date: dateKey, summary, learnedCount: 0 };
  }

  try {
    const transcript = relevantChats
      .slice(-40)
      .map((m) => `${m.sender === "user" ? "User" : "Suhani"}: ${m.text}`)
      .join("\n");

    const prompt = `Review today's Hindi/Hinglish/English conversations between the user and Suhani, and produce a concise daily self-improvement update.
Transcript:
${transcript}

Return strictly valid JSON:
{
  "summary": "1-2 sentence summary in simple Hindi/English of what Suhani learned today",
  "habits": ["..."],
  "likes": ["..."],
  "dislikes": ["..."],
  "mistakes": ["..."]
}`;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: { responseMimeType: "application/json" },
    });

    const parsed = JSON.parse((response.text || "{}").trim());
    let learnedCount = 0;

    const map: Array<["habits" | "likes" | "dislikes" | "mistakes", any]> = [
      ["habits", parsed.habits],
      ["likes", parsed.likes],
      ["dislikes", parsed.dislikes],
      ["mistakes", parsed.mistakes],
    ];

    for (const [bucket, entries] of map) {
      if (Array.isArray(entries)) {
        for (const text of entries) {
          if (typeof text === "string" && text.trim()) {
            learningStore.addLearning({ type: bucket, text: text.trim() });
            learnedCount += 1;
          }
        }
      }
    }

    const summary =
      typeof parsed.summary === "string" && parsed.summary.trim()
        ? parsed.summary.trim()
        : `Reviewed ${relevantChats.length} messages and added ${learnedCount} new learnings.`;

    learningStore.recordDailyImprovement({
      date: dateKey,
      summary,
      learnedCount,
    });

    return { ran: true, date: dateKey, summary, learnedCount };
  } catch (err: any) {
    const fallbackSummary = `Daily review completed for ${relevantChats.length} messages.`;
    learningStore.recordDailyImprovement({
      date: dateKey,
      summary: fallbackSummary,
      learnedCount: 0,
    });
    return { ran: true, date: dateKey, summary: fallbackSummary, learnedCount: 0 };
  }
}

export function startNightlyImprovementScheduler(params: {
  getAi: () => GoogleGenAI | null;
  memoryStore: MemoryStore;
  learningStore: LearningStore;
}): () => void {
  const checkAndRun = async () => {
    const now = new Date();
    // Run nightly at 22:00 (10 PM) or later if not yet run today
    if (now.getHours() >= 22) {
      const learning = params.learningStore.getLearning();
      const todayKey = getLocalDateKey(now.getTime());
      if (learning.lastDailyJobDate !== todayKey) {
        await runDailyImprovementJob({
          ai: params.getAi(),
          memoryStore: params.memoryStore,
          learningStore: params.learningStore,
          force: false,
          nowMs: now.getTime(),
        });
      }
    }
  };

  const interval = setInterval(() => {
    checkAndRun().catch(() => {});
  }, 15 * 60 * 1000);

  return () => clearInterval(interval);
}
