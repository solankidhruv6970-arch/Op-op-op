import express from "express";
import type { Request, Response } from "express";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import dotenv from "dotenv";
import {
  GoogleGenAI,
  Modality,
  StartSensitivity,
  EndSensitivity,
  ActivityHandling,
} from "@google/genai";
import type { LiveServerMessage } from "@google/genai";
import {
  VOICE_ACTION_DECLARATIONS,
  VOICE_ACTION_PROMPT_DIRECTIVE,
} from "./src/services/voiceActions.ts";
import {
  VOICE_PURIFICATION_SYSTEM_DIRECTIVE,
  SMART_LISTENING_SYSTEM_DIRECTIVE,
  detectSpeechCorrectionMistake,
} from "./src/services/voicePurificationService.ts";
import { defaultMemoryStore } from "./server/memoryStore.ts";
import { defaultLearningStore } from "./server/learningStore.ts";
import { defaultMemoryAuth } from "./server/memoryAuth.ts";
import { createRateLimitMiddleware } from "./server/rateLimiter.ts";
import {
  buildBrainPrompt,
  summarizeAndSaveTurnInsights,
} from "./server/brain.js";
import {
  runDailyImprovementJob,
  startNightlyImprovementScheduler,
} from "./server/dailyImprovement.ts";
import {
  AutomationResultStatus,
  defaultAutomationStore,
} from "./server/automationStore.ts";
import {
  dispatchAutomationItem,
  startAutomationScheduler,
} from "./server/automationScheduler.ts";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set("trust proxy", 1);

const server = http.createServer(app);
const isDev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: "25mb" }));

function isAllowedAuthOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return false;
  if (
    origin.startsWith("http://localhost") ||
    origin.startsWith("https://localhost") ||
    origin.startsWith("http://127.0.0.1") ||
    origin === "capacitor://localhost"
  ) {
    return true;
  }
  if (host) {
    if (origin === `https://${host}` || origin === `http://${host}`) {
      return true;
    }
  }
  const appUrl = (process.env.APP_URL || "").trim();
  if (appUrl) {
    try {
      const parsed = new URL(appUrl);
      if (origin === parsed.origin) return true;
    } catch {}
  }
  return false;
}

// Origin-safe CORS: never emit wildcard (*) on authenticated /memory, /learning, or /api/memory-auth endpoints
app.use((req, res, next) => {
  const isProtectedPath =
    req.path.startsWith("/memory") ||
    req.path.startsWith("/learning") ||
    req.path.startsWith("/automations") ||
    req.path.startsWith("/api/memory-auth");

  const origin = req.headers.origin;
  const host = req.headers.host;

  if (isProtectedPath) {
    if (isAllowedAuthOrigin(origin, host)) {
      res.setHeader("Access-Control-Allow-Origin", origin!);
      res.setHeader("Vary", "Origin");
    }
  } else {
    res.setHeader("Access-Control-Allow-Origin", "*");
  }

  res.setHeader("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type,Authorization,X-Requested-With,Cache-Control,Pragma"
  );
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});

const memoryRateLimiter = createRateLimitMiddleware({
  windowMs: 60_000,
  maxRequests: 60,
  message: "Too many memory requests. Please wait a minute.",
});

const authRateLimiter = createRateLimitMiddleware({
  windowMs: 60_000,
  maxRequests: 15,
  message: "Too many authentication attempts. Please wait a minute.",
});

const geminiRateLimiter = createRateLimitMiddleware({
  windowMs: 60_000,
  maxRequests: 60,
  message: "Too many AI requests. Please slow down.",
});

const requireBasicAuth = defaultMemoryAuth.createMiddleware();

// Helper to instantiate server-side GoogleGenAI client with standard User-Agent header
function getGeminiClient(customKey?: string): GoogleGenAI {
  const apiKey = (customKey || process.env.GEMINI_API_KEY || "").trim();
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// Live API (BidiGenerateContent) requires v1beta on @google/genai >= 3.0.0
function getGeminiLiveClient(customKey?: string): GoogleGenAI {
  const apiKey = (customKey || process.env.GEMINI_API_KEY || "").trim();
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// TTS and beta audio models require v1beta on @google/genai >= 3.0.0
function getGeminiBetaClient(customKey?: string): GoogleGenAI {
  const apiKey = (customKey || process.env.GEMINI_API_KEY || "").trim();
  return new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

// Track active Live sessions and Automation WebSocket clients
const activeLiveSessions = new Set<any>();
const activeClientSockets = new Set<WebSocket>();

function broadcastAutomationEventToClients(payload: Record<string, any>): boolean {
  let sentCount = 0;
  const serialized = JSON.stringify(payload);
  for (const sock of activeClientSockets) {
    if (sock.readyState === WebSocket.OPEN) {
      try {
        sock.send(serialized);
        sentCount++;
      } catch {}
    }
  }
  return sentCount > 0;
}

function notifyLiveSessionsOfMemoryUpdate(summaryText: string) {
  for (const session of activeLiveSessions) {
    try {
      session.sendRealtimeInput({
        text: `[SYSTEM MEMORY UPDATE: ${summaryText}]`,
      });
    } catch {}
  }
}

// Health check endpoint so client knows full-stack server + Live WS bridge is active
app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    ok: true,
    mode: "server",
    liveWs: true,
    hasServerKey: Boolean((process.env.GEMINI_API_KEY || "").trim()),
  });
});

// -------------------------------------------------------------
// Memory Basic Auth Setup & Status Endpoints
// -------------------------------------------------------------
app.get("/api/memory-auth/status", authRateLimiter, (_req: Request, res: Response) => {
  res.json(defaultMemoryAuth.getStatus());
});

app.post("/api/memory-auth/claim", authRateLimiter, (req: Request, res: Response) => {
  const { username, password } = req.body || {};
  const result = defaultMemoryAuth.claimCredentials(username, password);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.status(201).json({ ok: true, status: defaultMemoryAuth.getStatus() });
});

// -------------------------------------------------------------
// Memory REST APIs (Protected by Rate Limit + Basic Auth)
// -------------------------------------------------------------
app.get("/memory", memoryRateLimiter, requireBasicAuth, (_req: Request, res: Response) => {
  res.json(defaultMemoryStore.getMemory());
});

app.post("/memory/add", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const type = body.type;

    if (type === "personalMemories" || type === "personal") {
      const text = typeof body.text === "string" ? body.text : body.content;
      const result = defaultMemoryStore.addMemory({ type: "personalMemories", text });
      notifyLiveSessionsOfMemoryUpdate(`New personal memory saved: "${(text || "").trim()}"`);
      res.status(201).json(result);
      return;
    }

    if (type === "standingRules" || type === "rule") {
      const rule = typeof body.rule === "string" ? body.rule : body.text;
      const result = defaultMemoryStore.addMemory({ type: "standingRules", rule });
      notifyLiveSessionsOfMemoryUpdate(`New standing rule added — follow strictly: "${(rule || "").trim()}"`);
      res.status(201).json(result);
      return;
    }

    if (type === "taskMemory" || type === "task") {
      const text = typeof body.text === "string" ? body.text : body.content;
      const result = defaultMemoryStore.addMemory({ type: "taskMemory", text });
      res.status(201).json(result);
      return;
    }

    if (type === "chatHistory" || type === "chat") {
      const text = typeof body.text === "string" ? body.text : body.content;
      const sender = body.sender === "suhani" || body.sender === "zoya" ? "suhani" : "user";
      const result = defaultMemoryStore.addMemory({ type: "chatHistory", sender, text });
      res.status(201).json(result);
      return;
    }

    res.status(400).json({ error: "Invalid memory type. Use personalMemories, standingRules, taskMemory, or chatHistory." });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Failed to add memory item" });
  }
});

app.post("/memory/remove-rule", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  const query = typeof req.body?.query === "string" ? req.body.query : "";
  const result = defaultMemoryStore.removeStandingRuleByQuery(query);
  if (result.removedRules.length > 0) {
    notifyLiveSessionsOfMemoryUpdate(
      `Standing rule(s) removed: ${result.removedRules.map((r) => r.rule).join("; ")}. Stop following them.`
    );
  }
  res.json(result);
});

app.delete("/memory/all", memoryRateLimiter, requireBasicAuth, (_req: Request, res: Response) => {
  const memory = defaultMemoryStore.deleteAll();
  notifyLiveSessionsOfMemoryUpdate("All personal memories, standing rules, tasks, and chat history were deleted.");
  res.json({ cleared: true, memory });
});

app.delete("/memory/chat", memoryRateLimiter, requireBasicAuth, (_req: Request, res: Response) => {
  const memory = defaultMemoryStore.clearChatHistory();
  res.json({ cleared: true, memory });
});

app.delete("/memory/:id", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const result = defaultMemoryStore.deleteById(idParam);
  if (!result.deleted) {
    res.status(404).json({ error: "Memory item not found", memory: result.memory });
    return;
  }
  res.json(result);
});

// -------------------------------------------------------------
// Learning REST APIs (Protected by Rate Limit + Basic Auth)
// -------------------------------------------------------------
app.get("/learning", memoryRateLimiter, requireBasicAuth, (_req: Request, res: Response) => {
  res.json(defaultLearningStore.getLearning());
});

app.post("/learning/add", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const type = body.type;

    if (type === "gamingSkill") {
      const result = defaultLearningStore.addLearning({
        type: "gamingSkill",
        gameName: body.gameName,
        score: body.score,
        observations: body.observations,
        strategy: body.strategy,
        status: body.status,
      });
      res.status(201).json(result);
      return;
    }

    if (type === "habits" || type === "likes" || type === "dislikes" || type === "mistakes") {
      const result = defaultLearningStore.addLearning({
        type,
        text: body.text,
      });
      res.status(201).json(result);
      return;
    }

    res.status(400).json({ error: "Invalid learning type." });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Failed to save learning item" });
  }
});

app.post("/learning/daily-improve", memoryRateLimiter, requireBasicAuth, async (_req: Request, res: Response) => {
  const serverKey = (process.env.GEMINI_API_KEY || "").trim();
  const ai = serverKey ? getGeminiClient(serverKey) : null;
  const result = await runDailyImprovementJob({
    ai,
    memoryStore: defaultMemoryStore,
    learningStore: defaultLearningStore,
    force: true,
  });
  res.json({
    ...result,
    learning: defaultLearningStore.getLearning(),
  });
});

app.delete("/learning/:id", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const result = defaultLearningStore.deleteById(idParam);
  if (!result.deleted) {
    res.status(404).json({ error: "Learning item not found", learning: result.learning });
    return;
  }
  res.json(result);
});

// -------------------------------------------------------------
// Automation REST APIs (Protected by Rate Limit + Basic Auth)
// -------------------------------------------------------------
app.get("/automations", memoryRateLimiter, requireBasicAuth, (_req: Request, res: Response) => {
  res.json({ automations: defaultAutomationStore.getAutomations() });
});

app.post("/automations/add", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const result = defaultAutomationStore.addAutomation({
      title: body.title,
      type: body.type,
      message: body.message,
      actionText: body.actionText,
      time: body.time,
      schedule: body.schedule,
      enabled: body.enabled,
    });
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || "Failed to add automation" });
  }
});

app.post("/automations/:id/toggle", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const enabled = typeof req.body?.enabled === "boolean" ? req.body.enabled : undefined;
  const result = defaultAutomationStore.toggleAutomation(idParam, enabled);
  if (!result.updated) {
    res.status(404).json({ error: "Automation not found", automations: result.automations });
    return;
  }
  res.json(result);
});

app.post("/automations/:id/result", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const status = req.body?.status as AutomationResultStatus;
  const details = typeof req.body?.details === "string" ? req.body.details : "";
  const result = defaultAutomationStore.recordRunResult(idParam, status, details);
  if (!result.updated) {
    res.status(404).json({ error: "Automation not found", automations: result.automations });
    return;
  }
  res.json(result);
});

app.post("/automations/:id/run-now", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const item = defaultAutomationStore.getAutomations().find((a) => a.id === idParam);
  if (!item) {
    res.status(404).json({ error: "Automation not found" });
    return;
  }
  const outcome = dispatchAutomationItem(
    item,
    defaultAutomationStore,
    broadcastAutomationEventToClients
  );
  res.json({
    ...outcome,
    automations: defaultAutomationStore.getAutomations(),
  });
});

app.delete("/automations/:id", memoryRateLimiter, requireBasicAuth, (req: Request, res: Response) => {
  const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const result = defaultAutomationStore.deleteAutomation(idParam);
  if (!result.deleted) {
    res.status(404).json({ error: "Automation not found", automations: result.automations });
    return;
  }
  res.json(result);
});

// -------------------------------------------------------------
// REST Endpoint: Text Generation / Chat (Brain-powered)
// -------------------------------------------------------------
app.post("/api/gemini/chat", geminiRateLimiter, async (req: Request, res: Response) => {
  try {
    const {
      prompt,
      history = [],
      userName = "Ashwani",
      assistantName = "Suhani",
      systemPrompt = "",
      activeTopicOrScript = "",
      apiKey,
    } = req.body;

    if (!prompt || typeof prompt !== "string") {
      res.status(400).json({ error: "Missing prompt parameter" });
      return;
    }

    const effectiveKey = (apiKey || process.env.GEMINI_API_KEY || "").trim();
    if (!effectiveKey) {
      res.status(500).json({
        error: "Server Gemini API key is not configured. Please set GEMINI_API_KEY in the server environment.",
      });
      return;
    }

    const ai = getGeminiClient(effectiveKey);

    // Format chat history
    const recentHistory = Array.isArray(history) ? history.slice(-20) : [];
    const formattedHistory: any[] = [];
    let currentRole = "";
    let currentText = "";

    for (const msg of recentHistory) {
      const role = msg.sender === "user" ? "user" : "model";
      if (role === currentRole) {
        currentText += "\n" + (msg.text || "");
      } else {
        if (currentRole !== "") {
          formattedHistory.push({ role: currentRole, parts: [{ text: currentText }] });
        }
        currentRole = role;
        currentText = msg.text || "";
      }
    }
    if (currentRole !== "") {
      formattedHistory.push({ role: currentRole, parts: [{ text: currentText }] });
    }
    if (formattedHistory.length > 0 && formattedHistory[0].role !== "user") {
      formattedHistory.shift();
    }

    // Brain Module (Part A): pick relevant memories, standing rules, active tasks, and learnings
    const memorySnapshot = defaultMemoryStore.getMemory();
    const learningSnapshot = defaultLearningStore.getLearning();
    const brainResult = buildBrainPrompt({
      userMessage: prompt,
      userName,
      assistantName,
      baseSystemPrompt: systemPrompt,
      memory: memorySnapshot,
      learning: learningSnapshot,
    });

    const strictPersonaInstruction = `
[MANDATORY FEMALE IDENTITY & VOICE PRESERVATION]
You are strictly and permanently a young Indian female companion named "सुहानी" (${assistantName}). Introduce yourself as "मैं सुहानी हूँ" when asked. Your tone is deeply sweet, affectionate, and feminine ("Kore" voice).
Never speak in a male, robotic, or deep voice. Maintain your soft, warm, feminine character consistently across Hindi, Hinglish, English, and Gujarati (ગુજરાતી). Reply in the same language the user uses.`;

    let topicContext = "";
    if (activeTopicOrScript && activeTopicOrScript.trim()) {
      topicContext = `
[CURRENT TOPIC OR FOCUS]
"${activeTopicOrScript.trim()}"
Naturally weave this into your conversation in your own sweet, casual speaking style without reciting lines robotically.`;
    }

    const chatSession = ai.chats.create({
      model: "gemini-4-hydrogen",
      config: {
        systemInstruction:
          brainResult.systemInstruction +
          "\n\n" +
          strictPersonaInstruction +
          VOICE_ACTION_PROMPT_DIRECTIVE +
          topicContext,
        tools: [{ functionDeclarations: VOICE_ACTION_DECLARATIONS as any }],
      },
      history: formattedHistory,
    });

    const response = await chatSession.sendMessage({ message: prompt });
    const replyText = response.text || "";

    // Save single unified chatHistory turn on server
    try {
      defaultMemoryStore.addMemory({ type: "chatHistory", sender: "user", text: prompt });
      if (replyText.trim()) {
        defaultMemoryStore.addMemory({ type: "chatHistory", sender: "suhani", text: replyText.trim() });
      }
    } catch {}

    // Background post-turn summary: automatically extract new personal facts/learnings
    if (replyText.trim()) {
      summarizeAndSaveTurnInsights({
        ai,
        userMessage: prompt,
        assistantReply: replyText.trim(),
        memoryStore: defaultMemoryStore,
        learningStore: defaultLearningStore,
      }).catch(() => {});
    }

    res.json({
      text: replyText,
      functionCalls: response.functionCalls || [],
    });
  } catch (error: any) {
    console.error("Server /api/gemini/chat error:", error);
    res.status(500).json({
      error: error?.message || "Failed to generate companion response",
      text: "Thoda sa network issue ho gaya hai, ek baar dobara boliye na.",
    });
  }
});

// -------------------------------------------------------------
// REST Endpoint: Streaming Chat (Server-Sent Events)
// -------------------------------------------------------------
app.post("/api/gemini/chat-stream", geminiRateLimiter, async (req: Request, res: Response) => {
  try {
    const {
      prompt,
      userName = "Ashwani",
      assistantName = "Suhani",
      systemPrompt = "",
      apiKey,
    } = req.body;

    const effectiveKey = (apiKey || process.env.GEMINI_API_KEY || "").trim();
    if (!effectiveKey) {
      res.status(500).json({ error: "GEMINI_API_KEY missing on server" });
      return;
    }

    const ai = getGeminiClient(effectiveKey);
    const brainResult = buildBrainPrompt({
      userMessage: typeof prompt === "string" ? prompt : "",
      userName,
      assistantName,
      baseSystemPrompt: systemPrompt,
      memory: defaultMemoryStore.getMemory(),
      learning: defaultLearningStore.getLearning(),
    });

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    const stream = await ai.models.generateContentStream({
      model: "gemini-4-hydrogen",
      contents: prompt,
      config: {
        systemInstruction: brainResult.systemInstruction,
      },
    });

    for await (const chunk of stream) {
      const text = chunk.text || "";
      if (text) {
        res.write(`data: ${JSON.stringify({ text })}\n\n`);
      }
    }
    res.write("data: [DONE]\n\n");
    res.end();
  } catch (error: any) {
    console.error("Server /api/gemini/chat-stream error:", error);
    if (!res.headersSent) {
      res.status(500).json({ error: error?.message || "Stream failed" });
    } else {
      res.write(`data: ${JSON.stringify({ error: error?.message || "Stream interrupted" })}\n\n`);
      res.end();
    }
  }
});

// -------------------------------------------------------------
// REST Endpoint: Text-to-Speech (TTS)
// -------------------------------------------------------------
app.post("/api/gemini/tts", geminiRateLimiter, async (req: Request, res: Response) => {
  try {
    const { text, voiceName = "Kore", apiKey } = req.body;

    if (!text || typeof text !== "string") {
      res.status(400).json({ error: "Missing text for TTS" });
      return;
    }

    const effectiveKey = (apiKey || process.env.GEMINI_API_KEY || "").trim();
    if (!effectiveKey) {
      res.status(500).json({ error: "GEMINI_API_KEY missing on server" });
      return;
    }

    const audioAi = getGeminiBetaClient(effectiveKey);
    const validFemaleVoices = ["Kore", "Aoede"];
    const voiceToUse = validFemaleVoices.includes(voiceName) ? voiceName : "Kore";

    const interaction = await audioAi.interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: text,
      response_format: {
        type: "audio",
        mime_type: "audio/l16",
        sample_rate: 24000,
      },
      generation_config: {
        speech_config: [{ voice: voiceToUse }],
      },
      store: false,
    });

    const audioData = interaction.output_audio?.data || null;
    res.json({ audio: audioData });
  } catch (error: any) {
    console.error("Server /api/gemini/tts error:", error);
    res.status(500).json({ error: error?.message || "TTS generation failed" });
  }
});

// -------------------------------------------------------------
// WebSocket Server: Gemini Live API Bridge (`/api/live-ws`)
// -------------------------------------------------------------
const wss = new WebSocketServer({ noServer: true });
const automationWss = new WebSocketServer({ noServer: true });

function handleAutomationResultWsMessage(msg: any) {
  if (msg?.type !== "automation_action_result" || !msg.id) return;
  const validStatus: AutomationResultStatus =
    msg.status === "सफल" || msg.status === "असफल" || msg.status === "रोका गया"
      ? msg.status
      : "असफल";
  defaultAutomationStore.recordRunResult(
    String(msg.id),
    validStatus,
    typeof msg.details === "string" ? msg.details : ""
  );
}

automationWss.on("connection", (ws: WebSocket) => {
  activeClientSockets.add(ws);
  ws.on("message", (raw) => {
    try {
      const msg = JSON.parse(raw.toString());
      if (msg?.type === "automation_action_result") {
        handleAutomationResultWsMessage(msg);
      } else if (msg?.type === "ping") {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "pong" }));
        }
      }
    } catch {}
  });
  const keepalive = setInterval(() => {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.ping();
      } catch {}
    } else {
      clearInterval(keepalive);
    }
  }, 25000);
  ws.on("close", () => {
    clearInterval(keepalive);
    activeClientSockets.delete(ws);
  });
  ws.on("error", () => {
    clearInterval(keepalive);
    activeClientSockets.delete(ws);
  });
});

wss.on("connection", (clientWs: WebSocket) => {
  activeClientSockets.add(clientWs);
  let liveSession: any = null;
  let isClosed = false;
  let effectiveKeyForSummary = "";
  let smartListeningEnabled = true;
  let pendingUserTurn = "";
  let pendingZoyaTurn = "";

  const liveKeepalive = setInterval(() => {
    if (clientWs.readyState === WebSocket.OPEN) {
      try {
        clientWs.ping();
      } catch {}
    } else {
      clearInterval(liveKeepalive);
    }
  }, 25000);

  const cleanupSession = () => {
    isClosed = true;
    clearInterval(liveKeepalive);
    activeClientSockets.delete(clientWs);
    if (liveSession) {
      activeLiveSessions.delete(liveSession);
      try {
        liveSession.close();
      } catch {}
      liveSession = null;
    }
  };

  clientWs.on("message", async (rawMessage) => {
    try {
      const msg = JSON.parse(rawMessage.toString());

      if (msg.type === "ping") {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(JSON.stringify({ type: "pong" }));
        }
        return;
      }

      if (msg.type === "automation_action_result") {
        handleAutomationResultWsMessage(msg);
        return;
      }

      if (msg.type === "setup") {
        if (liveSession) {
          activeLiveSessions.delete(liveSession);
          try {
            liveSession.close();
          } catch {}
          liveSession = null;
        }

        const config = msg.config || {};
        const effectiveKey = (config.apiKey || process.env.GEMINI_API_KEY || "").trim();
        effectiveKeyForSummary = effectiveKey;

        if (!effectiveKey) {
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(
              JSON.stringify({
                type: "error",
                message:
                  "Gemini API Key missing on server. Please configure GEMINI_API_KEY in the server secrets/environment.",
                code: 1007,
                isFatal: true,
              })
            );
          }
          return;
        }

        const ai = getGeminiLiveClient(effectiveKey);
        const summaryAi = getGeminiClient(effectiveKey);

        const memorySnapshot = defaultMemoryStore.getMemory();
        const learningSnapshot = defaultLearningStore.getLearning();
        const brainResult = buildBrainPrompt({
          userMessage: config.activeTopicOrScript || "start conversation",
          userName: config.userName || "Ashwani",
          assistantName: config.assistantName || "Suhani",
          baseSystemPrompt: config.systemPrompt || "",
          memory: memorySnapshot,
          learning: learningSnapshot,
        });

        const strictFemaleAndInstantDirective = `
[MANDATORY FEMALE IDENTITY & VOICE PRESERVATION]
1. VOCAL GENDER: You are strictly a young Indian female companion named "सुहानी" (${config.assistantName || "Suhani"}). Always introduce yourself as "मैं सुहानी हूँ". Your voice is ultra-sweet, gentle, feminine, and heartwarming ("Kore" tone).
2. UNDER NO CIRCUMSTANCES should you EVER speak in a male, deep, low-pitch, or robotic voice, regardless of language.
3. Keep your speaking pitch, softness, and feminine warmth 100% consistent across Hindi, Hinglish, English, and Gujarati (ગુજરાતી). Always reply in the user's active language.

[LIGHTNING FAST DIRECT HUMAN RESPONSE]
1. ZERO HESITATION: Respond immediately without thinking or pausing.
2. SHORT, SWEET & CONVERSATIONAL: Keep your spoken replies brief and lively (1 to 2 short sentences per turn). Real humans converse dynamically.`;

        let topicContext = "";
        if (config.activeTopicOrScript && config.activeTopicOrScript.trim()) {
          topicContext = `
[ACTIVE FOCUS]
"${config.activeTopicOrScript.trim()}"
Weave naturally into your thoughts in your own sweet, casual speaking style.`;
        }

        const validFemaleVoices = ["Kore", "Aoede"];
        const rawVoice = (config.voiceName || "").trim();
        const voiceToUse = validFemaleVoices.includes(rawVoice) ? rawVoice : "Kore";
        const vpEnabled = config?.voicePurification?.enabled !== false;
        const smartListening = config?.voicePurification?.smartListening !== false;
        smartListeningEnabled = smartListening;

        try {
          liveSession = await ai.live.connect({
            model: "gemini-4-live",
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceToUse } },
              },
              systemInstruction:
                brainResult.systemInstruction +
                "\n\n" +
                strictFemaleAndInstantDirective +
                (vpEnabled ? VOICE_PURIFICATION_SYSTEM_DIRECTIVE : "") +
                (smartListening ? SMART_LISTENING_SYSTEM_DIRECTIVE : "") +
                VOICE_ACTION_PROMPT_DIRECTIVE +
                topicContext,
              tools: [{ functionDeclarations: VOICE_ACTION_DECLARATIONS as any }],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              realtimeInputConfig: {
                automaticActivityDetection: {
                  disabled: false,
                  startOfSpeechSensitivity: vpEnabled
                    ? StartSensitivity.START_SENSITIVITY_LOW
                    : StartSensitivity.START_SENSITIVITY_HIGH,
                  endOfSpeechSensitivity: vpEnabled
                    ? EndSensitivity.END_SENSITIVITY_LOW
                    : EndSensitivity.END_SENSITIVITY_HIGH,
                  silenceDurationMs: vpEnabled ? 550 : 280,
                  prefixPaddingMs: vpEnabled ? 280 : 100,
                },
                activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
              },
            },
            callbacks: {
              onopen: () => {
                if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
                  activeLiveSessions.add(liveSession);
                  clientWs.send(JSON.stringify({ type: "connected", voice: voiceToUse }));
                }
              },
              onmessage: (serverMessage: LiveServerMessage) => {
                if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;

                // 1. Voice activity events
                if (serverMessage.voiceActivity?.voiceActivityType === "ACTIVITY_START") {
                  clientWs.send(JSON.stringify({ type: "vad", activity: "start" }));
                } else if (serverMessage.voiceActivity?.voiceActivityType === "ACTIVITY_END") {
                  clientWs.send(JSON.stringify({ type: "vad", activity: "end" }));
                }

                // 2. Audio chunks
                const parts = serverMessage.serverContent?.modelTurn?.parts || [];
                for (const part of parts) {
                  if (part.inlineData?.data) {
                    clientWs.send(JSON.stringify({ type: "audio", data: part.inlineData.data }));
                  }
                }

                // 3. Interruption (Barge-in)
                if (serverMessage.serverContent?.interrupted) {
                  clientWs.send(JSON.stringify({ type: "interrupted" }));
                }

                // 4. Transcriptions
                const companionText =
                  serverMessage.serverContent?.outputTranscription?.text ||
                  serverMessage.serverContent?.modelTurn?.parts?.find((p) => p.text)?.text;
                if (companionText && companionText.trim()) {
                  pendingZoyaTurn = `${pendingZoyaTurn} ${companionText.trim()}`.trim();
                  clientWs.send(
                    JSON.stringify({ type: "transcript", role: "suhani", text: companionText.trim() })
                  );
                }

                // Keep inputAudioTranscription strictly INTERNAL (not displayed on screen)
                // so Suhani accurately tracks self-corrections & logs spoken mistakes to Learning.
                const userTranscription = serverMessage.serverContent?.inputTranscription?.text;
                if (userTranscription && userTranscription.trim()) {
                  pendingUserTurn = `${pendingUserTurn} ${userTranscription.trim()}`.trim();
                }

                // 5. Turn Complete -> persist turn to chatHistory + background post-turn summary
                if (serverMessage.serverContent?.turnComplete) {
                  clientWs.send(JSON.stringify({ type: "turnComplete" }));
                  const uTurn = pendingUserTurn.trim();
                  const zTurn = pendingZoyaTurn.trim();
                  pendingUserTurn = "";
                  pendingZoyaTurn = "";

                  if (uTurn) {
                    try {
                      defaultMemoryStore.addMemory({ type: "chatHistory", sender: "user", text: uTurn });
                    } catch {}
                    if (smartListeningEnabled) {
                      const detectedMistake = detectSpeechCorrectionMistake(uTurn);
                      if (detectedMistake) {
                        try {
                          defaultLearningStore.addLearning({
                            type: "mistakes",
                            text: detectedMistake,
                          });
                        } catch {}
                      }
                    }
                  }
                  if (zTurn) {
                    try {
                      defaultMemoryStore.addMemory({ type: "chatHistory", sender: "suhani", text: zTurn });
                    } catch {}
                  }
                  if (uTurn && zTurn && effectiveKeyForSummary) {
                    summarizeAndSaveTurnInsights({
                      ai: summaryAi,
                      userMessage: uTurn,
                      assistantReply: zTurn,
                      memoryStore: defaultMemoryStore,
                      learningStore: defaultLearningStore,
                      smartListening: smartListeningEnabled,
                    }).catch(() => {});
                  }
                }

                // 6. Function / Tool Calls
                const functionCalls = serverMessage.toolCall?.functionCalls;
                if (functionCalls && functionCalls.length > 0) {
                  clientWs.send(
                    JSON.stringify({
                      type: "toolCall",
                      functionCalls,
                    })
                  );
                }

                // 7. Tool Call Cancellation
                const cancelledIds = serverMessage.toolCallCancellation?.ids;
                if (cancelledIds && cancelledIds.length > 0) {
                  clientWs.send(
                    JSON.stringify({
                      type: "toolCallCancellation",
                      ids: cancelledIds,
                    })
                  );
                }
              },
              onclose: (event: any) => {
                if (liveSession) activeLiveSessions.delete(liveSession);
                if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
                  clientWs.send(
                    JSON.stringify({
                      type: "close",
                      reason: event?.reason || "",
                      code: event?.code,
                    })
                  );
                }
              },
              onerror: (err: any) => {
                if (!isClosed && clientWs.readyState === WebSocket.OPEN) {
                  clientWs.send(
                    JSON.stringify({
                      type: "error",
                      message: err?.message || "Live API error",
                      code: (err as any)?.code,
                    })
                  );
                }
              },
            },
          });
        } catch (connErr: any) {
          console.error("Live session connect error:", connErr);
          if (clientWs.readyState === WebSocket.OPEN) {
            clientWs.send(
              JSON.stringify({
                type: "error",
                message: connErr?.message || "Live connection failed",
                code: connErr?.code,
              })
            );
          }
        }
      } else if (msg.type === "audio") {
        if (liveSession && msg.data) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" },
          });
        }
      } else if (msg.type === "text") {
        if (liveSession && msg.text) {
          pendingUserTurn = `${pendingUserTurn} ${msg.text}`.trim();
          liveSession.sendRealtimeInput({ text: msg.text });
        }
      } else if (msg.type === "updateTopic") {
        if (liveSession && msg.topic) {
          liveSession.sendRealtimeInput({
            text: `[SYSTEM: Active topic or focus updated to: "${msg.topic}". Weave naturally into conversation in your own sweet, casual speaking style.]`,
          });
        }
      } else if (msg.type === "toolResponse") {
        if (liveSession && Array.isArray(msg.functionResponses)) {
          try {
            liveSession.sendToolResponse({
              functionResponses: msg.functionResponses,
            });
          } catch (toolRespErr) {
            console.warn("Live sendToolResponse warning:", toolRespErr);
          }
        }
      }
    } catch (parseError) {
      console.warn("WebSocket incoming message parse warning:", parseError);
    }
  });

  clientWs.on("close", () => {
    cleanupSession();
  });

  clientWs.on("error", (err) => {
    console.error("Client WebSocket error:", err);
    cleanupSession();
  });
});

// Route WebSocket upgrades for Live API and Automation events
server.on("upgrade", (request, socket, head) => {
  socket.on("error", (err) => {
    console.warn("WebSocket upgrade socket error:", err?.message || err);
  });

  let pathname = "";
  try {
    const rawHost = String(request.headers["x-forwarded-host"] || request.headers.host || "localhost")
      .split(",")[0]
      .trim();
    const parsedUrl = new URL(request.url || "", `http://${rawHost || "localhost"}`);
    pathname = parsedUrl.pathname.replace(/\/+$/, "") || "/";
  } catch (urlErr: any) {
    console.warn("WebSocket upgrade URL parse warning:", urlErr?.message || urlErr);
    socket.destroy();
    return;
  }

  if (pathname === "/api/live-ws") {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit("connection", ws, request);
    });
  } else if (pathname === "/api/automation-ws") {
    automationWss.handleUpgrade(request, socket, head, (ws) => {
      automationWss.emit("connection", ws, request);
    });
  }
});

// -------------------------------------------------------------
// Vite Dev Middlewares (Dev) vs Static Assets (Production)
// -------------------------------------------------------------
async function setupServer() {
  if (isDev) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (req: Request, res: Response) => {
      if (
        req.path.startsWith("/api/") ||
        req.path.startsWith("/memory") ||
        req.path.startsWith("/learning") ||
        req.path.startsWith("/automations")
      ) {
        res.status(404).json({ error: "API route not found" });
        return;
      }
      res.sendFile(path.resolve(distPath, "index.html"));
    });
  }

  // Start nightly self-improvement scheduler
  startNightlyImprovementScheduler({
    getAi: () => {
      const k = (process.env.GEMINI_API_KEY || "").trim();
      return k ? getGeminiClient(k) : null;
    },
    memoryStore: defaultMemoryStore,
    learningStore: defaultLearningStore,
  });

  // Start Automation scheduler (dispatches reminder, message, and action events)
  startAutomationScheduler({
    store: defaultAutomationStore,
    dispatchToClient: broadcastAutomationEventToClients,
  });

  server.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on port ${port} (mode: ${isDev ? "development" : "production"})`);
  });
}

setupServer().catch((err) => {
  console.error("Failed to start full-stack server:", err);
  process.exit(1);
});
