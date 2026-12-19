import fs from "fs";
import path from "path";
import crypto from "crypto";

export type LearningCategory = "habits" | "likes" | "dislikes" | "mistakes";
export type GameSkillStatus = "new" | "learning" | "auto";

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
  status: GameSkillStatus;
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

export type AddLearningPayload =
  | {
      type: "habits" | "likes" | "dislikes" | "mistakes";
      text: string;
    }
  | {
      type: "gamingSkill";
      gameName: string;
      score?: number;
      observations?: string;
      strategy?: string;
      status?: GameSkillStatus;
    };

function createEmptyLearning(): LearningData {
  return {
    habits: [],
    likes: [],
    dislikes: [],
    mistakes: [],
    gamingSkills: [],
    dailyImprovements: [],
    lastDailyJobDate: null,
  };
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
}

function computeGameStatus(gamesPlayed: number, explicit?: GameSkillStatus): GameSkillStatus {
  if (explicit === "auto" || explicit === "learning" || explicit === "new") {
    return explicit;
  }
  if (gamesPlayed >= 5) return "auto";
  if (gamesPlayed >= 2) return "learning";
  return "new";
}

function mergeLearningText(previous: string, incoming: string): string {
  const prev = (previous || "").trim();
  const next = (incoming || "").trim();
  if (!next) return prev;
  if (!prev) return next;
  if (prev.toLowerCase().includes(next.toLowerCase())) return prev;
  const combined = `${prev} | ${next}`;
  return combined.length > 800 ? combined.slice(-800) : combined;
}

export class LearningStore {
  private filePath: string;
  private nowFn: () => number;

  constructor(
    filePath: string = path.resolve(process.cwd(), "learning.json"),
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
      this.writeRaw(createEmptyLearning());
    }
  }

  private writeRaw(data: LearningData): void {
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf-8");
    fs.renameSync(tmpPath, this.filePath);
  }

  private normalizeNoteList(rawList: any, prefix: string, now: number): LearningNoteItem[] {
    if (!Array.isArray(rawList)) return [];
    return rawList
      .filter((item) => item && typeof item.text === "string" && item.text.trim())
      .map((item) => ({
        id: typeof item.id === "string" && item.id ? item.id : makeId(prefix),
        text: item.text.trim(),
        createdAt: typeof item.createdAt === "number" ? item.createdAt : now,
      }));
  }

  public getLearning(): LearningData {
    this.ensureFile();
    const now = this.nowFn();
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, "utf-8"));
      const data: LearningData = {
        habits: this.normalizeNoteList(raw?.habits, "hab", now),
        likes: this.normalizeNoteList(raw?.likes, "lik", now),
        dislikes: this.normalizeNoteList(raw?.dislikes, "dis", now),
        mistakes: this.normalizeNoteList(raw?.mistakes, "mis", now),
        gamingSkills: Array.isArray(raw?.gamingSkills)
          ? raw.gamingSkills
              .filter((g: any) => g && typeof g.gameName === "string" && g.gameName.trim())
              .map((g: any) => {
                const gamesPlayed = Math.max(1, Number(g.gamesPlayed) || 1);
                return {
                  id: typeof g.id === "string" && g.id ? g.id : makeId("gam"),
                  gameName: g.gameName.trim(),
                  gamesPlayed,
                  bestScore: Number(g.bestScore) || 0,
                  lastScore: Number(g.lastScore) || 0,
                  status: computeGameStatus(gamesPlayed, g.status),
                  observations: typeof g.observations === "string" ? g.observations.trim() : "",
                  strategy: typeof g.strategy === "string" ? g.strategy.trim() : "",
                  updatedAt: typeof g.updatedAt === "number" ? g.updatedAt : now,
                };
              })
          : [],
        dailyImprovements: Array.isArray(raw?.dailyImprovements)
          ? raw.dailyImprovements
              .filter((d: any) => d && typeof d.summary === "string" && d.summary.trim())
              .slice(0, 30)
              .map((d: any) => ({
                id: typeof d.id === "string" && d.id ? d.id : makeId("imp"),
                date: typeof d.date === "string" ? d.date : "",
                summary: d.summary.trim(),
                learnedCount: Number(d.learnedCount) || 0,
                ranAt: typeof d.ranAt === "number" ? d.ranAt : now,
              }))
          : [],
        lastDailyJobDate: typeof raw?.lastDailyJobDate === "string" ? raw.lastDailyJobDate : null,
      };
      return data;
    } catch {
      const empty = createEmptyLearning();
      this.writeRaw(empty);
      return empty;
    }
  }

  public addLearning(payload: AddLearningPayload): {
    added: LearningNoteItem | GamingSkillItem;
    learning: LearningData;
  } {
    const learning = this.getLearning();
    const now = this.nowFn();

    if (payload.type === "gamingSkill") {
      const cleanName = (payload.gameName || "").trim();
      if (!cleanName) {
        throw new Error("Game name cannot be empty");
      }
      const numericScore = Number.isFinite(Number(payload.score)) ? Number(payload.score) : 0;
      const cleanObs = (payload.observations || "").trim();
      const cleanStrat = (payload.strategy || "").trim();

      const existingIdx = learning.gamingSkills.findIndex(
        (g) => g.gameName.toLowerCase() === cleanName.toLowerCase()
      );

      if (existingIdx >= 0) {
        const existing = learning.gamingSkills[existingIdx];
        const nextGamesPlayed = existing.gamesPlayed + 1;
        const updated: GamingSkillItem = {
          ...existing,
          gamesPlayed: nextGamesPlayed,
          lastScore: numericScore,
          bestScore: Math.max(existing.bestScore, numericScore),
          status: computeGameStatus(nextGamesPlayed, payload.status),
          observations: mergeLearningText(existing.observations, cleanObs),
          strategy: mergeLearningText(existing.strategy, cleanStrat),
          updatedAt: now,
        };
        learning.gamingSkills[existingIdx] = updated;
        this.writeRaw(learning);
        return { added: updated, learning };
      }

      const created: GamingSkillItem = {
        id: makeId("gam"),
        gameName: cleanName.slice(0, 120),
        gamesPlayed: 1,
        bestScore: numericScore,
        lastScore: numericScore,
        status: computeGameStatus(1, payload.status),
        observations: cleanObs.slice(0, 800),
        strategy: cleanStrat.slice(0, 800),
        updatedAt: now,
      };
      learning.gamingSkills.unshift(created);
      this.writeRaw(learning);
      return { added: created, learning };
    }

    const bucketMap: Record<LearningCategory, string> = {
      habits: "hab",
      likes: "lik",
      dislikes: "dis",
      mistakes: "mis",
    };

    const prefix = bucketMap[payload.type];
    if (!prefix) {
      throw new Error("Invalid learning type");
    }

    const cleanText = (payload.text || "").trim();
    if (!cleanText) {
      throw new Error("Learning text cannot be empty");
    }

    const list = learning[payload.type];
    const existing = list.find((item) => item.text.toLowerCase() === cleanText.toLowerCase());
    if (existing) {
      return { added: existing, learning };
    }

    const item: LearningNoteItem = {
      id: makeId(prefix),
      text: cleanText.slice(0, 1000),
      createdAt: now,
    };
    list.unshift(item);
    this.writeRaw(learning);
    return { added: item, learning };
  }

  public recordDailyImprovement(entry: {
    date: string;
    summary: string;
    learnedCount: number;
  }): LearningData {
    const learning = this.getLearning();
    const now = this.nowFn();
    const item: DailyImprovementEntry = {
      id: makeId("imp"),
      date: entry.date,
      summary: entry.summary.trim().slice(0, 1200),
      learnedCount: entry.learnedCount,
      ranAt: now,
    };
    learning.dailyImprovements.unshift(item);
    learning.dailyImprovements = learning.dailyImprovements.slice(0, 30);
    learning.lastDailyJobDate = entry.date;
    this.writeRaw(learning);
    return learning;
  }

  public deleteById(id: string): { deleted: boolean; learning: LearningData } {
    const cleanId = (id || "").trim();
    const learning = this.getLearning();
    if (!cleanId) return { deleted: false, learning };

    const beforeCount =
      learning.habits.length +
      learning.likes.length +
      learning.dislikes.length +
      learning.mistakes.length +
      learning.gamingSkills.length +
      learning.dailyImprovements.length;

    learning.habits = learning.habits.filter((i) => i.id !== cleanId);
    learning.likes = learning.likes.filter((i) => i.id !== cleanId);
    learning.dislikes = learning.dislikes.filter((i) => i.id !== cleanId);
    learning.mistakes = learning.mistakes.filter((i) => i.id !== cleanId);
    learning.gamingSkills = learning.gamingSkills.filter((i) => i.id !== cleanId);
    learning.dailyImprovements = learning.dailyImprovements.filter((i) => i.id !== cleanId);

    const afterCount =
      learning.habits.length +
      learning.likes.length +
      learning.dislikes.length +
      learning.mistakes.length +
      learning.gamingSkills.length +
      learning.dailyImprovements.length;

    const deleted = afterCount < beforeCount;
    if (deleted) {
      this.writeRaw(learning);
    }
    return { deleted, learning };
  }
}

export const defaultLearningStore = new LearningStore();
