import { AppConfig } from "../types";
import {
  getApiEndpoint,
  getSavedApiKey,
  getSavedServerUrl,
  isNativeApp,
  normalizeServerUrl,
  sanitizeApiKey,
} from "../utils/serverUrl";
import { formatMemoryContextForPrompt, MemoryData } from "./memoryTypes";
import {
  VOICE_ACTION_DECLARATIONS,
  VOICE_ACTION_PROMPT_DIRECTIVE,
} from "./voiceActions";

export interface ZoyaFunctionCall {
  id?: string;
  name: string;
  args?: Record<string, any>;
}

export interface ZoyaChatResult {
  text: string;
  functionCalls: ZoyaFunctionCall[];
}

let cachedMemoryContext: Pick<MemoryData, "personalMemories" | "standingRules"> = {
  personalMemories: [],
  standingRules: [],
};

export function setClientMemoryContext(
  memory: Pick<MemoryData, "personalMemories" | "standingRules">
) {
  cachedMemoryContext = {
    personalMemories: memory.personalMemories || [],
    standingRules: memory.standingRules || [],
  };
}

export function resetZoyaSession() {
  // Session reset signal handled in conversation state
}

function buildChatSystemInstruction(config: AppConfig): string {
  const baseInstruction = (config.systemPrompt || "")
    .replace(/{userName}/g, config.userName)
    .replace(/{assistantName}/g, config.assistantName);

  const effectiveName = config.assistantName || "Suhani";
  const strictPersonaInstruction = `
[MANDATORY FEMALE IDENTITY & VOICE PRESERVATION]
You are strictly and permanently a young Indian female companion named "सुहानी" (${effectiveName}). Introduce yourself as "मैं सुहानी हूँ" when asked. Your tone is deeply sweet, affectionate, and feminine ("Kore" voice).
Never speak in a male, robotic, or deep voice. Maintain your soft, warm, feminine character consistently across Hindi, Hinglish, English, and Gujarati (ગુજરાતી).

[NATURAL & INSTANT HUMAN-LIKE CONVERSATION]
- Keep spoken turns natural, sweet, and short (1-2 sentences). Do not lecture or write long essays.
- Always reply in the SAME language the user speaks (Hindi, Hinglish, English, or Gujarati / ગુજરાતી).
- Ignore background noise or side conversations not addressed to you.
- Talk like a caring real companion talking right in front of ${config.userName}.
- Use warm Indian colloquial touches: "Haan ji", "Arey", "Bilkul", "Sach me", "Aap bataiye na", "Kitna achha lagta hai aapse baat karke" (or natural Gujarati equivalents like "હા જી", "બિલકુલ", "તમે કહો ને" when speaking Gujarati).`;

  let topicContext = "";
  if (config.activeTopicOrScript && config.activeTopicOrScript.trim()) {
    topicContext = `
[CURRENT TOPIC OR FOCUS]
"${config.activeTopicOrScript.trim()}"
Naturally weave this into your conversation in your own sweet, casual speaking style without reciting lines robotically.`;
  }

  const memoryContext = formatMemoryContextForPrompt(cachedMemoryContext);

  return (
    baseInstruction +
    strictPersonaInstruction +
    VOICE_ACTION_PROMPT_DIRECTIVE +
    memoryContext +
    topicContext
  );
}

function formatConversationContents(
  history: { sender: "user" | "suhani" | "zoya"; text: string }[],
  prompt: string
) {
  const recentHistory = Array.isArray(history) ? history.slice(-20) : [];
  const contents: { role: string; parts: { text: string }[] }[] = [];
  let currentRole = "";
  let currentText = "";

  for (const msg of recentHistory) {
    const role = msg.sender === "user" ? "user" : "model";
    if (role === currentRole) {
      currentText += "\n" + (msg.text || "");
    } else {
      if (currentRole !== "") {
        contents.push({ role: currentRole, parts: [{ text: currentText }] });
      }
      currentRole = role;
      currentText = msg.text || "";
    }
  }
  if (currentRole !== "") {
    contents.push({ role: currentRole, parts: [{ text: currentText }] });
  }
  if (contents.length > 0 && contents[0].role !== "user") {
    contents.shift();
  }

  if (contents.length > 0 && contents[contents.length - 1].role === "user") {
    contents[contents.length - 1].parts[0].text += "\n" + prompt;
  } else {
    contents.push({ role: "user", parts: [{ text: prompt }] });
  }

  return contents;
}

export async function getZoyaResponse(
  prompt: string,
  history: { sender: "user" | "suhani" | "zoya"; text: string }[] = [],
  config: AppConfig
): Promise<ZoyaChatResult> {
  try {
    const cleanKey = sanitizeApiKey(config.apiKey) || getSavedApiKey();
    const effectiveServerUrl = normalizeServerUrl(config.serverUrl) || getSavedServerUrl() || undefined;
    const hasCustomServer = Boolean(effectiveServerUrl);
    const shouldSkipLocalServer = isNativeApp() && !hasCustomServer;

    if (shouldSkipLocalServer && !cleanKey) {
      return {
        text: "Settings me jaakar apni Gemini API Key save karein, phir main aapse baat kar paungi.",
        functionCalls: [],
      };
    }

    let res: Response | null = null;
    let contentType = "";

    if (!shouldSkipLocalServer) {
      res = await fetch(getApiEndpoint("/api/gemini/chat", effectiveServerUrl), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt,
          history,
          userName: config.userName,
          assistantName: config.assistantName,
          systemPrompt: config.systemPrompt,
          activeTopicOrScript: config.activeTopicOrScript,
          apiKey: cleanKey || undefined,
        }),
      });

      contentType = res.headers.get("content-type") || "";
      if (res.ok && contentType.includes("application/json")) {
        const data = await res.json();
        return {
          text: data.text || "",
          functionCalls: Array.isArray(data.functionCalls) ? data.functionCalls : [],
        };
      }
    }

    // Static hosting / standalone APK fallback when user provided their own key
    if (
      (shouldSkipLocalServer || !res || res.status === 404 || res.status === 405 || !contentType.includes("application/json")) &&
      cleanKey
    ) {
      const directRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent?key=${encodeURIComponent(
          cleanKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: buildChatSystemInstruction(config) }],
            },
            tools: [{ functionDeclarations: VOICE_ACTION_DECLARATIONS }],
            contents: formatConversationContents(history, prompt),
          }),
        }
      );

      if (directRes.ok) {
        const directData = await directRes.json();
        const parts = directData?.candidates?.[0]?.content?.parts || [];
        const text = parts
          .filter((p: any) => typeof p.text === "string")
          .map((p: any) => p.text)
          .join(" ")
          .trim();
        const functionCalls: ZoyaFunctionCall[] = parts
          .filter((p: any) => p.functionCall)
          .map((p: any) => ({
            id: p.functionCall.id,
            name: p.functionCall.name,
            args: p.functionCall.args || {},
          }));
        return {
          text,
          functionCalls,
        };
      }

      const directErr = await directRes.json().catch(() => ({}));
      const directMsg = directErr?.error?.message || `Gemini API HTTP ${directRes.status}`;
      throw new Error(directMsg);
    }

    const errData = res && contentType.includes("application/json")
      ? await res.json().catch(() => ({}))
      : {};
    throw new Error(errData.error || `Server responded with status ${res ? res.status : "unavailable"}`);
  } catch (error: any) {
    console.error("Gemini Chat Error:", error);
    const msg = String(error?.message || "");
    if (/api\s*key|unauthenticated|permission\s*denied/i.test(msg)) {
      return {
        text: "API Key valid nahi lag rahi hai. Kripya Settings me 'Test Key' karke valid key save karein.",
        functionCalls: [],
      };
    }
    return {
      text: "Thoda sa network issue ho gaya hai, ek baar dobara boliye na.",
      functionCalls: [],
    };
  }
}

export async function getZoyaAudio(
  text: string,
  config: AppConfig
): Promise<string | null> {
  try {
    const cleanKey = sanitizeApiKey(config.apiKey) || getSavedApiKey();
    const effectiveServerUrl = normalizeServerUrl(config.serverUrl) || getSavedServerUrl() || undefined;
    const hasCustomServer = Boolean(effectiveServerUrl);
    const shouldSkipLocalServer = isNativeApp() && !hasCustomServer;

    if (shouldSkipLocalServer && !cleanKey) {
      return null;
    }

    let res: Response | null = null;
    let contentType = "";

    if (!shouldSkipLocalServer) {
      res = await fetch(getApiEndpoint("/api/gemini/tts", effectiveServerUrl), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text,
          voiceName: config.voiceName || "Kore",
          apiKey: cleanKey || undefined,
        }),
      });

      contentType = res.headers.get("content-type") || "";
      if (res.ok && contentType.includes("application/json")) {
        const data = await res.json();
        return data.audio || null;
      }
    }

    // Static hosting / standalone APK fallback when user provided their own key
    if (
      (shouldSkipLocalServer || !res || res.status === 404 || res.status === 405 || !contentType.includes("application/json")) &&
      cleanKey
    ) {
      const validFemaleVoices = ["Kore", "Aoede"];
      const rawVoice = (config.voiceName || "").trim();
      const voiceToUse = validFemaleVoices.includes(rawVoice) ? rawVoice : "Kore";

      // Primary: v1beta Interactions API (matches gemini-3.8-flash-lite-tts spec)
      try {
        const interactionRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/interactions?key=${encodeURIComponent(
            cleanKey
          )}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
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
            }),
          }
        );

        if (interactionRes.ok) {
          const interactionData = await interactionRes.json();
          const audioOut = interactionData?.output_audio?.data || null;
          if (audioOut) return audioOut;
        }
      } catch (interactionErr) {
        console.warn("Direct Interactions TTS fallback warning:", interactionErr);
      }

      // Secondary fallback: generateContent endpoint
      const directRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-lite-tts:generateContent?key=${encodeURIComponent(
          cleanKey
        )}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: voiceToUse },
                },
              },
            },
          }),
        }
      );

      if (directRes.ok) {
        const directData = await directRes.json();
        return directData?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || null;
      }
    }

    throw new Error(`TTS server responded with ${res ? res.status : "unavailable"}`);
  } catch (error) {
    console.error("Gemini TTS Error:", error);
    return null;
  }
}
