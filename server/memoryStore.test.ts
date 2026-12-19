import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { MemoryStore } from "./memoryStore.ts";
import { LearningStore } from "./learningStore.ts";
import { SlidingWindowLimiter } from "./rateLimiter.ts";
import { MemoryAuthManager } from "./memoryAuth.ts";
import {
  buildBrainPrompt,
  extractPreferredNickname,
  selectRelevantItems,
} from "./brain.js";
import { TASK_TTL_MS } from "../src/services/memoryTypes.ts";

const DAY_MS = TASK_TTL_MS / 7;

function makeTempFile(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zoya-test-"));
  return path.join(dir, name);
}

describe("MemoryStore", () => {
  it("stores personalMemories, standingRules, taskMemory, and single chatHistory", () => {
    let now = 1_700_000_000_000;
    const file = makeTempFile("memory.json");
    const store = new MemoryStore(file, () => now);

    store.addMemory({ type: "personalMemories", text: "मुझे मसाला चाय पसंद है" });
    store.addMemory({ type: "standingRules", rule: "मुझे बॉस बोलो" });
    store.addMemory({ type: "taskMemory", text: "शुक्रवार को बिजली का बिल भरना है" });
    store.addMemory({ type: "chatHistory", sender: "user", text: "नमस्ते सुहानी" });
    store.addMemory({ type: "chatHistory", sender: "suhani", text: "नमस्ते बॉस!" });

    const data = store.getMemory();
    assert.equal(data.personalMemories.length, 1);
    assert.equal(data.standingRules.length, 1);
    assert.equal(data.taskMemory.length, 1);
    assert.equal(data.taskMemory[0].daysLeft, 7);
    assert.equal(data.chatHistory.length, 2);
    assert.equal(data.chatHistory[1].sender, "suhani");

    // Reload from disk with a new MemoryStore instance to verify persistence
    const reopened = new MemoryStore(file, () => now);
    const persisted = reopened.getMemory();
    assert.equal(persisted.standingRules[0].rule, "मुझे बॉस बोलो");
    assert.equal(persisted.personalMemories[0].text, "मुझे मसाला चाय पसंद है");
    assert.equal(persisted.chatHistory[1].sender, "suhani");
  });

  it("migrates legacy sender 'zoya' in memory.json cleanly to 'suhani'", () => {
    const file = makeTempFile("legacy-memory.json");
    fs.writeFileSync(
      file,
      JSON.stringify({
        personalMemories: [],
        standingRules: [],
        taskMemory: [],
        chatHistory: [
          { id: "c1", sender: "user", text: "नमस्ते", createdAt: 1000 },
          { id: "c2", sender: "zoya", text: "नमस्ते जी!", createdAt: 2000 },
        ],
      }),
      "utf-8"
    );

    const store = new MemoryStore(file);
    const data = store.getMemory();
    assert.equal(data.chatHistory.length, 2);
    assert.equal(data.chatHistory[0].sender, "user");
    assert.equal(data.chatHistory[1].sender, "suhani");
    assert.equal(data.chatHistory[1].text, "नमस्ते जी!");
  });

  it("decrements task daysLeft and auto-deletes tasks after 7 days", () => {
    let now = 1_700_000_000_000;
    const file = makeTempFile("memory-ttl.json");
    const store = new MemoryStore(file, () => now);

    store.addMemory({ type: "taskMemory", text: "डेंटिस्ट से मिलना है" });
    assert.equal(store.getMemory().taskMemory[0].daysLeft, 7);

    // Advance 3 days -> 4 days left
    now += 3 * DAY_MS;
    const after3Days = store.getMemory();
    assert.equal(after3Days.taskMemory.length, 1);
    assert.equal(after3Days.taskMemory[0].daysLeft, 4);

    // Advance past 7 days -> auto-deleted
    now += 4 * DAY_MS + 1000;
    const expired = store.getMemory();
    assert.equal(expired.taskMemory.length, 0);
  });

  it("removes standing rule by query, clears chatHistory, deletes by id, and deletes all", () => {
    const file = makeTempFile("memory-ops.json");
    const store = new MemoryStore(file);

    const pm = store.addMemory({ type: "personalMemories", text: "जन्मदिन 15 अगस्त को है" });
    store.addMemory({ type: "standingRules", rule: "मुझे बॉस बोलो" });
    store.addMemory({ type: "standingRules", rule: "सुबह की खबर हिंदी में सुनाओ" });
    store.addMemory({ type: "taskMemory", text: "किताब लौटानी है" });
    store.addMemory({ type: "chatHistory", sender: "user", text: "हाय" });

    // Remove matching standing rule
    const rem = store.removeStandingRuleByQuery("बॉस");
    assert.equal(rem.removedRules.length, 1);
    assert.equal(rem.memory.standingRules.length, 1);
    assert.equal(rem.memory.standingRules[0].rule, "सुबह की खबर हिंदी में सुनाओ");

    // Delete single item by id
    const del = store.deleteById(pm.added.id);
    assert.equal(del.deleted, true);
    assert.equal(del.memory.personalMemories.length, 0);

    // Clear chatHistory only
    const clearedChat = store.clearChatHistory();
    assert.equal(clearedChat.chatHistory.length, 0);
    assert.equal(clearedChat.taskMemory.length, 1);

    // Delete all memory and chat
    const wiped = store.deleteAll();
    assert.deepEqual(wiped, {
      personalMemories: [],
      standingRules: [],
      taskMemory: [],
      chatHistory: [],
    });
  });
});

describe("LearningStore", () => {
  it("stores habits, likes, dislikes, mistakes and upgrades gaming skill on replay", () => {
    const file = makeTempFile("learning.json");
    const store = new LearningStore(file);

    store.addLearning({ type: "habits", text: "सुबह 7 बजे चाय पीते हैं" });
    store.addLearning({ type: "likes", text: "छोटे और साफ़ जवाब पसंद हैं" });
    store.addLearning({ type: "dislikes", text: "लंबा भाषण पसंद नहीं है" });
    store.addLearning({ type: "mistakes", text: "पिछली बार गलत अलार्म टाइम बोला था" });

    // Game play 1 -> new
    const g1 = store.addLearning({
      type: "gamingSkill",
      gameName: "Ludo King",
      score: 120,
      observations: "Opponent captures unprotected pawns near home row",
      strategy: "Keep two pawns paired on safe stars",
    });
    assert.equal((g1.added as any).status, "new");
    assert.equal((g1.added as any).gamesPlayed, 1);

    // Game play 2 -> learning, strategy merges and bestScore updates
    const g2 = store.addLearning({
      type: "gamingSkill",
      gameName: "Ludo King",
      score: 260,
      observations: "Rolling a 6 early opens double block",
      strategy: "Prioritize escaping start zone with two tokens",
    });
    assert.equal((g2.added as any).status, "learning");
    assert.equal((g2.added as any).gamesPlayed, 2);
    assert.equal((g2.added as any).bestScore, 260);
    assert.match((g2.added as any).strategy, /safe stars/);
    assert.match((g2.added as any).strategy, /start zone/);

    // Play 5 times -> auto
    for (let i = 0; i < 3; i++) {
      store.addLearning({ type: "gamingSkill", gameName: "Ludo King", score: 200 + i });
    }
    const latest = store.getLearning();
    assert.equal(latest.gamingSkills[0].gamesPlayed, 5);
    assert.equal(latest.gamingSkills[0].status, "auto");

    // Delete by id works
    const habId = latest.habits[0].id;
    const del = store.deleteById(habId);
    assert.equal(del.deleted, true);
    assert.equal(del.learning.habits.length, 0);
  });
});

describe("brain.js", () => {
  it("extracts preferred nickname from standingRules and selects only relevant memories", () => {
    assert.equal(extractPreferredNickname([{ rule: "मुझे बॉस बोलो" }]), "बॉस");
    assert.equal(extractPreferredNickname([{ rule: "call me Captain" }]), "Captain");

    const allMemories = [
      { id: "1", text: "बॉस को मसाला चाय बहुत पसंद है" },
      { id: "2", text: "बॉस के पास एक नीली बाइक है" },
      { id: "3", text: "बॉस को बारिश में पकोड़े अच्छे लगते हैं" },
      { id: "4", text: "बॉस रात को बैडमिंटन खेलते हैं" },
      { id: "5", text: "बॉस को मीठे में गुलाब जामुन पसंद है" },
    ];

    const selected = selectRelevantItems("आज चाय और पकोड़े का मौसम है", allMemories, (m) => m.text, 2, 0);
    assert.equal(selected.length, 2);
    assert.ok(selected.some((m) => m.id === "1"));
    assert.ok(selected.some((m) => m.id === "3"));
    assert.ok(!selected.some((m) => m.id === "2"));

    const built = buildBrainPrompt({
      userMessage: "आज चाय कैसी बनाऊँ?",
      memory: {
        personalMemories: allMemories.map((m) => ({ ...m, createdAt: 1 })),
        standingRules: [{ id: "sr1", rule: "मुझे बॉस बोलो", createdAt: 1 }],
        taskMemory: [{ id: "tm1", text: "चाय पत्ती खरीदनी है", createdAt: 1, expiresAt: 10, daysLeft: 6 }],
        chatHistory: [],
      },
      learning: {
        habits: [{ id: "h1", text: "शाम को चाय पीते हैं", createdAt: 1 }],
        likes: [],
        dislikes: [{ id: "d1", text: "ज़्यादा चीनी पसंद नहीं", createdAt: 1 }],
        mistakes: [],
        gamingSkills: [],
      },
    });

    assert.equal(built.stats.preferredName, "बॉस");
    assert.match(built.systemInstruction, /सुहानी/);
    assert.match(built.systemInstruction, /मैं सुहानी हूँ/);
    assert.match(built.systemInstruction, /बॉस/);
    assert.match(built.systemInstruction, /मसाला चाय/);
    assert.match(built.systemInstruction, /चाय पत्ती खरीदनी है/);
    assert.ok(!built.systemInstruction.includes("नीली बाइक"), "Irrelevant memories should not bloat prompt");
  });
});

describe("MemoryAuthManager & SlidingWindowLimiter", () => {
  it("supports one-time claim + Basic Auth verification and rejects bad credentials", () => {
    const prevUser = process.env.MEMORY_BASIC_AUTH_USER;
    const prevPass = process.env.MEMORY_BASIC_AUTH_PASS;
    delete process.env.MEMORY_BASIC_AUTH_USER;
    delete process.env.MEMORY_BASIC_AUTH_PASS;

    try {
      const authFile = makeTempFile(".memory-auth.json");
      const auth = new MemoryAuthManager(authFile);
      assert.equal(auth.getStatus().mode, "unclaimed");

      const claim = auth.claimCredentials("suhani", "secret123");
      assert.equal(claim.ok, true);
      assert.equal(auth.getStatus().mode, "claimed");

      // Duplicate claim rejected
      const secondClaim = auth.claimCredentials("other", "secret999");
      assert.equal(secondClaim.ok, false);

      const goodHeader = `Basic ${Buffer.from("suhani:secret123").toString("base64")}`;
      const badHeader = `Basic ${Buffer.from("suhani:wrongpass").toString("base64")}`;

      assert.equal(auth.verifyBasicHeader(goodHeader).valid, true);
      assert.equal(auth.verifyBasicHeader(badHeader).valid, false);
    } finally {
      if (prevUser !== undefined) process.env.MEMORY_BASIC_AUTH_USER = prevUser;
      if (prevPass !== undefined) process.env.MEMORY_BASIC_AUTH_PASS = prevPass;
    }
  });

  it("enforces sliding window rate limit and resets after window", () => {
    let now = 1_000_000;
    const limiter = new SlidingWindowLimiter({
      windowMs: 10_000,
      maxRequests: 2,
      nowFn: () => now,
    });

    assert.equal(limiter.check("1.2.3.4").allowed, true);
    assert.equal(limiter.check("1.2.3.4").allowed, true);
    const blocked = limiter.check("1.2.3.4");
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);

    now += 10_001;
    assert.equal(limiter.check("1.2.3.4").allowed, true);
  });
});
