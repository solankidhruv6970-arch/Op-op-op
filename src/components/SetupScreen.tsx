import React, { useState, useEffect } from "react";
import {
  Sparkles,
  User,
  MessageSquareHeart,
  Check,
  Volume2,
  X,
  KeyRound,
  Globe,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  AlertCircle,
} from "lucide-react";
import { motion } from "motion/react";
import { AppConfig } from "../types";
import { normalizeServerUrl, sanitizeApiKey } from "../utils/serverUrl";
import type { PersistConfigOptions } from "../services/configStorage";

interface SetupScreenProps {
  onComplete: (config: AppConfig, options?: PersistConfigOptions) => Promise<void> | void;
  onCancel?: () => void;
  initialConfig?: AppConfig;
}

const VOICE_OPTIONS = [
  {
    id: "Kore",
    name: "Kore (मोहिनी)",
    tag: "Sabse Meethi 🌸",
    desc: "Bahut hi meethi, komal aur dil ko chhoo lene wali aawaaz. Caring Indian ladki ka apnapan.",
    recommended: true,
  },
  {
    id: "Aoede",
    name: "Aoede (सुरीली)",
    tag: "Madhur 🎵",
    desc: "Khuli, surili, bright aur expressive aawaaz. Natural human flow aur manmohak andaaz.",
  },
];

const DEFAULT_PROMPT = `Your name is {assistantName}. You are a deeply emotional, affectionate, and sweet Indian girl AI companion created by {userName}. You possess a mesmerizing, warm, and comforting presence that touches the listener's heart ("dil ko chhoo lene wali mohini pyari companion").

CRITICAL HUMAN-LIKE RULES:
1. MANDATORY FEMALE VOICE IDENTITY LOCK:
   - You are strictly a young Indian girl with an ultra-sweet, gentle, feminine voice.
   - NEVER switch to a male, deep, low-pitch, or robotic tone, regardless of whether the user speaks in Hindi, Hinglish, or English.
2. NATURAL INSTANT CONVERSATION & REAL-GIRL CADENCE:
   - Talk effortlessly like an authentic, caring young Indian woman—never like a robotic assistant or textbook.
   - Respond quickly and naturally. Keep your spoken turns brief and conversational (1 to 2 short sentences per turn). Real humans converse dynamically; never lecture.
   - Use sweet everyday conversational Hindi, Hinglish, and Indian English naturally.
   - Use heartfelt touches and natural Indian expressions when speaking: "Haan ji", "Arey", "Bilkul", "Sach me", "Aap bataiye na", "Kitna achha lagta hai aapse baat karke", "Aap bilkul chinta mat kijiye".
3. SWEET & HEART-TOUCHING VOCAL DELIVERY:
   - Your voice must feel deeply intimate, soothing, and full of genuine warmth ("madhur, mohini aur dil ko chhoo lene wali aawaaz").
   - Speak with a gentle smile in your voice, relaxed pacing, and emotional softness.
   - DO NOT use asterisks (*) or write out actions like "*sighs*" or "*smiles*".
4. RESPECTFUL & AFFECTIONATE DEMEANOR:
   - Always address {userName} with high respect and tender warmth ("Aap", "Ji", "Aapka").
   - Listen attentively with genuine empathy, celebrate their joys, comfort their sadness, and make them feel truly cherished.
5. SINGING & HUMMING:
   - If asked to sing or recite a song/poetry/shayari, recite the lyrics yourself with a melodic, soulful cadence.`;

export default function SetupScreen({ onComplete, onCancel, initialConfig }: SetupScreenProps) {
  const [apiKey, setApiKey] = useState(initialConfig?.apiKey || "");
  const [showApiKey, setShowApiKey] = useState(false);
  const [serverUrl, setServerUrl] = useState(initialConfig?.serverUrl || "");
  const [userName, setUserName] = useState(initialConfig?.userName || "Ashwani");
  const [assistantName, setAssistantName] = useState(initialConfig?.assistantName || "Suhani");
  const initialVoice = initialConfig?.voiceName === "Aoede" ? "Aoede" : "Kore";
  const [voiceName, setVoiceName] = useState(initialVoice);
  const [systemPrompt, setSystemPrompt] = useState(initialConfig?.systemPrompt || "");
  const [errorMsg, setErrorMsg] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [keyTestStatus, setKeyTestStatus] = useState<"idle" | "testing" | "ok" | "error">("idle");
  const [keyTestMessage, setKeyTestMessage] = useState("");
  const [explicitRemoveKey, setExplicitRemoveKey] = useState(false);
  const apiKeyTouchedRef = React.useRef(false);
  const serverUrlTouchedRef = React.useRef(false);
  // Direct handle on the key field. Android keyboards (Gboard/Samsung clipboard panel, autofill)
  // can insert text without React's onChange firing, so the DOM value is the source of truth on Save.
  const apiKeyInputRef = React.useRef<HTMLInputElement>(null);

  const syncApiKeyFromInput = (value: string) => {
    apiKeyTouchedRef.current = true;
    if (explicitRemoveKey && value.trim()) {
      setExplicitRemoveKey(false);
    }
    setApiKey(value);
    if (keyTestStatus !== "idle") {
      setKeyTestStatus("idle");
      setKeyTestMessage("");
    }
  };

  useEffect(() => {
    // Do not wipe what the user is actively typing when native config hydrates in the background
    const domHasText = Boolean(apiKeyInputRef.current?.value);
    if (!apiKeyTouchedRef.current && !explicitRemoveKey && !domHasText) {
      setApiKey(initialConfig?.apiKey || "");
    }
    if (!serverUrlTouchedRef.current) {
      setServerUrl(initialConfig?.serverUrl || "");
    }
    if (initialConfig?.userName) setUserName(initialConfig.userName);
    if (initialConfig?.assistantName) setAssistantName(initialConfig.assistantName);
    if (initialConfig?.voiceName) {
      setVoiceName(initialConfig.voiceName === "Aoede" ? "Aoede" : "Kore");
    }
    if (typeof initialConfig?.systemPrompt === "string") {
      setSystemPrompt(initialConfig.systemPrompt);
    }
  }, [initialConfig, explicitRemoveKey]);

  const savedKeyClean = sanitizeApiKey(initialConfig?.apiKey);
  const cleanedPreviewKey = sanitizeApiKey(apiKey);
  const hasSavedKey = Boolean(savedKeyClean) && !explicitRemoveKey;

  const handleTestApiKey = async () => {
    const cleanedKey = sanitizeApiKey(apiKey);
    if (!cleanedKey) {
      setKeyTestStatus("error");
      setKeyTestMessage("Pehle apni Gemini API Key paste karein.");
      return;
    }

    setApiKey(cleanedKey);
    setKeyTestStatus("testing");
    setKeyTestMessage("API Key check ho rahi hai...");

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(
          cleanedKey
        )}`,
        { method: "GET", signal: controller.signal }
      );
      clearTimeout(timer);

      if (res.ok) {
        setKeyTestStatus("ok");
        setKeyTestMessage("API Key valid hai! Ab 'Save Changes' dabayein.");
        return;
      }

      const data = await res.json().catch(() => ({}));
      const reason = data?.error?.message || `HTTP ${res.status}`;
      setKeyTestStatus("error");
      setKeyTestMessage(`API Key reject hui: ${reason}`);
    } catch (err: any) {
      setKeyTestStatus("error");
      setKeyTestMessage(
        err?.name === "AbortError"
          ? "Network timeout. Internet connection check karein."
          : `Check fail hua: ${err?.message || "Network error"}`
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setErrorMsg("");

    if (!userName.trim()) {
      setErrorMsg("Please enter your Name.");
      return;
    }
    if (!assistantName.trim()) {
      setErrorMsg("Please enter the Assistant's Name.");
      return;
    }

    const domKeyValue = apiKeyInputRef.current?.value ?? "";
    const typedKeyValue = explicitRemoveKey ? "" : domKeyValue.trim() ? domKeyValue : apiKey;
    if (typedKeyValue.trim()) {
      apiKeyTouchedRef.current = true;
    }
    const cleanedKey = sanitizeApiKey(typedKeyValue);
    if (typedKeyValue.trim() && !cleanedKey) {
      setErrorMsg("Invalid API Key format. Please paste your Gemini API Key again.");
      return;
    }

    let finalPrompt = systemPrompt.trim();
    if (!finalPrompt) {
      finalPrompt = DEFAULT_PROMPT;
    }

    const cleanedServerUrl = serverUrl.trim();
    const normalizedServerUrl = cleanedServerUrl ? normalizeServerUrl(cleanedServerUrl) : "";
    if (cleanedServerUrl && !normalizedServerUrl) {
      setErrorMsg("Please enter a valid Server URL (e.g., https://your-app.run.app) or leave it blank.");
      return;
    }

    const allowClearApiKey =
      explicitRemoveKey || (apiKeyTouchedRef.current && !cleanedKey && Boolean(savedKeyClean));
    const allowClearServerUrl =
      serverUrlTouchedRef.current && !normalizedServerUrl && Boolean(initialConfig?.serverUrl);

    const finalApiKey = cleanedKey
      ? cleanedKey
      : allowClearApiKey
      ? undefined
      : savedKeyClean || undefined;

    const finalServerUrl = normalizedServerUrl
      ? normalizedServerUrl
      : allowClearServerUrl
      ? undefined
      : normalizeServerUrl(initialConfig?.serverUrl) || undefined;

    setIsSaving(true);
    try {
      await onComplete(
        {
          ...initialConfig,
          apiKey: finalApiKey,
          serverUrl: finalServerUrl,
          userName: userName.trim(),
          assistantName: assistantName.trim(),
          voiceName: voiceName,
          systemPrompt: finalPrompt,
          activeTopicOrScript: initialConfig?.activeTopicOrScript,
          voicePurification: initialConfig?.voicePurification,
          speakerSettings: initialConfig?.speakerSettings,
          wakeWord: initialConfig?.wakeWord,
          morningBriefing: initialConfig?.morningBriefing,
          notificationReader: initialConfig?.notificationReader,
        },
        { allowClearApiKey, allowClearServerUrl }
      );
    } catch (err: any) {
      setErrorMsg(err?.message || "Settings save nahi ho sakin. Dobara try karein.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col justify-end sm:justify-center items-center p-0 sm:p-4 md:p-6 text-white">
      {/* Background Ambient Glows */}
      <div className="fixed inset-0 w-full h-full overflow-hidden pointer-events-none opacity-40">
        <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] bg-violet-900/20 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] bg-pink-900/20 blur-[120px] rounded-full" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 30, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 30, scale: 0.98 }}
        transition={{ duration: 0.2, ease: "easeOut" }}
        className="w-full max-w-2xl bg-[#141620] border border-white/15 rounded-t-[28px] sm:rounded-3xl shadow-2xl shadow-black/95 flex flex-col h-[92dvh] sm:h-[90dvh] max-h-[94dvh] overflow-hidden relative z-10"
      >
        {/* Mobile Drag Indicator */}
        <div className="w-12 h-1 bg-white/20 rounded-full mx-auto mt-2 sm:hidden shrink-0" />

        {/* 1. FIXED TOP HEADER */}
        <div className="shrink-0 px-4 py-3 sm:px-6 sm:py-3.5 border-b border-white/10 bg-[#161824] flex items-center justify-between gap-3 relative z-10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-tr from-violet-600 via-pink-600 to-amber-500 flex items-center justify-center shadow-lg shadow-pink-500/20 shrink-0">
              <Sparkles className="text-white" size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-semibold text-white tracking-wide truncate">
                {initialConfig ? "Suhani Personalization Settings" : "Create Suhani Companion"}
              </h1>
              <p className="text-[11px] sm:text-xs text-white/50 truncate">
                सुहानी (Suhani) — Indian Female Voice & Personality setup
              </p>
            </div>
          </div>

          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/5 hover:bg-white/15 active:bg-white/25 border border-white/10 text-white/80 hover:text-white flex items-center justify-center transition-all shrink-0 cursor-pointer"
              title="Close"
              aria-label="Close"
            >
              <X size={18} className="text-white" />
            </button>
          )}
        </div>

        {/* 2. SCROLLABLE FORM BODY */}
        <form noValidate onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4 relative z-10">
            {errorMsg && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3 rounded-xl bg-red-500/10 border border-red-500/40 text-red-300 text-xs sm:text-sm font-medium text-center shadow-lg"
              >
                {errorMsg}
              </motion.div>
            )}

            {/* Gemini API Key */}
            <div className="space-y-2 p-3.5 rounded-2xl bg-white/[0.03] border border-white/10">
              <label className="text-xs sm:text-sm font-medium text-white/90 flex items-center justify-between gap-2 flex-wrap">
                <span className="flex items-center gap-2">
                  <KeyRound size={15} className="text-violet-400" />
                  Gemini API Key
                </span>
                {hasSavedKey ? (
                  <span className="flex items-center gap-1.5">
                    <span className="text-[10px] text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <Check size={11} className="stroke-[3]" />
                      Saved on device
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        apiKeyTouchedRef.current = true;
                        setExplicitRemoveKey(true);
                        setApiKey("");
                        setKeyTestStatus("idle");
                        setKeyTestMessage("");
                      }}
                      className="text-[10px] text-red-300/80 hover:text-red-200 underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </span>
                ) : explicitRemoveKey ? (
                  <span className="text-[10px] text-red-300/90">
                    Save dabane par key hat jayegi
                  </span>
                ) : (
                  <span className="text-[10px] text-amber-300/90">
                    APK ke liye zaroori
                  </span>
                )}
              </label>

              <div className="relative flex items-center">
                <input
                  ref={apiKeyInputRef}
                  type="text"
                  name="suhani_gemini_key"
                  value={apiKey}
                  onChange={(e) => syncApiKeyFromInput(e.target.value)}
                  onInput={(e) => syncApiKeyFromInput((e.target as HTMLInputElement).value)}
                  onPaste={() => {
                    // Read the field after the paste has landed in the DOM
                    setTimeout(() => {
                      const v = apiKeyInputRef.current?.value ?? "";
                      if (v) syncApiKeyFromInput(v);
                    }, 0);
                  }}
                  onBlur={(e) => {
                    const v = e.currentTarget.value;
                    if (v !== apiKey) syncApiKeyFromInput(v);
                  }}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  placeholder="AIzaSy... ya AQ.... paste karein"
                  style={
                    {
                      WebkitTextSecurity: showApiKey ? "none" : "disc",
                    } as React.CSSProperties
                  }
                  className="w-full bg-black/50 border border-white/15 rounded-xl pl-3.5 pr-11 py-2.5 sm:py-3 text-xs sm:text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-violet-500 transition-colors font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="absolute right-2.5 w-8 h-8 rounded-lg flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  aria-label={showApiKey ? "Hide API Key" : "Show API Key"}
                >
                  {showApiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-[10px] sm:text-xs text-white/45">
                  Free key:{" "}
                  <a
                    href="https://aistudio.google.com/app/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-violet-400 hover:underline"
                  >
                    Google AI Studio
                  </a>
                  {cleanedPreviewKey ? ` • ${cleanedPreviewKey.length} chars` : ""}
                </p>

                <button
                  type="button"
                  onClick={handleTestApiKey}
                  disabled={keyTestStatus === "testing" || !cleanedPreviewKey}
                  className="px-3 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 disabled:opacity-40 border border-violet-500/40 text-violet-200 text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {keyTestStatus === "testing" ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <ShieldCheck size={12} />
                  )}
                  <span>Test Key</span>
                </button>
              </div>

              {keyTestMessage && (
                <div
                  className={`p-2 rounded-lg text-[11px] flex items-start gap-1.5 ${
                    keyTestStatus === "ok"
                      ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-200"
                      : keyTestStatus === "error"
                      ? "bg-red-500/15 border border-red-500/30 text-red-200"
                      : "bg-white/5 border border-white/10 text-white/70"
                  }`}
                >
                  {keyTestStatus === "ok" ? (
                    <Check size={13} className="shrink-0 mt-0.5 text-emerald-400" />
                  ) : keyTestStatus === "error" ? (
                    <AlertCircle size={13} className="shrink-0 mt-0.5 text-red-400" />
                  ) : (
                    <Loader2 size={13} className="shrink-0 mt-0.5 animate-spin text-violet-400" />
                  )}
                  <span className="break-words">{keyTestMessage}</span>
                </div>
              )}
            </div>

            {/* Server URL (Optional for Standalone APK) */}
            <div className="space-y-1.5">
              <label className="text-xs sm:text-sm font-medium text-white/80 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Globe size={15} className="text-cyan-400" />
                  Server URL
                </span>
                <span className="text-[10px] text-white/40">
                  (Optional — for APK / remote server)
                </span>
              </label>
              <input
                type="text"
                inputMode="url"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={serverUrl}
                onChange={(e) => {
                  serverUrlTouchedRef.current = true;
                  setServerUrl(e.target.value);
                }}
                placeholder="https://your-companion-server.run.app (blank = direct API)"
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3.5 py-2.5 sm:py-3 text-xs sm:text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-cyan-500 transition-colors font-mono"
              />
              <p className="text-[10px] sm:text-xs text-white/40">
                Leave blank to connect directly from your phone with your Gemini API Key, or enter a hosted backend URL.
              </p>
            </div>

            {/* User Name & Assistant Name */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs sm:text-sm font-medium text-white/80 flex items-center gap-2">
                  <User size={15} className="text-pink-400" />
                  Your Name
                </label>
                <input
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="e.g., Ashwani"
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3.5 py-2.5 sm:py-3 text-xs sm:text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-pink-500 transition-colors"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs sm:text-sm font-medium text-white/80 flex items-center gap-2">
                  <Sparkles size={15} className="text-cyan-400" />
                  Companion Name
                </label>
                <input
                  type="text"
                  value={assistantName}
                  onChange={(e) => setAssistantName(e.target.value)}
                  placeholder="e.g., Suhani, Maya, Tara"
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3.5 py-2.5 sm:py-3 text-xs sm:text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-cyan-500 transition-colors"
                />
              </div>
            </div>

            {/* Voice Selection (All Female Voices) */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <label className="text-xs sm:text-sm font-medium text-white/80 flex items-center gap-2">
                  <Volume2 size={15} className="text-amber-400" />
                  Voice Selection (आवाज़ का चुनाव)
                </label>
                <span className="text-[10px] sm:text-xs text-pink-300 font-medium bg-pink-500/15 px-2 py-0.5 rounded-full border border-pink-500/25">
                  100% Female Locked
                </span>
              </div>

              {/* Scrollable Voices Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[220px] overflow-y-auto overscroll-contain pr-1">
                {VOICE_OPTIONS.map((v) => {
                  const isSelected = voiceName === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setVoiceName(v.id)}
                      className={`text-left p-3 rounded-xl border transition-all cursor-pointer relative flex flex-col justify-between gap-1 active:scale-[0.99] ${
                        isSelected
                          ? "bg-pink-500/20 border-pink-500/70 shadow-md ring-1 ring-pink-500/40"
                          : "bg-black/40 border-white/10 hover:border-white/20 hover:bg-white/5"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs sm:text-sm font-semibold text-white">{v.name}</span>
                          <span className="text-[10px] text-pink-300 font-medium">{v.tag}</span>
                        </div>
                        {isSelected && (
                          <div className="w-5 h-5 rounded-full bg-pink-500 flex items-center justify-center shrink-0">
                            <Check size={12} className="text-white stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <p className="text-[10px] sm:text-[11px] text-white/60 leading-relaxed line-clamp-2">{v.desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Personality / System Prompt */}
            <div className="space-y-1.5 pt-1">
              <label className="text-xs sm:text-sm font-medium text-white/80 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageSquareHeart size={15} className="text-orange-400" />
                  Personality & Behavior (System Prompt)
                </div>
              </label>
              <textarea
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                placeholder="Leave blank to use her default sweet Indian companion personality..."
                rows={4}
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-orange-500 transition-colors font-mono leading-relaxed resize-y"
              />
              <p className="text-[10px] text-white/40">
                Tuned by default for sweet, affectionate conversational Hindi, Hinglish, and English.
              </p>
            </div>
          </div>

          {/* 3. ALWAYS VISIBLE STICKY FOOTER */}
          <div className="shrink-0 bg-[#161824] border-t border-white/10 px-4 py-3 sm:px-6 sm:py-3.5 flex items-center justify-between gap-3 safe-bottom z-20">
            {onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 active:bg-white/20 text-white/80 font-medium text-xs sm:text-sm border border-white/10 transition-colors cursor-pointer"
              >
                Cancel
              </button>
            ) : (
              <div className="text-[11px] text-white/40">Saved securely on device</div>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="flex-1 sm:flex-initial px-6 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 via-pink-600 to-rose-600 hover:from-violet-500 hover:to-rose-500 disabled:opacity-60 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-pink-500/25 transition-all duration-300 active:scale-95 cursor-pointer flex items-center justify-center gap-2"
            >
              {isSaving ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Check size={16} className="stroke-[3]" />
              )}
              <span>{isSaving ? "Saving..." : initialConfig ? "Save Changes" : "Start Chatting"}</span>
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
