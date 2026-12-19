// Suhani Brain Module (Part A: Thinking & Relevant Memory Selection)

const STOPWORDS = new Set([
  "the", "is", "am", "are", "was", "were", "a", "an", "and", "or", "to", "of", "in", "on", "for",
  "with", "me", "my", "you", "your", "i", "we", "it", "this", "that", "what", "how", "why", "when",
  "hai", "hain", "ho", "hu", "hoon", "ka", "ki", "ke", "ko", "me", "mein", "se", "par", "pe", "aur",
  "kya", "kaise", "kab", "kyu", "kyun", "mera", "meri", "mere", "tum", "aap", "aapka", "mujhe",
  "main", "hum", "ye", "yeh", "wo", "woh", "ji", "na", "bhi", "toh", "karo", "kar", "do", "batao",
  "है", "हैं", "हूँ", "हो", "था", "थी", "थे", "का", "की", "के", "को", "में", "से", "पर", "और", "या",
  "क्या", "कैसे", "कब", "क्यों", "मेरा", "मेरी", "मेरे", "आप", "आपका", "मुझे", "मैं", "हम", "यह", "ये",
  "वह", "वो", "जी", "ना", "भी", "तो", "करो", "कर", "दो", "बताओ"
]);

/**
 * Tokenize Hindi, Hinglish, and English text into meaningful keywords.
 * @param {string} text
 * @returns {string[]}
 */
export function tokenizeText(text) {
  if (!text || typeof text !== "string") return [];
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  return Array.from(new Set(cleaned));
}

/**
 * Extract preferred nickname from standingRules (e.g. "मुझे बॉस बोलो" -> "बॉस").
 * @param {Array<{rule: string}>} standingRules
 * @returns {string | null}
 */
export function extractPreferredNickname(standingRules = []) {
  for (const item of standingRules) {
    const rule = (item?.rule || "").trim();
    if (!rule) continue;

    const hindiMatch = rule.match(/मुझे\s+([^\s,।!?]+(?:\s+[^\s,।!?]+)?)\s+(?:बोलो|कहो|बुलाओ)/i);
    if (hindiMatch && hindiMatch[1]) return hindiMatch[1].trim();

    const hinglishMatch = rule.match(/mujhe\s+([^\s,.!?]+(?:\s+[^\s,.!?]+)?)\s+(?:bolo|kaho|bulao)/i);
    if (hinglishMatch && hinglishMatch[1]) return hinglishMatch[1].trim();

    const englishMatch = rule.match(/call\s+me\s+([^\s,.!?]+(?:\s+[^\s,.!?]+)?)/i);
    if (englishMatch && englishMatch[1]) return englishMatch[1].trim();
  }
  return null;
}

/**
 * Select only the items relevant to the current user message so the prompt stays compact.
 * @template T
 * @param {string} userMessage
 * @param {T[]} items
 * @param {(item: T) => string} getText
 * @param {number} maxItems
 * @param {number} fallbackRecentCount
 * @returns {T[]}
 */
export function selectRelevantItems(
  userMessage,
  items = [],
  getText,
  maxItems = 4,
  fallbackRecentCount = 0
) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const queryTokens = tokenizeText(userMessage);

  if (queryTokens.length === 0) {
    return fallbackRecentCount > 0 ? items.slice(0, fallbackRecentCount) : [];
  }

  const scored = items.map((item, idx) => {
    const text = (getText(item) || "").toLowerCase();
    const itemTokens = new Set(tokenizeText(text));
    let score = 0;

    for (const token of queryTokens) {
      if (itemTokens.has(token)) {
        score += 3;
      } else if (text.includes(token)) {
        score += 2;
      }
    }

    return { item, score, idx };
  });

  const matched = scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, maxItems)
    .map((entry) => entry.item);

  if (matched.length === 0 && fallbackRecentCount > 0) {
    return items.slice(0, fallbackRecentCount);
  }

  return matched;
}

/**
 * Build compact, context-aware system prompt for Zoya before calling Gemini.
 * @param {object} params
 * @returns {{ systemInstruction: string, stats: { rulesIncluded: number, memoriesSelected: number, tasksSelected: number, learningsSelected: number, preferredName: string | null } }}
 */
export function buildBrainPrompt({
  userMessage = "",
  userName = "Ashwani",
  assistantName = "Suhani",
  baseSystemPrompt = "",
  memory = { personalMemories: [], standingRules: [], taskMemory: [], chatHistory: [] },
  learning = { habits: [], likes: [], dislikes: [], mistakes: [], gamingSkills: [] },
}) {
  const standingRules = Array.isArray(memory?.standingRules) ? memory.standingRules : [];
  const personalMemories = Array.isArray(memory?.personalMemories) ? memory.personalMemories : [];
  const taskMemory = Array.isArray(memory?.taskMemory) ? memory.taskMemory : [];

  const preferredName = extractPreferredNickname(standingRules);
  const effectiveUserName = preferredName || userName || "दोस्त";
  const effectiveAssistantName = assistantName || "Suhani";

  const resolvedBase = (baseSystemPrompt || "")
    .replace(/{userName}/g, effectiveUserName)
    .replace(/{assistantName}/g, effectiveAssistantName);

  // Select only message-relevant items so the prompt stays short and sharp
  const selectedMemories = selectRelevantItems(
    userMessage,
    personalMemories,
    (m) => m.text,
    4,
    2
  );

  const selectedTasks = selectRelevantItems(
    userMessage,
    taskMemory,
    (t) => t.text,
    3,
    1
  );

  const combinedLearningNotes = [
    ...(learning?.habits || []).map((h) => ({ id: h.id, kind: "Habit", text: h.text })),
    ...(learning?.likes || []).map((l) => ({ id: l.id, kind: "Like", text: l.text })),
    ...(learning?.dislikes || []).map((d) => ({ id: d.id, kind: "Dislike", text: d.text })),
    ...(learning?.mistakes || []).map((m) => ({ id: m.id, kind: "Avoid Mistake", text: m.text })),
  ];

  const selectedLearnings = selectRelevantItems(
    userMessage,
    combinedLearningNotes,
    (l) => l.text,
    4,
    1
  );

  const selectedGames = selectRelevantItems(
    userMessage,
    learning?.gamingSkills || [],
    (g) => `${g.gameName} ${g.observations} ${g.strategy}`,
    2,
    0
  );

  const blocks = [resolvedBase];

  blocks.push(
    `[FRIENDLY SIMPLE HINDI COMPANION STYLE]\n` +
      `- Your name is "सुहानी" (Suhani). Introduce yourself warmly as "मैं सुहानी हूँ" when introducing yourself or asked.\n` +
      `- Always speak in simple, warm, everyday Hindi/Hinglish like a close, caring friend.\n` +
      `- Address the user as "${effectiveUserName}".\n` +
      `- Keep replies concise (1-3 natural sentences), warm, and directly helpful.`
  );

  if (standingRules.length > 0) {
    blocks.push(
      `[STANDING RULES - MUST FOLLOW ALWAYS]\n` +
        standingRules.map((r, i) => `${i + 1}. ${r.rule}`).join("\n")
    );
  }

  if (selectedMemories.length > 0) {
    blocks.push(
      `[RELEVANT PERSONAL MEMORIES]\n` +
        selectedMemories.map((m) => `- ${m.text}`).join("\n")
    );
  }

  if (selectedTasks.length > 0) {
    blocks.push(
      `[ACTIVE TASKS (7-DAY MEMORY)]\n` +
        selectedTasks.map((t) => `- ${t.text} (${t.daysLeft} days left)`).join("\n")
    );
  }

  if (selectedLearnings.length > 0) {
    blocks.push(
      `[LEARNED PREFERENCES & AVOIDED MISTAKES]\n` +
        selectedLearnings.map((l) => `- [${l.kind}] ${l.text}`).join("\n")
    );
  }

  if (selectedGames.length > 0) {
    blocks.push(
      `[GAMING SKILL MEMORY]\n` +
        selectedGames
          .map(
            (g) =>
              `- ${g.gameName} (Played: ${g.gamesPlayed}, Best: ${g.bestScore}, Status: ${g.status}): ${g.strategy || g.observations}`
          )
          .join("\n")
    );
  }

  return {
    systemInstruction: blocks.filter(Boolean).join("\n\n"),
    stats: {
      rulesIncluded: standingRules.length,
      memoriesSelected: selectedMemories.length,
      tasksSelected: selectedTasks.length,
      learningsSelected: selectedLearnings.length + selectedGames.length,
      preferredName: preferredName || null,
    },
  };
}

/**
 * Deterministic lightweight parser fallback + Gemini post-turn summarizer
 * that extracts any new personal memory, habit, like, dislike, or mistake.
 */
export async function summarizeAndSaveTurnInsights({
  ai,
  userMessage,
  assistantReply,
  memoryStore,
  learningStore,
  smartListening = true,
}) {
  const cleanUser = (userMessage || "").trim();
  const cleanReply = (assistantReply || "").trim();
  if (!cleanUser || cleanUser.length < 6) {
    return { savedPersonal: null, savedLearningCount: 0 };
  }

  // Skip trivial greetings or pure acknowledgement turns
  if (/^(hi|hello|hey|ok|okay|haan|han|thanks|thank you|bye|नमस्ते|हाँ|ठीक है)[!.\s]*$/i.test(cleanUser)) {
    return { savedPersonal: null, savedLearningCount: 0 };
  }

  if (!ai) {
    return { savedPersonal: null, savedLearningCount: 0 };
  }

  try {
    const smartListeningHint = smartListening
      ? `\nAlso check if the user stumbled, mispronounced a word, had a speech-to-text typo, or self-corrected (e.g. "नहीं, मेरा मतलब था...", "sorry I meant..."). If Suhani corrected/understood a spoken word mistake, write a short Hindi note in "mistake" like: "बोलने में सुधार: '<गलत शब्द>' का मतलब '<सही शब्द>'".`
      : "";

    const prompt = `Analyze this single conversation turn between a user and Suhani.
User said: "${cleanUser}"
Suhani replied: "${cleanReply}"

Extract ONLY genuinely new, durable personal facts or behavioral learnings. If nothing new was revealed, return null for those fields.${smartListeningHint}
Respond strictly as valid JSON with these exact keys:
{
  "newPersonalMemory": string or null,
  "habit": string or null,
  "like": string or null,
  "dislike": string or null,
  "mistake": string or null
}`;

    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const rawText = (response?.text || "").trim();
    if (!rawText) return { savedPersonal: null, savedLearningCount: 0 };

    const parsed = JSON.parse(rawText);
    let savedPersonal = null;
    let savedLearningCount = 0;

    if (typeof parsed.newPersonalMemory === "string" && parsed.newPersonalMemory.trim()) {
      const res = memoryStore.addMemory({
        type: "personalMemories",
        text: parsed.newPersonalMemory.trim(),
      });
      savedPersonal = res.added;
    }

    const learningPairs = [
      ["habits", parsed.habit],
      ["likes", parsed.like],
      ["dislikes", parsed.dislike],
      ["mistakes", parsed.mistake],
    ];

    for (const [type, val] of learningPairs) {
      if (typeof val === "string" && val.trim()) {
        learningStore.addLearning({ type, text: val.trim() });
        savedLearningCount += 1;
      }
    }

    return { savedPersonal, savedLearningCount };
  } catch (err) {
    // Never fail main conversation flow if background summarization has a transient error
    console.warn("Brain post-turn summary notice:", err?.message || err);
    return { savedPersonal: null, savedLearningCount: 0 };
  }
}
