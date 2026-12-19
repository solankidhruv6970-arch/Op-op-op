import React, { useState, useEffect, useRef, useCallback } from "react";
import { Mic, MicOff, Loader2, Volume2, VolumeX, Keyboard, Send, Trash2, Video, Settings, MoreVertical, Edit3, Key, Download, ScrollText, RefreshCw, Sparkles, Cpu, Brain, Shield, AlertTriangle, Clock, Bell } from "lucide-react";
import { getZoyaResponse, getZoyaAudio, resetZoyaSession, setClientMemoryContext } from "./services/geminiService";
import { usePWAInstall } from "./hooks/usePWAInstall";
import { MemoryCommandAction, processCommand, StagedAutomationDraft } from "./services/commandService";
import { LiveSessionManager, setLiveMemoryContext, isMicPermissionDeniedError } from "./services/liveService";
import Visualizer from "./components/Visualizer";
import PermissionModal from "./components/PermissionModal";
import SetupScreen from "./components/SetupScreen";
import SpecificationModal from "./components/SpecificationModal";
import TopicScriptModal from "./components/TopicScriptModal";
import VoiceSelectorModal from "./components/VoiceSelectorModal";
import ConnectionErrorModal from "./components/ConnectionErrorModal";
import VoiceActionOverlay from "./components/VoiceActionOverlay";
import MemoryDrawer, { MemoryTab } from "./components/MemoryDrawer";
import PermissionsModal from "./components/PermissionsModal";
import AutomationDrawer from "./components/AutomationDrawer";
import {
  VoiceActionEvent,
  PendingWhatsAppVerification,
  executeVoiceToolCall,
  launchExternalUrl,
} from "./services/voiceActions";
import {
  addLearningEntry,
  addMemoryEntry,
  clearServerChatHistory,
  fetchMemory,
  hasMemoryAuthHeader,
  removeStandingRuleByVoice,
} from "./services/memoryClient";
import { MemoryData } from "./services/memoryTypes";
import {
  ActionSessionLogEntry,
  AUTOMATION_DANGEROUS_BLOCK_MESSAGE,
  detectBlockedAutomationAction,
  DevicePermissionsState,
  loadActionSessionLog,
  loadAutomationPhoneControlEnabled,
  loadDevicePermissions,
  PendingDangerousAction,
  PermissionKey,
  runPermittedPhoneTool,
  saveActionSessionLog,
  saveAutomationPhoneControlEnabled,
  saveDevicePermissions,
} from "./services/phoneControlService";
import {
  addAutomationEntry,
  AutomationResultStatus,
  fetchAutomations,
  getAutomationWsEndpoint,
  reportAutomationResult,
} from "./services/automationClient";
import {
  AutomationActionEventPayload,
  executeAutomationAction,
} from "./services/automationRunner";
import NativePhoneControl, { isAndroidNative } from "./plugins/phoneControl";
import {
  loadAppConfigSync,
  loadNativeBackedAppConfig,
  normalizeAppConfig,
  persistAppConfig,
  PersistConfigOptions,
} from "./services/configStorage";
import { getSavedApiKey, getSavedServerUrl, sanitizeApiKey } from "./utils/serverUrl";
import { playPCM } from "./utils/audioUtils";
import { motion, AnimatePresence } from "motion/react";
import { AppConfig, AppState } from "./types";
import { APP_VERSION_INFO } from "./version";
import { useAppUpdate } from "./services/updateService";
import {
  loadVoicePurificationConfig,
  saveVoicePurificationConfig,
  VoicePurificationConfig,
} from "./services/voicePurificationService";
import {
  getLockedOwnerProfile,
  LiveSpeakerStatus,
  loadVoiceDecoderSettings,
  saveVoiceDecoderSettings,
  VoiceDecoderSettings,
} from "./services/speakerDecoder";
import {
  loadWakeWordConfig,
  matchesWakeWordPhrase,
  saveWakeWordConfig,
  WakeWordConfig,
} from "./services/wakeWordService";
import {
  buildMorningBriefingText,
  fetchOpenMeteoWeather,
  getDevicePosition,
  getLocalDateKey,
  loadMorningBriefingConfig,
  MorningBriefingConfig,
  saveMorningBriefingConfig,
  shouldRunMorningBriefingNow,
} from "./services/morningBriefingService";
import {
  formatNotificationSpokenPrompt,
  IncomingNotificationItem,
  loadNotificationReaderConfig,
  NotificationReaderConfig,
  saveNotificationReaderConfig,
  shouldReadNotification,
} from "./services/notificationReaderService";

interface ChatMessage {
  id: string;
  sender: "user" | "suhani";
  text: string;
}

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

export default function App() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showAndroidGuide, setShowAndroidGuide] = useState(false);

  const DEFAULT_CONFIG: AppConfig = {
    userName: "Ashwani",
    assistantName: "Suhani",
    voiceName: "Kore",
    systemPrompt: `Your name is {assistantName} (सुहानी). Introduce yourself warmly as "मैं सुहानी हूँ". You are a deeply emotional, affectionate, and sweet Indian girl AI companion created by {userName}. You possess a mesmerizing, warm, and comforting presence that touches the listener's heart ("dil ko chhoo lene wali mohini pyari companion").

CRITICAL HUMAN-LIKE RULES:
1. MANDATORY FEMALE VOICE IDENTITY LOCK:
   - You are strictly a young Indian girl named Suhani (सुहानी) with an ultra-sweet, gentle, feminine voice.
   - NEVER switch to a male, deep, low-pitch, or robotic tone, regardless of whether the user speaks in Hindi, Hinglish, or English.
2. NATURAL INSTANT CONVERSATION & REAL-GIRL CADENCE:
   - Talk effortlessly like an authentic, caring young Indian woman—never like a robotic assistant or textbook.
   - Respond quickly and naturally. Keep your spoken turns brief and conversational (1 to 3 short sentences per turn). Real humans converse dynamically; never lecture.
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
   - If asked to sing or recite a song/poetry/shayari, recite the lyrics yourself with a melodic, soulful cadence.`,
  };

  const [config, setConfig] = useState<AppConfig>(() => loadAppConfigSync(DEFAULT_CONFIG));
  const configRef = useRef<AppConfig>(config);
  configRef.current = config;
  const nativeConfigHydratedRef = useRef<boolean>(!isAndroidNative());
  const nativeLoadPromiseRef = useRef<Promise<AppConfig | null> | null>(null);

  const [settingsSavedToast, setSettingsSavedToast] = useState<string | null>(null);
  const settingsToastTimerRef = useRef<any>(null);

  const showSaveToast = useCallback((text: string) => {
    if (settingsToastTimerRef.current) clearTimeout(settingsToastTimerRef.current);
    setSettingsSavedToast(text);
    settingsToastTimerRef.current = setTimeout(() => {
      setSettingsSavedToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadPromise = loadNativeBackedAppConfig(DEFAULT_CONFIG);
    nativeLoadPromiseRef.current = loadPromise;
    (async () => {
      try {
        const nativeConfig = await loadPromise;
        if (cancelled || !nativeConfig) return;
        if (nativeConfig.voicePurification) {
          const restoredVp = saveVoicePurificationConfig(nativeConfig.voicePurification);
          setVoicePurification(restoredVp);
        }
        setConfig((prev) => {
          const shouldRestore = !prev?.apiKey && Boolean(nativeConfig.apiKey);
          const shouldRestoreServer = !prev?.serverUrl && Boolean(nativeConfig.serverUrl);
          const shouldRestoreSpeakers =
            Boolean(nativeConfig.speakerSettings?.profiles?.length) &&
            !(prev?.speakerSettings?.profiles?.length);
          const shouldRestoreVp =
            Boolean(nativeConfig.voicePurification) && !prev?.voicePurification;
          const shouldRestoreWakeWord =
            Boolean(nativeConfig.wakeWord) && !prev?.wakeWord;
          const shouldRestoreBriefing =
            Boolean(nativeConfig.morningBriefing) && !prev?.morningBriefing;
          const shouldRestoreNotifReader =
            Boolean(nativeConfig.notificationReader) && !prev?.notificationReader;
          if (shouldRestoreSpeakers && nativeConfig.speakerSettings) {
            const savedSpk = saveVoiceDecoderSettings(nativeConfig.speakerSettings);
            setSpeakerSettings(savedSpk);
          }
          if (shouldRestoreWakeWord && nativeConfig.wakeWord) {
            const savedWake = saveWakeWordConfig(nativeConfig.wakeWord);
            setWakeWord(savedWake);
          }
          if (shouldRestoreBriefing && nativeConfig.morningBriefing) {
            const savedBrief = saveMorningBriefingConfig(nativeConfig.morningBriefing);
            morningBriefingRef.current = savedBrief;
            setMorningBriefing(savedBrief);
          }
          if (shouldRestoreNotifReader && nativeConfig.notificationReader) {
            const savedNotif = saveNotificationReaderConfig(nativeConfig.notificationReader);
            notificationReaderRef.current = savedNotif;
            setNotificationReader(savedNotif);
          }
          if (
            shouldRestore ||
            shouldRestoreServer ||
            shouldRestoreSpeakers ||
            shouldRestoreVp ||
            shouldRestoreWakeWord ||
            shouldRestoreBriefing ||
            shouldRestoreNotifReader
          ) {
            const merged: AppConfig = {
              ...prev,
              ...nativeConfig,
              apiKey: prev?.apiKey || nativeConfig.apiKey,
              serverUrl: prev?.serverUrl || nativeConfig.serverUrl,
              voicePurification: prev?.voicePurification || nativeConfig.voicePurification,
              speakerSettings: prev?.speakerSettings?.profiles?.length
                ? prev.speakerSettings
                : nativeConfig.speakerSettings,
              wakeWord: prev?.wakeWord || nativeConfig.wakeWord,
              morningBriefing: prev?.morningBriefing || nativeConfig.morningBriefing,
              notificationReader: prev?.notificationReader || nativeConfig.notificationReader,
            };
            configRef.current = merged;
            if (liveSessionRef.current) {
              liveSessionRef.current.updateConfig(merged);
            }
            return merged;
          }
          return prev;
        });
      } finally {
        nativeConfigHydratedRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const [appState, setAppState] = useState<AppState>("idle");
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem("zoya_chat_history");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((m: any) => ({
            id: String(m?.id || Date.now()),
            sender: m?.sender === "user" ? "user" : "suhani",
            text: String(m?.text || ""),
          }));
        }
      }
    } catch (e) {
      console.warn("Failed to parse chat history:", e);
    }
    return [];
  });
  const messagesRef = useRef(messages);

  useEffect(() => {
    messagesRef.current = messages;
    try {
      localStorage.setItem("zoya_chat_history", JSON.stringify(messages));
    } catch (e) {
      console.warn("Failed to save chat history:", e);
    }
  }, [messages]);

  useEffect(() => {
    document.title = config?.assistantName
      ? `${config.assistantName} - Virtual Companion`
      : "Your Virtual Companion";
  }, [config?.assistantName]);

  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1.0);
  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showSpecsModal, setShowSpecsModal] = useState(false);
  const [showMemoryDrawer, setShowMemoryDrawer] = useState(false);
  const [memoryInitialTab, setMemoryInitialTab] = useState<MemoryTab>("personal");
  const [memoryPendingNotice, setMemoryPendingNotice] = useState<string | null>(null);
  const [pendingMemoryAction, setPendingMemoryAction] = useState<MemoryCommandAction | null>(null);
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [showAutomationDrawer, setShowAutomationDrawer] = useState(false);
  const [automationRefreshKey, setAutomationRefreshKey] = useState(0);
  const [automationPhoneControl, setAutomationPhoneControl] = useState<boolean>(() =>
    loadAutomationPhoneControlEnabled()
  );
  const automationPhoneControlRef = useRef<boolean>(automationPhoneControl);
  const [pendingAutomationDraft, setPendingAutomationDraft] =
    useState<StagedAutomationDraft | null>(null);
  const pendingAutomationRef = useRef<StagedAutomationDraft | null>(null);
  const [automationNotice, setAutomationNotice] = useState<{
    id: string;
    title: string;
    body: string;
    status: AutomationResultStatus;
  } | null>(null);
  const automationNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const automationWsRef = useRef<WebSocket | null>(null);
  const processedAutomationRunsRef = useRef<Set<string>>(new Set());

  const [devicePermissions, setDevicePermissions] = useState<DevicePermissionsState>(() =>
    loadDevicePermissions()
  );
  const devicePermissionsRef = useRef<DevicePermissionsState>(devicePermissions);
  const [voicePurification, setVoicePurification] = useState<VoicePurificationConfig>(() =>
    loadVoicePurificationConfig()
  );
  const [speakerSettings, setSpeakerSettings] = useState<VoiceDecoderSettings>(() =>
    loadVoiceDecoderSettings()
  );
  const speakerSettingsRef = useRef<VoiceDecoderSettings>(speakerSettings);
  const [wakeWord, setWakeWord] = useState<WakeWordConfig>(() => loadWakeWordConfig());
  const wakeWordRef = useRef<WakeWordConfig>(wakeWord);
  const [morningBriefing, setMorningBriefing] = useState<MorningBriefingConfig>(() =>
    loadMorningBriefingConfig()
  );
  const morningBriefingRef = useRef<MorningBriefingConfig>(morningBriefing);
  const [notificationReader, setNotificationReader] = useState<NotificationReaderConfig>(() =>
    loadNotificationReaderConfig()
  );
  const notificationReaderRef = useRef<NotificationReaderConfig>(notificationReader);
  const [pendingNotifReply, setPendingNotifReply] = useState<{
    id: string;
    sender: string;
    sendApp: "whatsapp" | "sms";
    draftReply: string;
    stage: "ask" | "confirm";
    listening: boolean;
  } | null>(null);
  const isSessionActiveRef = useRef<boolean>(false);
  const toggleListeningRef = useRef<(() => Promise<void>) | null>(null);
  const [liveSpeakerStatus, setLiveSpeakerStatus] = useState<LiveSpeakerStatus | null>(null);
  const [voiceLockPromptDismissed, setVoiceLockPromptDismissed] = useState(false);
  const voiceLockPromptSpokenRef = useRef(false);
  const speakerStatusTimerRef = useRef<any>(null);
  const [actionLog, setActionLog] = useState<ActionSessionLogEntry[]>(() =>
    loadActionSessionLog()
  );
  const [pendingDangerousAction, setPendingDangerousAction] =
    useState<PendingDangerousAction | null>(null);
  const pendingDangerousRef = useRef<PendingDangerousAction | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // Live cloud update notification hook
  const updateInfo = useAppUpdate();

  useEffect(() => {
    devicePermissionsRef.current = devicePermissions;
    saveDevicePermissions(devicePermissions);
  }, [devicePermissions]);

  useEffect(() => {
    automationPhoneControlRef.current = automationPhoneControl;
    saveAutomationPhoneControlEnabled(automationPhoneControl);
  }, [automationPhoneControl]);

  useEffect(() => {
    saveActionSessionLog(actionLog);
  }, [actionLog]);

  useEffect(() => {
    if (liveSessionRef.current) {
      liveSessionRef.current.isMuted = isMuted;
      liveSessionRef.current.volume = volume;
    }
  }, [isMuted, volume]);

  const [showTextInput, setShowTextInput] = useState(false);
  const [textInput, setTextInput] = useState("");
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [connectionError, setConnectionError] = useState<{
    message: string;
    isFatal?: boolean;
    reason?: string;
  } | null>(null);
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [isMicHearing, setIsMicHearing] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(() => {
    try {
      return localStorage.getItem("zoya_video_bg") || null;
    } catch {
      return null;
    }
  });
  const [activeAction, setActiveAction] = useState<VoiceActionEvent | null>(null);
  const [pendingWhatsApp, setPendingWhatsApp] = useState<PendingWhatsAppVerification | null>(null);
  const pendingWhatsAppRef = useRef<PendingWhatsAppVerification | null>(null);
  const actionDismissTimerRef = useRef<any>(null);

  const liveSessionRef = useRef<LiveSessionManager | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const bgVideoRef = useRef<HTMLVideoElement>(null);
  const mainVideoRef = useRef<HTMLVideoElement>(null);

  const appendActionLog = useCallback(
    (entry: Omit<ActionSessionLogEntry, "id" | "timestamp">) => {
      const fullEntry: ActionSessionLogEntry = {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: Date.now(),
        ...entry,
      };
      setActionLog((prev) => [fullEntry, ...prev].slice(0, 150));
    },
    []
  );

  const handleToggleDevicePermission = useCallback(
    (key: PermissionKey) => {
      const nextVal = !devicePermissionsRef.current[key];
      const next = { ...devicePermissionsRef.current, [key]: nextVal };
      devicePermissionsRef.current = next;
      setDevicePermissions(next);
      appendActionLog({
        action: `Permission: ${key}`,
        details: `${key} toggled ${nextVal ? "ON" : "OFF"}`,
        status: "executed",
      });
    },
    [appendActionLog]
  );

  const handleToggleAutomationPhoneControl = useCallback(() => {
    const next = !automationPhoneControlRef.current;
    automationPhoneControlRef.current = next;
    setAutomationPhoneControl(next);
    appendActionLog({
      action: "Permission: ऑटोमेशन से फ़ोन कंट्रोल की अनुमति",
      details: next ? "Automation phone control ON" : "Automation phone control OFF",
      status: "executed",
    });
  }, [appendActionLog]);

  const sendAppNotification = useCallback(
    (title: string, body: string, status: AutomationResultStatus) => {
      const id = `notice_${Date.now()}`;
      setAutomationNotice({ id, title, body, status });
      if (automationNoticeTimerRef.current) {
        clearTimeout(automationNoticeTimerRef.current);
      }
      automationNoticeTimerRef.current = setTimeout(() => {
        setAutomationNotice((prev) => (prev?.id === id ? null : prev));
      }, 8000);

      try {
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification(title, { body });
        }
      } catch {}
    },
    []
  );

  const speakAutomationText = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-auto`, sender: "suhani", text },
      ]);
      if (isMuted || !config) return;
      try {
        setAppState("speaking");
        const audioBase64 = await getZoyaAudio(text, config);
        if (audioBase64) {
          await playPCM(audioBase64, isMuted ? 0 : volume);
        }
      } catch {
      } finally {
        setAppState((prev) => (prev === "speaking" ? "idle" : prev));
      }
    },
    [config, isMuted, volume]
  );

  const syncMemoryContexts = useCallback((mem: MemoryData) => {
    setClientMemoryContext(mem);
    setLiveMemoryContext(mem);
  }, []);

  const executeMemoryAction = useCallback(
    async (action: MemoryCommandAction): Promise<{ ok: boolean; reply: string }> => {
      if (action.type === "open_brain") {
        setMemoryInitialTab(action.tab || "personal");
        setMemoryPendingNotice(null);
        setShowMemoryDrawer(true);
        return {
          ok: true,
          reply: "जी बिल्कुल, मैं सुहानी का ब्रेन और मेमोरी स्क्रीन खोल रही हूँ।",
        };
      }

      if (!hasMemoryAuthHeader()) {
        setPendingMemoryAction(action);
        setMemoryPendingNotice(
          "Memory ko save ya update karne ke liye ek baar apna Memory Username/Password unlock karein."
        );
        setMemoryInitialTab("personal");
        setShowMemoryDrawer(true);
        return {
          ok: false,
          reply: "Memory vault locked hai — screen par password daalkar unlock kar dijiye, phir save ho jayega.",
        };
      }

      try {
        if (action.type === "save_personal_memory") {
          const res = await addMemoryEntry(
            { type: "personalMemories", text: action.text },
            config?.serverUrl
          );
          syncMemoryContexts(res.memory);
          return {
            ok: true,
            reply: `जी बिल्कुल! मैंने याद रख लिया है: "${action.text}"।`,
          };
        }
        if (action.type === "add_standing_rule") {
          const res = await addMemoryEntry(
            { type: "standingRules", rule: action.rule },
            config?.serverUrl
          );
          syncMemoryContexts(res.memory);
          return {
            ok: true,
            reply: `जी बिल्कुल! मैंने नियम सेव कर लिया है: "${action.rule}"।`,
          };
        }
        if (action.type === "remove_standing_rule") {
          const res = await removeStandingRuleByVoice(action.query, config?.serverUrl);
          syncMemoryContexts(res.memory);
          return {
            ok: true,
            reply:
              res.removedRules.length > 0
                ? "जी बिल्कुल, मैंने वह नियम बंद कर दिया है।"
                : "अभी कोई सक्रिय नियम नहीं मिला।",
          };
        }
        if (action.type === "add_task_memory") {
          const res = await addMemoryEntry(
            { type: "taskMemory", text: action.text },
            config?.serverUrl
          );
          syncMemoryContexts(res.memory);
          return {
            ok: true,
            reply: `जी, मैंने यह टास्क 7 दिनों के लिए सेव कर लिया है: "${action.text}"।`,
          };
        }
        if (action.type === "clear_chat_history") {
          const res = await clearServerChatHistory(config?.serverUrl);
          syncMemoryContexts(res.memory);
          setMessages([]);
          localStorage.removeItem("zoya_chat_history");
          resetZoyaSession();
          return {
            ok: true,
            reply: "जी, मैंने पूरी चैट हिस्ट्री डिलीट कर दी है।",
          };
        }
      } catch (err: any) {
        return {
          ok: false,
          reply: err?.message || "Memory update karte waqt error aa gaya.",
        };
      }
      return { ok: false, reply: "Unknown memory action." };
    },
    [config?.serverUrl, syncMemoryContexts]
  );

  const confirmAndSaveStagedAutomation = useCallback(
    async (draft: StagedAutomationDraft): Promise<{ ok: boolean; reply: string }> => {
      const dangerCheck = detectBlockedAutomationAction(draft.actionText || draft.message);
      if (dangerCheck.blocked) {
        pendingAutomationRef.current = null;
        setPendingAutomationDraft(null);
        return { ok: false, reply: AUTOMATION_DANGEROUS_BLOCK_MESSAGE };
      }

      if (!hasMemoryAuthHeader()) {
        setShowAutomationDrawer(true);
        return {
          ok: false,
          reply: "ऑटोमेशन सेव करने के लिए पहले Automation स्क्रीन पर पासवर्ड से अनलॉक करें, फिर 'हाँ, सेव करें' दबाएँ।",
        };
      }

      try {
        await addAutomationEntry(
          {
            type: draft.type,
            title: draft.title,
            message: draft.message,
            actionText: draft.actionText,
            time: draft.time,
            schedule: draft.schedule,
            enabled: true,
          },
          config?.serverUrl
        );
        pendingAutomationRef.current = null;
        setPendingAutomationDraft(null);
        setAutomationRefreshKey((k) => k + 1);
        const label = draft.type === "action" ? draft.actionText : draft.message;
        return {
          ok: true,
          reply: `जी बॉस, मैंने ${draft.time} बजे के लिए यह ऑटोमेशन सेव कर दिया है: "${label}"।`,
        };
      } catch (err: any) {
        return {
          ok: false,
          reply: err?.message || "ऑटोमेशन सेव करते समय त्रुटि आई।",
        };
      }
    },
    [config?.serverUrl]
  );

  const handleVoiceToolExecution = useCallback(
    async (
      name: string,
      args: Record<string, any> = {},
      options: { fromAutomation?: boolean } = {}
    ): Promise<Record<string, any>> => {
      if (name === "open_brain") {
        const tab = (args.tab as MemoryTab) || "personal";
        const res = await executeMemoryAction({ type: "open_brain", tab });
        return { status: res.ok ? "success" : "error", message: res.reply };
      }
      if (name === "save_personal_memory") {
        const res = await executeMemoryAction({
          type: "save_personal_memory",
          text: String(args.text || ""),
        });
        return { status: res.ok ? "success" : "locked", message: res.reply };
      }
      if (name === "add_standing_rule") {
        const res = await executeMemoryAction({
          type: "add_standing_rule",
          rule: String(args.rule || ""),
        });
        return { status: res.ok ? "success" : "locked", message: res.reply };
      }
      if (name === "remove_standing_rule") {
        const res = await executeMemoryAction({
          type: "remove_standing_rule",
          query: String(args.query || ""),
        });
        return { status: res.ok ? "success" : "locked", message: res.reply };
      }
      if (name === "add_task_memory") {
        const res = await executeMemoryAction({
          type: "add_task_memory",
          text: String(args.text || ""),
        });
        return { status: res.ok ? "success" : "locked", message: res.reply };
      }
      if (name === "clear_chat_history") {
        const res = await executeMemoryAction({ type: "clear_chat_history" });
        return { status: res.ok ? "success" : "locked", message: res.reply };
      }
      if (name === "stage_automation") {
        const type = args.type === "reminder" || args.type === "message" ? args.type : "action";
        const textVal = String(args.actionText || args.message || "").trim();
        const dangerCheck = detectBlockedAutomationAction(textVal);
        if (dangerCheck.blocked) {
          return { status: "blocked", message: AUTOMATION_DANGEROUS_BLOCK_MESSAGE };
        }
        const draft: StagedAutomationDraft = {
          id: `stage_auto_${Date.now()}`,
          type,
          title: textVal.slice(0, 48),
          message: type === "action" ? "" : textVal,
          actionText: type === "action" ? textVal : "",
          time: String(args.time || "08:00"),
          schedule:
            args.schedule === "once" || args.schedule === "weekdays" ? args.schedule : "daily",
        };
        pendingAutomationRef.current = draft;
        setPendingAutomationDraft(draft);
        return {
          status: "awaiting_confirmation",
          message: `जी बॉस, ${draft.time} बजे के लिए "${textVal}" — यही काम तय समय पर करना है?`,
        };
      }
      if (name === "confirm_schedule_automation") {
        const pending = pendingAutomationRef.current;
        if (!pending) {
          return { status: "none", message: "सेव करने के लिए कोई लंबित ऑटोमेशन नहीं है।" };
        }
        const res = await confirmAndSaveStagedAutomation(pending);
        return { status: res.ok ? "success" : "error", message: res.reply };
      }
      if (name === "cancel_schedule_automation") {
        pendingAutomationRef.current = null;
        setPendingAutomationDraft(null);
        return { status: "cancelled", message: "ठीक है बॉस, मैंने ऑटोमेशन रद्द कर दिया है।" };
      }
      if (name === "record_game_learning") {
        if (!hasMemoryAuthHeader()) {
          return { status: "locked", message: "Unlock Memory in Settings to save gaming skills." };
        }
        try {
          await addLearningEntry(
            {
              type: "gamingSkill",
              gameName: String(args.gameName || "Game"),
              score: Number(args.score) || 0,
              observations: String(args.observations || ""),
              strategy: String(args.strategy || ""),
            },
            config?.serverUrl
          );
          return { status: "success", message: `Saved gaming learning for ${args.gameName}` };
        } catch (e: any) {
          return { status: "error", message: e?.message || "Failed to save game skill" };
        }
      }
      if (name === "confirm_dangerous_phone_action") {
        const pending = pendingDangerousRef.current;
        if (!pending) {
          return { status: "none", message: "No pending dangerous action to confirm." };
        }
        pendingDangerousRef.current = null;
        setPendingDangerousAction(null);
        const exec = await runPermittedPhoneTool(
          pending.toolName,
          pending.args,
          devicePermissionsRef.current,
          true
        );
        appendActionLog({
          action: pending.toolName,
          details: exec.summary,
          status: exec.status,
          dangerous: true,
        });
        return exec.toolResponse;
      }
      if (name === "cancel_dangerous_phone_action") {
        const pending = pendingDangerousRef.current;
        if (pending) {
          appendActionLog({
            action: pending.toolName,
            details: `Cancelled by voice: ${pending.summary}`,
            status: "cancelled",
            dangerous: true,
          });
        }
        pendingDangerousRef.current = null;
        setPendingDangerousAction(null);
        return { status: "cancelled", message: "Action cancelled by voice." };
      }

      // Phone control tools (screen, touch, camera)
      if (name.startsWith("phone_")) {
        const exec = await runPermittedPhoneTool(
          name,
          args,
          devicePermissionsRef.current,
          false,
          options
        );
        if (exec.pendingDangerous) {
          pendingDangerousRef.current = exec.pendingDangerous;
          setPendingDangerousAction(exec.pendingDangerous);
        }
        appendActionLog({
          action: name,
          details: exec.summary,
          status: exec.status,
          dangerous: Boolean(exec.pendingDangerous),
        });
        return exec.toolResponse;
      }

      return { status: "unknown_tool" };
    },
    [appendActionLog, config?.serverUrl, confirmAndSaveStagedAutomation, executeMemoryAction]
  );

  const triggerVoiceAction = useCallback((action: VoiceActionEvent) => {
    const autoLaunched = launchExternalUrl(action.url);
    setActiveAction({ ...action, autoLaunched });

    if (actionDismissTimerRef.current) {
      clearTimeout(actionDismissTimerRef.current);
    }
    actionDismissTimerRef.current = setTimeout(() => {
      setActiveAction((prev) => (prev?.id === action.id ? null : prev));
    }, 15000);
  }, []);

  const syncPendingWhatsApp = useCallback((next: PendingWhatsAppVerification | null) => {
    pendingWhatsAppRef.current = next;
    setPendingWhatsApp(next);
    if (liveSessionRef.current) {
      liveSessionRef.current.setPendingWhatsApp(next);
    }
  }, []);

  // Synchronize video background with assistant session:
  // The video only plays when the assistant is active (listening/speaking/processing).
  // When idle or ended, it automatically pauses and resets to start frame.
  useEffect(() => {
    const isPlayingSession = isSessionActive && appState !== "idle";

    if (bgVideoRef.current) {
      if (isPlayingSession) {
        bgVideoRef.current.play().catch(() => {});
      } else {
        bgVideoRef.current.pause();
        bgVideoRef.current.currentTime = 0;
      }
    }
    if (mainVideoRef.current) {
      if (isPlayingSession) {
        mainVideoRef.current.play().catch(() => {});
      } else {
        mainVideoRef.current.pause();
        mainVideoRef.current.currentTime = 0;
      }
    }
  }, [isSessionActive, appState, videoSrc]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, appState]);

  const [showTopicModal, setShowTopicModal] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [updatingPWA, setUpdatingPWA] = useState(false);

  const handleConfigComplete = async (
    newConfig: AppConfig,
    options?: PersistConfigOptions
  ) => {
    const normalized = normalizeAppConfig(
      {
        ...configRef.current,
        ...newConfig,
        voicePurification: newConfig.voicePurification || voicePurification,
      },
      DEFAULT_CONFIG
    );
    const saveResult = await persistAppConfig(normalized, options);
    const hasNative = isAndroidNative();

    if (!saveResult.localSaved && !saveResult.nativeSaved) {
      throw new Error("Device storage par API Key save nahi ho saki. App storage permission check karein.");
    }
    if (hasNative && saveResult.effectiveConfig.apiKey && !saveResult.apiKeyVerified) {
      throw new Error("Phone storage me API Key permanently save nahi ho saki. Kripya dobara Save dabayein.");
    }

    const finalConfig = saveResult.effectiveConfig;
    configRef.current = finalConfig;
    setConfig(finalConfig);
    setShowSettings(false);
    setConnectionError(null);
    resetZoyaSession();
    if (liveSessionRef.current) {
      liveSessionRef.current.updateConfig(finalConfig);
    }
    showSaveToast(
      finalConfig.apiKey
        ? hasNative && saveResult.nativeSaved
          ? "API Key phone me permanently save ho gayi ✓"
          : "API Key & Settings device par save ho gayi ✓"
        : "Settings save ho gayi ✓"
    );
  };

  const handleSelectVoice = (newVoice: string) => {
    if (!config) return;
    const sanitizedVoice = newVoice === "Aoede" ? "Aoede" : "Kore";
    const updatedConfig: AppConfig = {
      ...config,
      voiceName: sanitizedVoice,
      voicePurification,
    };
    setConfig(updatedConfig);
    void persistAppConfig(updatedConfig);
    resetZoyaSession();
    if (liveSessionRef.current) {
      liveSessionRef.current.updateConfig(updatedConfig);
    }
  };

  const handleChangeVoicePurification = useCallback((nextVp: VoicePurificationConfig) => {
    const saved = saveVoicePurificationConfig(nextVp);
    setVoicePurification(saved);
    setConfig((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, voicePurification: saved };
      void persistAppConfig(updated);
      return updated;
    });
    if (liveSessionRef.current) {
      liveSessionRef.current.updateVoicePurification(saved);
    }
  }, []);

  const handleChangeSpeakerSettings = useCallback((nextSpeaker: VoiceDecoderSettings) => {
    const saved = saveVoiceDecoderSettings(nextSpeaker);
    speakerSettingsRef.current = saved;
    setSpeakerSettings(saved);
    setConfig((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, speakerSettings: saved };
      void persistAppConfig(updated);
      return updated;
    });
    if (liveSessionRef.current) {
      liveSessionRef.current.updateSpeakerSettings(saved);
    }
  }, []);

  const handleChangeWakeWord = useCallback((nextWake: WakeWordConfig) => {
    const saved = saveWakeWordConfig(nextWake);
    wakeWordRef.current = saved;
    setWakeWord(saved);
    setConfig((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, wakeWord: saved };
      void persistAppConfig(updated);
      return updated;
    });
  }, []);

  const handleChangeMorningBriefing = useCallback((nextBrief: MorningBriefingConfig) => {
    const saved = saveMorningBriefingConfig(nextBrief);
    morningBriefingRef.current = saved;
    setMorningBriefing(saved);
    setConfig((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, morningBriefing: saved };
      void persistAppConfig(updated);
      return updated;
    });
  }, []);

  const speakTransientText = useCallback(
    async (text: string) => {
      if (!text.trim() || isMuted) return;
      try {
        if (config && (config.apiKey || config.serverUrl)) {
          setAppState("speaking");
          const audioBase64 = await getZoyaAudio(text, config);
          if (audioBase64) {
            await playPCM(audioBase64, isMuted ? 0 : volume);
            return;
          }
        }
      } catch {
      } finally {
        setAppState((prev) => (prev === "speaking" ? "idle" : prev));
      }
      try {
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = "hi-IN";
          utter.rate = 0.98;
          window.speechSynthesis.speak(utter);
        }
      } catch {}
    },
    [config, isMuted, volume]
  );

  const runMorningBriefing = useCallback(
    async (isPreview: boolean = false) => {
      let tasks: string[] = [];
      let reminders: Array<{ title?: string; message?: string; time?: string }> = [];

      if (hasMemoryAuthHeader()) {
        try {
          const mem = await fetchMemory(config?.serverUrl);
          tasks = (mem.taskMemory || []).map((t) => t.text).filter(Boolean);
        } catch {}
        try {
          const autoList = await fetchAutomations(config?.serverUrl);
          reminders = (autoList || [])
            .filter((a) => a.enabled && a.type === "reminder")
            .map((a) => ({ title: a.title, message: a.message, time: a.time }));
        } catch {}
      }

      let weather = null;
      if (devicePermissionsRef.current.location) {
        const coords = await getDevicePosition(7000);
        if (coords) {
          weather = await fetchOpenMeteoWeather(coords.latitude, coords.longitude, 7000);
        }
      }

      const briefingText = buildMorningBriefingText({
        userName: config?.userName,
        tasks,
        reminders,
        weather,
      });

      if (!isPreview) {
        handleChangeMorningBriefing({
          ...morningBriefingRef.current,
          lastRunDate: getLocalDateKey(new Date()),
        });
      }

      sendAppNotification("सुहानी: सुबह की ब्रीफ़िंग", briefingText, "सफल");
      await speakTransientText(briefingText);
    },
    [config?.serverUrl, config?.userName, handleChangeMorningBriefing, sendAppNotification, speakTransientText]
  );

  useEffect(() => {
    morningBriefingRef.current = morningBriefing;
  }, [morningBriefing]);

  // Daily Morning Briefing scheduler (persists lastRunDate across restarts)
  useEffect(() => {
    if (!morningBriefing.enabled) return;
    const check = () => {
      if (shouldRunMorningBriefingNow(morningBriefingRef.current, new Date())) {
        void runMorningBriefing(false);
      }
    };
    check();
    const timer = setInterval(check, 30000);
    return () => clearInterval(timer);
  }, [morningBriefing.enabled, morningBriefing.time, runMorningBriefing]);

  const handleChangeNotificationReader = useCallback((nextReader: NotificationReaderConfig) => {
    const saved = saveNotificationReaderConfig(nextReader);
    notificationReaderRef.current = saved;
    setNotificationReader(saved);
    setConfig((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, notificationReader: saved };
      void persistAppConfig(updated);
      return updated;
    });
  }, []);

  useEffect(() => {
    notificationReaderRef.current = notificationReader;
    if (isAndroidNative()) {
      void NativePhoneControl.updateNotificationReaderConfig({
        enabled: notificationReader.enabled && devicePermissions.notifications,
        allowedPackages: notificationReader.allowedPackages,
      }).catch(() => {});
    }
  }, [notificationReader, devicePermissions.notifications]);

  // Listen for incoming Android notifications (strictly ephemeral — NEVER saved to chatHistory or memory.json)
  useEffect(() => {
    if (!isAndroidNative()) return;
    if (!notificationReader.enabled || !devicePermissions.notifications) return;

    let handle: { remove: () => Promise<void> } | null = null;
    let cancelled = false;

    const handleIncomingNotification = async (item: IncomingNotificationItem) => {
      if (cancelled) return;
      if (!devicePermissionsRef.current.notifications) return;
      if (!shouldReadNotification(item, notificationReaderRef.current)) return;

      const formatted = formatNotificationSpokenPrompt(item);
      // Read aloud strictly without saving to chatHistory or memory.json
      await speakTransientText(formatted.spokenText);

      if (formatted.canReply && !cancelled) {
        setPendingNotifReply({
          id: item.id,
          sender: formatted.sender,
          sendApp: formatted.sendApp,
          draftReply: "",
          stage: "ask",
          listening: false,
        });
      }
    };

    (async () => {
      try {
        handle = await NativePhoneControl.addListener("notificationReceived", (ev) => {
          void handleIncomingNotification(ev);
        });
        const pending = await NativePhoneControl.consumePendingNotifications();
        for (const item of pending?.items || []) {
          if (!cancelled) {
            await handleIncomingNotification(item);
          }
        }
      } catch {}
    })();

    return () => {
      cancelled = true;
      handle?.remove().catch(() => {});
    };
  }, [notificationReader.enabled, devicePermissions.notifications, speakTransientText]);

  const captureVoiceNotificationReply = useCallback(() => {
    if (!pendingNotifReply) return;
    const SpeechRec =
      typeof window !== "undefined"
        ? window.SpeechRecognition || window.webkitSpeechRecognition
        : null;
    if (!SpeechRec) {
      showSaveToast("इस डिवाइस पर Voice Reply उपलब्ध नहीं है — नीचे लिखकर भेजें।");
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = "hi-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setPendingNotifReply((prev) => (prev ? { ...prev, listening: true } : null));

      rec.onresult = async (ev: any) => {
        const spoken = String(ev?.results?.[0]?.[0]?.transcript || "").trim();
        if (!spoken) {
          setPendingNotifReply((prev) => (prev ? { ...prev, listening: false } : null));
          return;
        }
        setPendingNotifReply((prev) =>
          prev
            ? {
                ...prev,
                draftReply: spoken,
                stage: "confirm",
                listening: false,
              }
            : null
        );
        // Repeat aloud for mandatory voice confirmation before sending
        await speakTransientText(
          `क्या ${pendingNotifReply.sender} को यही संदेश भेज दूँ: "${spoken}"? कृपया कन्फर्म या रद्द करें।`
        );
      };
      rec.onerror = () => {
        setPendingNotifReply((prev) => (prev ? { ...prev, listening: false } : null));
      };
      rec.onend = () => {
        setPendingNotifReply((prev) => (prev ? { ...prev, listening: false } : null));
      };
      rec.start();
    } catch {
      setPendingNotifReply((prev) => (prev ? { ...prev, listening: false } : null));
    }
  }, [pendingNotifReply, showSaveToast, speakTransientText]);

  const confirmSendNotificationReply = useCallback(async () => {
    if (!pendingNotifReply || !pendingNotifReply.draftReply.trim()) return;
    const target = pendingNotifReply;
    setPendingNotifReply(null);

    const exec = await runPermittedPhoneTool(
      "phone_send_message",
      {
        app: target.sendApp,
        recipient: target.sender,
        message: target.draftReply.trim(),
      },
      devicePermissionsRef.current,
      true
    );

    appendActionLog({
      action: "Notification Voice Reply",
      details: exec.summary,
      status: exec.status,
    });

    if (exec.status === "executed") {
      showSaveToast(`${target.sender} को जवाब तैयार कर दिया गया ✓`);
      await speakTransientText(`जी, ${target.sender} को जवाब भेजने के लिए खोल दिया है।`);
    } else {
      showSaveToast(exec.toolResponse?.message || "Permissions में Touch ON करें।");
      await speakTransientText("जवाब भेजने के लिए कृपया Permissions में Touch चालू करें।");
    }
  }, [appendActionLog, pendingNotifReply, showSaveToast, speakTransientText]);

  useEffect(() => {
    speakerSettingsRef.current = speakerSettings;
  }, [speakerSettings]);

  useEffect(() => {
    wakeWordRef.current = wakeWord;
  }, [wakeWord]);

  useEffect(() => {
    isSessionActiveRef.current = isSessionActive;
  }, [isSessionActive]);

  // Wake Word Foreground Service sync (Android native) + mic-contention pause/resume + web preview fallback
  useEffect(() => {
    if (!wakeWord.enabled) {
      if (isAndroidNative()) {
        void NativePhoneControl.stopWakeWord().catch(() => {});
      }
      return;
    }

    if (isAndroidNative()) {
      let handle: { remove: () => Promise<void> } | null = null;
      let cancelled = false;

      const triggerWake = (transcript: string) => {
        if (cancelled) return;
        if (isSessionActiveRef.current) return;
        // Single Voice Lock stays enforced automatically when LiveSessionManager starts
        showSaveToast(
          getLockedOwnerProfile(speakerSettingsRef.current) &&
            speakerSettingsRef.current.onlyOwnerMode &&
            !speakerSettingsRef.current.singleVoiceLockPaused
            ? `वेक वर्ड "${transcript || "सुहानी"}" — Voice Lock सक्रिय`
            : `वेक वर्ड "${transcript || "सुहानी"}" पहचाना गया`
        );
        void toggleListeningRef.current?.();
      };

      (async () => {
        try {
          handle = await NativePhoneControl.addListener("wakeWordDetected", (ev) => {
            triggerWake(ev?.transcript || "सुहानी");
          });
          await NativePhoneControl.startWakeWord();
          const pending = await NativePhoneControl.consumePendingWakeWord();
          if (pending?.detected) {
            triggerWake(pending.transcript || "सुहानी");
          }
        } catch (err: any) {
          showSaveToast(err?.message || "वेक वर्ड के लिए माइक अनुमति दें।");
        }
      })();

      return () => {
        cancelled = true;
        handle?.remove().catch(() => {});
      };
    }

    // Web preview fallback using browser SpeechRecognition (free, no paid API)
    if (typeof window === "undefined") return;
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec || isSessionActive) return;

    let stopped = false;
    let rec: any = null;
    try {
      rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "hi-IN";
      rec.onresult = (event: any) => {
        if (stopped || isSessionActiveRef.current) return;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const phrase = String(event.results[i]?.[0]?.transcript || "");
          if (matchesWakeWordPhrase(phrase)) {
            stopped = true;
            try { rec.stop(); } catch {}
            showSaveToast("वेक वर्ड \"सुहानी\" पहचाना गया");
            void toggleListeningRef.current?.();
            return;
          }
        }
      };
      rec.onend = () => {
        if (!stopped && wakeWordRef.current.enabled && !isSessionActiveRef.current) {
          setTimeout(() => {
            try { if (!stopped) rec.start(); } catch {}
          }, 500);
        }
      };
      rec.start();
    } catch {}

    return () => {
      stopped = true;
      try { rec?.stop(); } catch {}
    };
  }, [wakeWord.enabled, isSessionActive, showSaveToast]);

  // Pause Android wake word microphone while Live Voice session is active, resume when idle
  useEffect(() => {
    if (!isAndroidNative() || !wakeWord.enabled) return;
    if (isSessionActive) {
      void NativePhoneControl.pauseWakeWord().catch(() => {});
    } else {
      void NativePhoneControl.resumeWakeWord().catch(() => {});
    }
  }, [isSessionActive, wakeWord.enabled]);

  // First-time voice prompt when no Single Voice Lock is enrolled yet
  useEffect(() => {
    if (!config) return;
    if (getLockedOwnerProfile(speakerSettings)) return;
    if (voiceLockPromptSpokenRef.current) return;
    try {
      if (sessionStorage.getItem("suhani_voice_lock_prompt_shown") === "1") {
        voiceLockPromptSpokenRef.current = true;
        return;
      }
      sessionStorage.setItem("suhani_voice_lock_prompt_shown", "1");
    } catch {}
    voiceLockPromptSpokenRef.current = true;

    const promptText = "पहले अपनी आवाज़ लॉक कर लीजिए।";
    const timer = setTimeout(async () => {
      try {
        if (config.apiKey || config.serverUrl) {
          const audioBase64 = await getZoyaAudio(promptText, config);
          if (audioBase64) {
            await playPCM(audioBase64);
            return;
          }
        }
      } catch {}
      try {
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          const utter = new SpeechSynthesisUtterance(promptText);
          utter.lang = "hi-IN";
          utter.rate = 0.98;
          window.speechSynthesis.speak(utter);
        }
      } catch {}
    }, 900);

    return () => clearTimeout(timer);
  }, [config, speakerSettings]);

  const handleUpdateTopic = (newTopic: string) => {
    if (!config) return;
    const updatedConfig: AppConfig = {
      ...config,
      activeTopicOrScript: newTopic,
    };
    setConfig(updatedConfig);
    void persistAppConfig(updatedConfig);
    resetZoyaSession();
    if (liveSessionRef.current) {
      liveSessionRef.current.updateConfig(updatedConfig);
    }
  };

  const handleForceUpdateApp = async () => {
    setUpdatingPWA(true);
    try {
      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const reg of registrations) {
          await reg.unregister();
        }
      }
      if ("caches" in window) {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map((name) => caches.delete(name)));
      }
    } catch (e) {
      console.warn("Cache reset error:", e);
    } finally {
      window.location.reload();
    }
  };

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Create a blob URL. For a true PWA we might need IndexedDB for large videos,
      // but object URL is fine for current session.
      const url = URL.createObjectURL(file);
      setVideoSrc(url);
    }
  };

  const runVoiceOrAutomationCommand = useCallback(
    async (
      finalTranscript: string,
      options: { fromAutomation?: boolean } = {}
    ): Promise<{ ok: boolean; reply: string; skipAppendChat?: boolean }> => {
      if (!config) {
        return { ok: false, reply: "कॉन्फ़िगरेशन उपलब्ध नहीं है।" };
      }

      const commandResult = processCommand(finalTranscript, pendingWhatsAppRef.current);

      if (commandResult.matched && commandResult.phoneAction) {
        const toolRes = await handleVoiceToolExecution(
          commandResult.phoneAction.toolName,
          commandResult.phoneAction.args,
          options
        );
        const succeeded = toolRes.status === "success";
        return {
          ok: succeeded,
          reply:
            toolRes.spokenConfirmation ||
            toolRes.message ||
            toolRes.summary ||
            (succeeded ? "जी बॉस, मैंने काम कर दिया है।" : "काम पूरा नहीं हो सका।"),
        };
      }

      if (commandResult.matched && commandResult.memoryAction && !options.fromAutomation) {
        if (commandResult.memoryAction.type === "open_automation") {
          setShowAutomationDrawer(true);
          return { ok: true, reply: "जी, मैंने सुहानी का ऑटोमेशन पैनल खोल दिया है।" };
        }
        if (commandResult.memoryAction.type === "stage_automation") {
          const draft = commandResult.memoryAction.automation;
          const dangerCheck = detectBlockedAutomationAction(draft.actionText || draft.message);
          if (dangerCheck.blocked) {
            return { ok: false, reply: AUTOMATION_DANGEROUS_BLOCK_MESSAGE };
          }
          pendingAutomationRef.current = draft;
          setPendingAutomationDraft(draft);
          const summaryLabel = draft.type === "action" ? draft.actionText : draft.message;
          return {
            ok: true,
            reply: `जी बॉस, समय ${draft.time} बजे के लिए "${summaryLabel}" — यही काम तय समय पर करना है?`,
          };
        }
        const memExec = await executeMemoryAction(commandResult.memoryAction);
        return {
          ok: memExec.ok,
          reply: memExec.reply,
          skipAppendChat: commandResult.memoryAction.type === "clear_chat_history",
        };
      }

      if (commandResult.matched && commandResult.result) {
        const execResult = commandResult.result;
        if (execResult.pendingWhatsApp) {
          syncPendingWhatsApp(execResult.pendingWhatsApp);
        } else if (execResult.clearPendingWhatsApp) {
          syncPendingWhatsApp(null);
        }
        if (execResult.action) {
          triggerVoiceAction(execResult.action);
        }
        return {
          ok: execResult.ok,
          reply: execResult.fallbackReply || "जी बिल्कुल! मैंने कर दिया है।",
        };
      }

      const chatResult = await getZoyaResponse(finalTranscript, messagesRef.current, config);
      let fallbackActionReply = "";
      let toolFailed = false;
      let anyPhoneToolCalled = false;

      if (chatResult.functionCalls.length > 0) {
        for (const call of chatResult.functionCalls) {
          if (
            call.name.startsWith("phone_") ||
            call.name === "open_brain" ||
            call.name === "save_personal_memory" ||
            call.name === "add_standing_rule" ||
            call.name === "remove_standing_rule" ||
            call.name === "add_task_memory" ||
            call.name === "clear_chat_history" ||
            call.name === "record_game_learning" ||
            call.name === "confirm_dangerous_phone_action" ||
            call.name === "cancel_dangerous_phone_action" ||
            call.name === "stage_automation" ||
            call.name === "confirm_schedule_automation" ||
            call.name === "cancel_schedule_automation"
          ) {
            if (call.name.startsWith("phone_")) anyPhoneToolCalled = true;
            const toolRes = await handleVoiceToolExecution(call.name, call.args || {}, options);
            if (toolRes.spokenConfirmation) fallbackActionReply = toolRes.spokenConfirmation;
            else if (toolRes.message) fallbackActionReply = toolRes.message;
            else if (toolRes.summary) fallbackActionReply = toolRes.summary;
            if (
              toolRes.status === "blocked_by_permission" ||
              toolRes.status === "blocked_dangerous_automation" ||
              toolRes.status === "blocked" ||
              toolRes.status === "error"
            ) {
              toolFailed = true;
            }
            continue;
          }

          const execResult = executeVoiceToolCall(
            call.name,
            call.args || {},
            pendingWhatsAppRef.current
          );
          if (execResult.pendingWhatsApp) {
            syncPendingWhatsApp(execResult.pendingWhatsApp);
          } else if (execResult.clearPendingWhatsApp) {
            syncPendingWhatsApp(null);
          }
          if (execResult.action) {
            triggerVoiceAction(execResult.action);
          }
          if (execResult.fallbackReply) {
            fallbackActionReply = execResult.fallbackReply;
          }
          if (!execResult.ok) toolFailed = true;
        }
      }

      const reply =
        fallbackActionReply ||
        chatResult.text.trim() ||
        "हाँ जी, मैं सुहानी यहीं हूँ आपके साथ।";

      if (options.fromAutomation && !anyPhoneToolCalled && chatResult.functionCalls.length === 0) {
        return {
          ok: false,
          reply: "इस काम के लिए फ़ोन कंट्रोल कमांड पहचान में नहीं आया।",
        };
      }

      return { ok: !toolFailed, reply };
    },
    [config, executeMemoryAction, handleVoiceToolExecution, syncPendingWhatsApp, triggerVoiceAction]
  );

  const handleTextCommand = useCallback(async (finalTranscript: string) => {
    if (!finalTranscript.trim() || !config) {
      setAppState("idle");
      return;
    }

    setMessages((prev) => [...prev, { id: Date.now().toString(), sender: "user", text: finalTranscript }]);

    // If live session is active, send text through it
    if (isSessionActive && liveSessionRef.current) {
      liveSessionRef.current.sendText(finalTranscript);
      return;
    }

    setAppState("processing");

    // 0a. If a staged automation is waiting for confirmation ("यही काम तय समय पर करना है?")
    if (pendingAutomationRef.current) {
      if (/^(?:हाँ|हां|जी\s*हाँ|यही|यही\s*करना\s*है|सेव\s*करो|कन्फर्म|haan|han|yes|yahi|confirm|save|ok|okay)\b/i.test(finalTranscript.trim())) {
        const res = await confirmAndSaveStagedAutomation(pendingAutomationRef.current);
        setMessages((prev) => [...prev, { id: Date.now().toString() + "-s", sender: "suhani", text: res.reply }]);
        if (!isMuted) {
          setAppState("speaking");
          const audioBase64 = await getZoyaAudio(res.reply, config);
          if (audioBase64) await playPCM(audioBase64, isMuted ? 0 : volume);
        }
        setAppState("idle");
        return;
      }
      if (/^(?:नहीं|मत|रद्द|कैंसिल|छोड़ो|nahi|no|cancel|mat|stop)\b/i.test(finalTranscript.trim())) {
        pendingAutomationRef.current = null;
        setPendingAutomationDraft(null);
        const reply = "ठीक है बॉस, मैंने वह ऑटोमेशन रद्द कर दिया है।";
        setMessages((prev) => [...prev, { id: Date.now().toString() + "-s", sender: "suhani", text: reply }]);
        if (!isMuted) {
          setAppState("speaking");
          const audioBase64 = await getZoyaAudio(reply, config);
          if (audioBase64) await playPCM(audioBase64, isMuted ? 0 : volume);
        }
        setAppState("idle");
        return;
      }
    }

    // 0b. If a dangerous phone action is waiting for voice confirmation, handle verbal confirm/cancel
    if (pendingDangerousRef.current) {
      if (/^(haan|han|yes|confirm|करो|हाँ|कन्फर्म|हां कन्फर्म करो|ok|okay)\b/i.test(finalTranscript.trim())) {
        const res = await handleVoiceToolExecution("confirm_dangerous_phone_action", {});
        const reply = res.status === "success" ? "जी, मैंने वह काम पूरा कर दिया है।" : (res.message || "कार्य पूरा नहीं हो सका।");
        setMessages((prev) => [...prev, { id: Date.now().toString() + "-s", sender: "suhani", text: reply }]);
        if (!isMuted) {
          setAppState("speaking");
          const audioBase64 = await getZoyaAudio(reply, config);
          if (audioBase64) await playPCM(audioBase64, isMuted ? 0 : volume);
        }
        setAppState("idle");
        return;
      }
      if (/^(nahi|no|cancel|रद्द|नहीं|मत करो|stop)\b/i.test(finalTranscript.trim())) {
        await handleVoiceToolExecution("cancel_dangerous_phone_action", {});
        const reply = "ठीक है, मैंने वह काम रद्द कर दिया है।";
        setMessages((prev) => [...prev, { id: Date.now().toString() + "-s", sender: "suhani", text: reply }]);
        if (!isMuted) {
          setAppState("speaking");
          const audioBase64 = await getZoyaAudio(reply, config);
          if (audioBase64) await playPCM(audioBase64, isMuted ? 0 : volume);
        }
        setAppState("idle");
        return;
      }
    }

    const result = await runVoiceOrAutomationCommand(finalTranscript, { fromAutomation: false });
    if (!result.skipAppendChat) {
      setMessages((prev) => [
        ...prev,
        { id: Date.now().toString() + "-s", sender: "suhani", text: result.reply },
      ]);
    }
    if (!isMuted) {
      setAppState("speaking");
      const audioBase64 = await getZoyaAudio(result.reply, config);
      if (audioBase64) {
        await playPCM(audioBase64, isMuted ? 0 : volume);
      }
    }
    setAppState("idle");
  }, [isMuted, volume, isSessionActive, config, confirmAndSaveStagedAutomation, handleVoiceToolExecution, runVoiceOrAutomationCommand]);

  const handleIncomingAutomationEvent = useCallback(
    async (ev: any) => {
      if (!ev || typeof ev !== "object" || !ev.type) return;
      if (!String(ev.type).startsWith("automation_")) return;

      const dedupeKey = ev.runId || `${ev.type}:${ev.id || "none"}:${Math.floor(Date.now() / 4000)}`;
      if (processedAutomationRunsRef.current.has(dedupeKey)) {
        return;
      }
      processedAutomationRunsRef.current.add(dedupeKey);
      if (processedAutomationRunsRef.current.size > 100) {
        const first = processedAutomationRunsRef.current.values().next().value;
        if (first) processedAutomationRunsRef.current.delete(first);
      }

      const sendResultToServer = async (
        id: string,
        status: AutomationResultStatus,
        details: string
      ) => {
        if (!id) return;
        try {
          if (automationWsRef.current && automationWsRef.current.readyState === WebSocket.OPEN) {
            automationWsRef.current.send(
              JSON.stringify({
                type: "automation_action_result",
                id,
                status,
                details,
              })
            );
          } else if (liveSessionRef.current) {
            liveSessionRef.current.sendAutomationResult(id, status, details);
          }
        } catch {}
        if (hasMemoryAuthHeader()) {
          try {
            await reportAutomationResult(id, status, details, config?.serverUrl);
          } catch {}
        }
        setAutomationRefreshKey((k) => k + 1);
      };

      if (ev.type === "automation_blocked" || ev.type === "automation_notice") {
        const reason = String(ev.message || ev.reason || AUTOMATION_DANGEROUS_BLOCK_MESSAGE);
        const noticeStatus: AutomationResultStatus =
          ev.status === "सफल" || ev.status === "असफल" || ev.status === "रोका गया"
            ? ev.status
            : "रोका गया";
        appendActionLog({
          action: `Automation (${noticeStatus})`,
          details: reason,
          status: noticeStatus === "सफल" ? "executed" : "blocked_by_permission",
          dangerous: noticeStatus === "रोका गया",
        });
        sendAppNotification(String(ev.title || "सुहानी: काम रोका गया"), reason, noticeStatus);
        await speakAutomationText(reason);
        setAutomationRefreshKey((k) => k + 1);
        return;
      }

      if (ev.type === "automation_message" || ev.type === "automation_reminder") {
        const spokenText =
          ev.type === "automation_reminder"
            ? `बॉस, यह याद दिलाने का समय हो गया है: ${ev.message || ev.title || ""}`
            : String(ev.message || ev.title || "तय समय का संदेश");
        appendActionLog({
          action: `Automation (${ev.type === "automation_reminder" ? "रिमाइंडर" : "संदेश"})`,
          details: spokenText,
          status: "executed",
        });
        sendAppNotification(
          ev.type === "automation_reminder" ? "सुहानी: रिमाइंडर" : "सुहानी: संदेश",
          spokenText,
          "सफल"
        );
        await speakAutomationText(spokenText);
        if (ev.id) {
          await sendResultToServer(String(ev.id), "सफल", spokenText);
        }
        return;
      }

      if (ev.type === "automation_action") {
        await executeAutomationAction(
          {
            id: String(ev.id || ""),
            runId: ev.runId ? String(ev.runId) : undefined,
            title: ev.title ? String(ev.title) : undefined,
            actionText: String(ev.actionText || ""),
            time: ev.time ? String(ev.time) : undefined,
          },
          {
            getPermissions: () => devicePermissionsRef.current,
            isAutomationPhoneControlEnabled: () => automationPhoneControlRef.current,
            getServiceStatus: () => NativePhoneControl.getServiceStatus(),
            isAndroidNative: () => isAndroidNative(),
            executeViaVoiceCommandPath: async (actionText) => {
              const res = await runVoiceOrAutomationCommand(actionText, { fromAutomation: true });
              return { ok: res.ok, reply: res.reply };
            },
            speak: speakAutomationText,
            notify: sendAppNotification,
            appendActionLog,
            reportResult: sendResultToServer,
          }
        );
      }
    },
    [appendActionLog, config?.serverUrl, runVoiceOrAutomationCommand, sendAppNotification, speakAutomationText]
  );

  // Dedicated background WebSocket listener for scheduled automations
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      try {
        const wsUrl = getAutomationWsEndpoint(config?.serverUrl);
        ws = new WebSocket(wsUrl);
        automationWsRef.current = ws;

        ws.onopen = () => {
          if (disposed) {
            try {
              ws?.close();
            } catch {}
          }
        };

        ws.onmessage = (event) => {
          try {
            const parsed = JSON.parse(String(event.data || "{}"));
            handleIncomingAutomationEvent(parsed);
          } catch {}
        };

        ws.onclose = () => {
          if (automationWsRef.current === ws) {
            automationWsRef.current = null;
          }
          if (!disposed) {
            reconnectTimer = setTimeout(connect, 4000);
          }
        };

        ws.onerror = () => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.close();
            } catch {}
          }
        };
      } catch {
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 5000);
        }
      }
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.close();
        } catch {}
      }
      if (automationWsRef.current === ws) {
        automationWsRef.current = null;
      }
    };
  }, [config?.serverUrl, handleIncomingAutomationEvent]);

  useEffect(() => {
    return () => {
      if (actionDismissTimerRef.current) {
        clearTimeout(actionDismissTimerRef.current);
      }
      if (automationNoticeTimerRef.current) {
        clearTimeout(automationNoticeTimerRef.current);
      }
      if (settingsToastTimerRef.current) {
        clearTimeout(settingsToastTimerRef.current);
      }
      if (speakerStatusTimerRef.current) {
        clearTimeout(speakerStatusTimerRef.current);
      }
      if (liveSessionRef.current) {
        liveSessionRef.current.stop();
      }
    };
  }, []);

  const toggleListening = async () => {
    // If active or currently reconnecting, clicking cancels/ends cleanly
    if (isSessionActive || appState === "reconnecting") {
      setIsSessionActive(false);
      setIsMicHearing(false);
      if (liveSessionRef.current) {
        liveSessionRef.current.stop();
        liveSessionRef.current = null;
      }
      setAppState("idle");
      resetZoyaSession();
      return;
    }

    if (!config) return;

    // Enforce Settings > Permissions > Mic toggle strictly
    if (!devicePermissionsRef.current.mic) {
      appendActionLog({
        action: "mic_session",
        details: "Blocked starting voice session because Mic toggle is OFF in Settings > Permissions",
        status: "blocked_by_permission",
      });
      setShowPermissionsModal(true);
      return;
    }

    setConnectionError(null);

    // Ensure Android SharedPreferences hydration finished before starting live session
    if (isAndroidNative() && !nativeConfigHydratedRef.current && nativeLoadPromiseRef.current) {
      try {
        await Promise.race([
          nativeLoadPromiseRef.current,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
        ]);
      } catch {}
    }

    const latestConfig = configRef.current || config;
    const effectiveConfig: AppConfig = {
      ...latestConfig,
      apiKey: sanitizeApiKey(latestConfig.apiKey) || getSavedApiKey() || undefined,
      serverUrl: latestConfig.serverUrl || getSavedServerUrl() || undefined,
    };

    // Stop and clear any previous session instance to prevent overlapping audio
    if (liveSessionRef.current) {
      liveSessionRef.current.stop();
      liveSessionRef.current = null;
    }

    try {
      setIsSessionActive(true);
      resetZoyaSession();

      const session = new LiveSessionManager({
        ...effectiveConfig,
        voicePurification,
        speakerSettings,
      });
      session.isMuted = isMuted;
      liveSessionRef.current = session;

      session.onStateChange = (state) => {
        setAppState(state);
        if (state === "idle") {
          setIsSessionActive(false);
          setLiveSpeakerStatus(null);
        } else {
          setIsSessionActive(true);
        }
      };

      session.onSpeakerDetected = (status) => {
        setLiveSpeakerStatus(status);
        if (speakerStatusTimerRef.current) clearTimeout(speakerStatusTimerRef.current);
        speakerStatusTimerRef.current = setTimeout(() => {
          setLiveSpeakerStatus(null);
        }, 2800);
      };

      session.onError = (err) => {
        if (err?.reason === "Missing API Key") {
          console.warn("Live session requires API key or server URL:", err.message);
        } else {
          console.error("Live session encountered error:", err);
        }
        setConnectionError(err);
        setIsSessionActive(false);
        setAppState("idle");
        setLiveSpeakerStatus(null);
        if (liveSessionRef.current) {
          liveSessionRef.current.stop();
          liveSessionRef.current = null;
        }
      };

      session.onMessage = (sender, text) => {
        if (sender !== "suhani") return; // Keep live voice input transcription hidden from screen
        setMessages((prev) => [...prev, { id: Date.now().toString() + "-" + sender, sender, text }]);
      };

      session.onSpeechCorrectionDetected = (mistakeText) => {
        if (config.serverUrl && mistakeText) {
          void addLearningEntry({ type: "mistakes", text: mistakeText }, config.serverUrl).catch(
            () => {}
          );
        }
      };

      session.onAction = (action) => {
        triggerVoiceAction(action);
      };

      session.onMemoryToolCall = async (name, args) => {
        return handleVoiceToolExecution(name, args);
      };

      session.onAutomationEvent = (ev) => {
        handleIncomingAutomationEvent(ev);
      };

      session.onPendingWhatsAppChange = (pending) => {
        pendingWhatsAppRef.current = pending;
        setPendingWhatsApp(pending);
      };

      session.onAudioLevel = (level) => {
        if (level > 0.012) {
          setIsMicHearing(true);
        } else if (level < 0.005) {
          setIsMicHearing(false);
        }
      };

      await session.start();
    } catch (e: any) {
      const micDenied = isMicPermissionDeniedError(e);
      if (micDenied) {
        console.warn("Microphone access denied:", e?.message || e);
      } else {
        console.error("Failed to start session", e);
      }
      setIsSessionActive(false);
      setAppState("idle");

      // Check if mic error
      if (micDenied) {
        setShowPermissionModal(true);
      } else {
        setConnectionError({
          message: e?.message || "Session start nahi ho saka. Kripya internet ya API Key check karein.",
          isFatal: false,
          reason: e?.name || "Initialization Error",
        });
      }
    }
  };

  toggleListeningRef.current = toggleListening;

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) return;

    handleTextCommand(textInput);
    setTextInput("");
    setShowTextInput(false);
  };

  if (!config) {
    return <SetupScreen onComplete={handleConfigComplete} />;
  }

  return (
    <div
      className="h-[100dvh] w-screen bg-[#0A0C10] text-white flex flex-col items-center justify-between font-sans relative overflow-hidden m-0 p-0"
      onClick={() => {
        setMenuOpen(false);
        setShowVolumeSlider(false);
      }}
    >
      {showSettings && (
        <SetupScreen
          initialConfig={config}
          onComplete={handleConfigComplete}
          onCancel={() => setShowSettings(false)}
        />
      )}
      <SpecificationModal
        isOpen={showSpecsModal}
        onClose={() => setShowSpecsModal(false)}
        isUpdateAvailable={updateInfo.isUpdateAvailable}
        latestVersion={updateInfo.latestVersion}
      />
      {showPermissionModal && (
        <PermissionModal
          assistantName={config?.assistantName}
          onClose={() => setShowPermissionModal(false)}
          onRetry={() => {
            setShowPermissionModal(false);
            void toggleListening();
          }}
          onOpenTextChat={() => {
            setShowPermissionModal(false);
            setShowTextInput(true);
          }}
        />
      )}
      <ConnectionErrorModal
        error={connectionError}
        assistantName={config?.assistantName}
        onClose={() => setConnectionError(null)}
        onOpenSettings={() => {
          setConnectionError(null);
          setShowSettings(true);
        }}
        onRetry={() => {
          setConnectionError(null);
          toggleListening();
        }}
        onOpenTextChat={() => {
          setConnectionError(null);
          setShowTextInput(true);
        }}
      />
      <AnimatePresence>
        {settingsSavedToast && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className="fixed top-16 left-1/2 -translate-x-1/2 z-[80] px-4 py-2.5 rounded-xl bg-emerald-600/95 border border-emerald-300/40 text-white text-xs sm:text-sm font-medium shadow-xl pointer-events-none whitespace-nowrap"
          >
            {settingsSavedToast}
          </motion.div>
        )}
      </AnimatePresence>
      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl bg-[#181A22] p-8 border border-white/10 shadow-2xl flex flex-col items-center text-center gap-6">
            <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mb-2">
              <Download size={32} className="text-cyan-400" />
            </div>
            <div>
              <h3 className="text-xl font-medium text-white mb-2">Install on iOS</h3>
              <p className="text-sm text-white/60 leading-relaxed">
                To install {config?.assistantName || "your companion"} on your iPhone or iPad:<br/><br/>
                1. Tap the <strong>Share</strong> button in the Safari toolbar at the bottom.<br/>
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
            </div>
            <button
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-3 mt-2 rounded-xl bg-white/10 hover:bg-white/20 transition-colors text-white font-medium"
            >
              Close
            </button>
          </div>
        </div>
      )}
      {showAndroidGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl bg-[#181A22] p-8 border border-white/10 shadow-2xl flex flex-col items-center text-center gap-6">
            <div className="w-16 h-16 bg-white/5 rounded-full flex items-center justify-center mb-2">
              <Download size={32} className="text-cyan-400" />
            </div>
            <div>
              <h3 className="text-xl font-medium text-white mb-2">Install App</h3>
              <p className="text-sm text-white/60 leading-relaxed">
                To install {config?.assistantName || "your companion"} on your device:<br/><br/>
                1. Tap the <strong>Browser Menu</strong> (three dots ⋮) at the top right.<br/>
                2. Tap <strong>Install app</strong> or <strong>Add to Home Screen</strong>.
              </p>
            </div>
            <button
              onClick={() => setShowAndroidGuide(false)}
              className="w-full py-3 mt-2 rounded-xl bg-white/10 hover:bg-white/20 transition-colors text-white font-medium"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <header
        className={`w-full flex justify-between items-center relative ${
          menuOpen ? "z-[70]" : "z-30"
        } shrink-0 px-6 py-6 md:px-12 md:py-8`}
      >
        <h1 className="text-xl md:text-2xl font-light tracking-[0.3em] uppercase opacity-90 text-white/90">
          {config.assistantName.split('').join('.')}
        </h1>

        <div className="flex items-center gap-3">
          {/* Topic & Script Direct Button */}
          <button
            onClick={() => setShowTopicModal(true)}
            className="p-3 rounded-[14px] bg-[#181A22] hover:bg-[#252836] transition-colors border border-white/5 shadow-lg relative text-white/80 hover:text-white"
            title="Topic & Script Focus"
          >
            <ScrollText size={20} className={config?.activeTopicOrScript?.trim() ? "text-amber-400" : "opacity-80 text-white"} />
            {config?.activeTopicOrScript?.trim() && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-amber-400 shadow-sm shadow-amber-400/50" />
            )}
          </button>

          {/* Menu Dropdown */}
          <div className="relative z-50">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen(!menuOpen);
              }}
              aria-expanded={menuOpen}
              aria-label="Settings Menu"
              className="p-3 rounded-[14px] bg-[#181A22] hover:bg-[#252836] transition-colors border border-white/5 shadow-lg relative cursor-pointer"
              title={updateInfo.isUpdateAvailable ? "Settings (New Update Available!)" : "Settings"}
            >
              <Settings size={20} className="opacity-80 text-white" />

              {/* Red Notification Dot for New Update */}
              {updateInfo.isUpdateAvailable && (
                <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5" title="New update available!">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-rose-600 border-2 border-[#12141F]"></span>
                </span>
              )}
            </button>

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -10 }}
                  transition={{ duration: 0.15 }}
                  className="absolute right-0 top-full mt-2 w-56 bg-[#0B0F17] border border-cyan-400/30 rounded-xl shadow-[0_14px_45px_rgba(0,0,0,0.92),0_0_24px_rgba(34,211,238,0.14)] py-1 z-[70] max-h-[calc(100dvh-6.5rem)] overflow-y-auto overscroll-contain"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setShowSpecsModal(true);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-cyan-300 hover:bg-white/5 transition-colors flex items-center justify-between border-b border-white/5 cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="relative">
                        <Cpu size={16} className="text-cyan-400" />
                        {/* Red Dot on Specification Icon */}
                        {updateInfo.isUpdateAvailable && (
                          <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-[#181A22] animate-pulse" />
                        )}
                      </div>
                      <span>Specification</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {updateInfo.isUpdateAvailable ? (
                        <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/25 text-rose-300 border border-rose-500/40 shadow-sm animate-pulse">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
                          NEW
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 font-semibold">
                          {APP_VERSION_INFO.version}
                        </span>
                      )}
                    </div>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setMemoryInitialTab("personal");
                      setMemoryPendingNotice(null);
                      setShowMemoryDrawer(true);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-cyan-300 hover:bg-cyan-500/10 transition-colors flex items-center gap-3 border-b border-white/5 cursor-pointer"
                  >
                    <Brain size={16} className="text-cyan-400" />
                    <span>Brain & Memory</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setShowPermissionsModal(true);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-cyan-200 hover:bg-cyan-500/10 transition-colors flex items-center gap-3 border-b border-white/5 cursor-pointer"
                  >
                    <Shield size={16} className="text-cyan-400" />
                    <span>Permissions</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setShowAutomationDrawer(true);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-cyan-200 hover:bg-cyan-500/10 transition-colors flex items-center gap-3 border-b border-white/5 cursor-pointer"
                  >
                    <Clock size={16} className="text-cyan-400" />
                    <span>Automation</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setShowSettings(true);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-white/90 hover:bg-white/5 transition-colors flex items-center gap-3 cursor-pointer"
                  >
                    <Edit3 size={16} className="text-orange-400" />
                    <span>Personalised</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setShowSettings(true);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-white/90 hover:bg-white/5 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <span className="flex items-center gap-3">
                      <Key size={16} className="text-violet-400" />
                      <span>Your API Key</span>
                    </span>
                    {config?.apiKey && (
                      <span className="text-[10px] text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                        Saved
                      </span>
                    )}
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setShowVoiceModal(true);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-white/90 hover:bg-white/5 transition-colors flex items-center gap-3 border-t border-white/5"
                  >
                    <Volume2 size={16} className="text-pink-400" />
                    <div className="flex-1 flex items-center justify-between">
                      <span>Voice / आवाज़</span>
                      <span className="text-[10px] text-pink-300 font-medium px-2 py-0.5 rounded-full bg-pink-500/15 border border-pink-500/25">
                        {config?.voiceName || "Kore"}
                      </span>
                    </div>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setShowTopicModal(true);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-white/90 hover:bg-white/5 transition-colors flex items-center gap-3 border-t border-white/5"
                  >
                    <ScrollText size={16} className="text-amber-400" />
                    <div className="flex-1 flex items-center justify-between">
                      <span>Topic & Script</span>
                      {config?.activeTopicOrScript?.trim() && (
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                      )}
                    </div>
                  </button>
                  {!isInstalled && (
                    <button
                      onClick={async () => {
                        if (isIOS) {
                          setShowIOSGuide(true);
                        } else {
                          const success = await install();
                          if (!success && !isInstallable) {
                            setShowAndroidGuide(true);
                          }
                        }
                        setMenuOpen(false);
                      }}
                      className="w-full text-left px-4 py-3 text-sm text-cyan-400 hover:bg-white/5 transition-colors flex items-center gap-3 border-t border-white/5"
                    >
                      <Download size={16} />
                      Install App
                    </button>
                  )}

                  {/* Video Upload Label disguised as a button */}
                  <label className="w-full text-left px-4 py-3 text-sm text-white/90 hover:bg-white/5 transition-colors flex items-center gap-3 cursor-pointer border-t border-white/5">
                    <input
                      type="file"
                      accept="video/*"
                      className="hidden"
                      onChange={(e) => {
                        handleVideoUpload(e);
                        setMenuOpen(false);
                      }}
                    />
                    <Video size={16} className="text-pink-400" />
                    {videoSrc ? "Change Video" : "Upload Video"}
                  </label>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      handleForceUpdateApp();
                    }}
                    disabled={updatingPWA}
                    className="w-full text-left px-4 py-3 text-sm text-emerald-400 hover:bg-white/5 transition-colors flex items-center gap-3 border-t border-white/5"
                    title="Force refresh to the newest version and clear mobile cache"
                  >
                    <RefreshCw size={16} className={updatingPWA ? "animate-spin" : ""} />
                    <span>{updatingPWA ? "Updating..." : "Update / Refresh App"}</span>
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setMemoryInitialTab("personal");
                      setShowMemoryDrawer(true);
                    }}
                    className="w-full text-left px-4 py-3 text-sm text-red-400 hover:bg-white/5 transition-colors flex items-center gap-3 border-t border-white/5"
                  >
                    <Trash2 size={16} />
                    Clear Memory
                  </button>
                  {videoSrc && (
                    <button
                      onClick={() => {
                        setVideoSrc(null);
                        localStorage.removeItem("zoya_video_bg");
                        setMenuOpen(false);
                      }}
                      className="w-full text-left px-4 py-3 text-sm text-red-400 hover:bg-white/5 transition-colors flex items-center gap-3 border-t border-white/5"
                    >
                      <Video size={16} />
                      Remove Video
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      {/* Video Background (Only when videoSrc is set) */}
      {videoSrc && (
        <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden bg-black flex items-center justify-center">
          {/* Blurred background layer for aspect ratio fill */}
          <video
            ref={bgVideoRef}
            src={videoSrc}
            loop
            muted={true}
            playsInline
            className="absolute inset-0 w-full h-full object-cover opacity-40 blur-2xl scale-110"
          />
          {/* Main video layer contained */}
          <video
            ref={mainVideoRef}
            src={videoSrc}
            loop
            muted={true}
            playsInline
            className="relative w-full h-full object-contain opacity-90 z-10"
          />
        </div>
      )}

      {/* Main Content - Visualizer Card */}
      <main className="flex-1 w-full flex flex-col items-center justify-center px-6 relative z-10">

        {/* Status Text (Top of Card) */}
        <div className="absolute top-4 w-full flex justify-center z-20 pointer-events-none">
          <AnimatePresence>
            {appState === "processing" && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="flex items-center gap-2 text-cyan-400 text-sm md:text-base italic bg-black/60 px-4 py-2 rounded-full backdrop-blur-md border border-cyan-500/20 shadow-lg"
              >
                <Loader2 size={16} className="animate-spin" />
                <span>सुहानी सोच रही है...</span>
              </motion.div>
            )}
            {appState === "listening" && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="flex items-center gap-2 text-emerald-400 text-sm md:text-base italic bg-black/60 px-4 py-2 rounded-full backdrop-blur-md border border-emerald-500/20 shadow-lg"
              >
                <div className={`w-2.5 h-2.5 rounded-full transition-all duration-200 ${isMicHearing ? "bg-emerald-300 scale-125 shadow-[0_0_12px_#34d399]" : "bg-emerald-400 animate-pulse"}`} />
                <span>{isMicHearing ? "सुहानी आपकी बात सुन रही है..." : "सुहानी सुन रही है..."}</span>
              </motion.div>
            )}
            {appState === "speaking" && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="flex items-center gap-2 text-pink-400 text-sm md:text-base italic bg-black/60 px-4 py-2 rounded-full backdrop-blur-md border border-pink-500/20 shadow-lg"
              >
                <Volume2 size={16} className="animate-pulse" />
                <span>सुहानी बोल रही है...</span>
              </motion.div>
            )}
            {appState === "reconnecting" && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="flex items-center gap-2 text-amber-300 text-sm md:text-base italic bg-black/75 px-4 py-2 rounded-full backdrop-blur-md border border-amber-500/30 shadow-lg shadow-amber-500/10 pointer-events-auto cursor-pointer"
                onClick={toggleListening}
                title="Tap to cancel reconnecting"
              >
                <Loader2 size={16} className="animate-spin text-amber-400" />
                <span>सुहानी दोबारा कनेक्ट हो रही है ({liveSessionRef.current?.reconnectAttempts || 1}/3)...</span>
                <span className="text-[11px] text-white/50 not-italic ml-1">(Tap to cancel)</span>
              </motion.div>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {isSessionActive && liveSpeakerStatus && liveSpeakerStatus.kind !== "silence" && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                className="absolute top-12 flex flex-col items-center gap-1.5"
              >
                <div
                  className={`text-[11px] font-mono px-3 py-1 rounded-full border backdrop-blur-md shadow-md ${
                    liveSpeakerStatus.kind === "ignore_other_speaker"
                      ? "bg-cyan-950/85 border-cyan-300/70 text-cyan-100 shadow-[0_0_22px_rgba(34,211,238,0.5)] animate-pulse"
                      : liveSpeakerStatus.kind === "noise_rejected"
                      ? "bg-amber-950/75 border-amber-400/40 text-amber-200"
                      : liveSpeakerStatus.kind === "allow_owner"
                      ? "bg-cyan-950/75 border-cyan-400/50 text-cyan-200"
                      : "bg-black/65 border-cyan-400/35 text-cyan-200"
                  }`}
                >
                  {liveSpeakerStatus.label}
                </div>
                {liveSpeakerStatus.kind === "ignore_other_speaker" &&
                  (liveSpeakerStatus.blockedRepeatCount || 0) >= 5 &&
                  speakerSettings.onlyOwnerMode &&
                  !speakerSettings.singleVoiceLockPaused && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleChangeSpeakerSettings({
                          ...speakerSettings,
                          singleVoiceLockPaused: true,
                        });
                      }}
                      className="pointer-events-auto text-[11px] font-bold px-3 py-1 rounded-full bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-300/60 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.3)] cursor-pointer transition-colors"
                    >
                      फ़िल्टर अस्थायी बंद करो
                    </button>
                  )}
              </motion.div>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {!getLockedOwnerProfile(speakerSettings) && !voiceLockPromptDismissed && !isSessionActive && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                className="pointer-events-auto absolute top-12 flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#061019]/90 border border-cyan-400/45 shadow-[0_0_20px_rgba(34,211,238,0.2)] text-xs text-cyan-100"
              >
                <span>पहले अपनी आवाज़ लॉक कर लीजिए।</span>
                <button
                  type="button"
                  onClick={() => setShowVoiceModal(true)}
                  className="px-2.5 py-0.5 rounded-full bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-[11px] cursor-pointer"
                >
                  लॉक करें
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceLockPromptDismissed(true)}
                  className="text-white/45 hover:text-white text-[11px] cursor-pointer px-1"
                  aria-label="Dismiss"
                >
                  ✕
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* The Card - Only show if NO video */}
        {!videoSrc && (
          <div
            onClick={toggleListening}
            title={isSessionActive ? "Tap to end session" : "Tap to speak"}
            className={`w-full max-w-[400px] aspect-[4/5] rounded-[32px] bg-[#181A22] border shadow-2xl relative overflow-hidden flex items-center justify-center cursor-pointer transition-all hover:scale-[1.01] active:scale-[0.99] ${
              isSessionActive && liveSpeakerStatus?.kind === "ignore_other_speaker"
                ? "border-cyan-300/75 shadow-[0_0_40px_rgba(34,211,238,0.45),inset_0_0_28px_rgba(34,211,238,0.2)]"
                : "border-white/5"
            }`}
          >
            {isSessionActive && liveSpeakerStatus?.kind === "ignore_other_speaker" && (
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-cyan-500/10 via-transparent to-cyan-300/15 animate-pulse z-10" />
            )}
            <Visualizer state={appState} assistantName={config.assistantName} />
          </div>
        )}
      </main>

      {/* Footer Controls */}
      <footer className="w-full flex flex-col items-center justify-center pb-8 md:pb-12 pt-6 px-6 z-20 shrink-0 gap-6">
        <AnimatePresence>
          {showTextInput && (
            <motion.form
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              onSubmit={handleTextSubmit}
              className="w-full max-w-md flex items-center gap-2 bg-white/5 border border-white/10 rounded-full p-1 pl-4 backdrop-blur-md shadow-2xl"
            >
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={`Type a message to ${config.assistantName}...`}
                className="flex-1 bg-transparent border-none outline-none text-white placeholder:text-white/30 text-sm"
                autoFocus
              />
              <button
                type="submit"
                disabled={!textInput.trim()}
                className="p-2 rounded-full bg-violet-500 hover:bg-violet-600 disabled:opacity-50 disabled:hover:bg-violet-500 transition-colors"
              >
                <Send size={16} />
              </button>
            </motion.form>
          )}
        </AnimatePresence>

        <div className="w-full max-w-sm flex items-center justify-center gap-4">
          <button
            onClick={toggleListening}
            className={`
              flex-1 relative flex items-center justify-center gap-2 py-4 md:py-5 rounded-3xl font-medium tracking-wide transition-all duration-300 shadow-xl
              ${
                isSessionActive
                  ? "bg-red-500/20 text-red-400 border border-red-500/50 hover:bg-red-500/30"
                  : "bg-[#252836] text-white border border-white/5 hover:bg-[#2C2F3F]"
              }
            `}
          >
            {appState === "reconnecting" ? (
              <div className="flex flex-col items-center justify-center leading-tight">
                <div className="flex items-center gap-2 text-amber-300 font-semibold">
                  <Loader2 size={18} className="animate-spin text-amber-400" />
                  <span className="text-[14px]">Reconnecting ({liveSessionRef.current?.reconnectAttempts || 1}/3)...</span>
                </div>
                <span className="text-[11px] text-white/50 font-normal">Tap to Cancel</span>
              </div>
            ) : isSessionActive ? (
              <>
                <MicOff size={20} />
                <span className="text-[15px]">End Session</span>
              </>
            ) : (
              <span className="text-[15px]">Initialize {config.assistantName.toUpperCase()}</span>
            )}
          </button>

          <div className="relative flex items-center justify-center">
            <AnimatePresence>
              {showVolumeSlider && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.9, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9, y: 10 }}
                  transition={{ duration: 0.15 }}
                  className="absolute bottom-full mb-4 px-4 py-3 bg-[#181A22] border border-white/10 rounded-2xl shadow-2xl z-50 flex items-center justify-center min-w-[120px]"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={isMuted ? 0 : volume}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setVolume(val);
                      if (val === 0) setIsMuted(true);
                      else setIsMuted(false);
                    }}
                    className="w-full h-1.5 bg-white/20 rounded-full appearance-none cursor-pointer accent-white"
                  />
                </motion.div>
              )}
            </AnimatePresence>

            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowVolumeSlider(!showVolumeSlider);
              }}
              className={`p-4 rounded-3xl border transition-colors shadow-lg ${
                showVolumeSlider ? "bg-[#252836] border-white/20" : "bg-[#181A22] border-white/5 hover:bg-[#252836]"
              }`}
              title="Volume"
            >
              {isMuted || volume === 0 ? (
                <VolumeX size={20} className="text-white/40" />
              ) : (
                <Volume2 size={20} className="text-white/70" />
              )}
            </button>
          </div>
        </div>
      </footer>

      {/* Topic & Script Focus Modal */}
      {showTopicModal && (
        <TopicScriptModal
          assistantName={config?.assistantName}
          currentTopic={config?.activeTopicOrScript || ""}
          onSave={handleUpdateTopic}
          onClose={() => setShowTopicModal(false)}
        />
      )}

      {/* Voice Action & WhatsApp Verification Overlay */}
      <VoiceActionOverlay
        activeAction={activeAction}
        pendingWhatsApp={pendingWhatsApp}
        onDismissAction={() => setActiveAction(null)}
        onConfirmWhatsApp={(confirmed) => {
          syncPendingWhatsApp(null);
          setActiveAction({
            id: `${Date.now()}-wa`,
            toolName: "confirm_and_open_whatsapp",
            title: confirmed.recipientName
              ? `WhatsApp: ${confirmed.recipientName}`
              : `WhatsApp: ${confirmed.displayPhone}`,
            subtitle: `${confirmed.displayPhone} • "${confirmed.message}"`,
            url: confirmed.url,
            category: "whatsapp",
            recipientName: confirmed.recipientName,
            phoneNumber: confirmed.displayPhone,
            messageText: confirmed.message,
            autoLaunched: true,
            timestamp: Date.now(),
          });
          if (liveSessionRef.current && isSessionActive) {
            liveSessionRef.current.sendText(
              `[SYSTEM: User verified and opened WhatsApp Web for ${confirmed.displayPhone} with message "${confirmed.message}". Acknowledge briefly and warmly.]`
            );
          }
        }}
        onCancelWhatsApp={() => {
          syncPendingWhatsApp(null);
          if (liveSessionRef.current && isSessionActive) {
            liveSessionRef.current.sendText(
              "[SYSTEM: User cancelled the WhatsApp message draft. Acknowledge briefly.]"
            );
          }
        }}
        onUpdatePendingWhatsApp={(updated) => {
          syncPendingWhatsApp(updated);
          if (liveSessionRef.current && isSessionActive) {
            liveSessionRef.current.sendText(
              `[SYSTEM: User edited the WhatsApp draft on screen to phone ${updated.displayPhone} and message "${updated.message}". Ask them if they'd like to confirm and open WhatsApp now.]`
            );
          }
        }}
      />

      {/* Voice & Voice Purification Right-Side Drawer */}
      <VoiceSelectorModal
        isOpen={showVoiceModal}
        assistantName={config?.assistantName}
        userName={config?.userName}
        currentVoice={config?.voiceName || "Kore"}
        voicePurification={voicePurification}
        speakerSettings={speakerSettings}
        wakeWord={wakeWord}
        notificationReader={notificationReader}
        onSelectVoice={handleSelectVoice}
        onChangeVoicePurification={handleChangeVoicePurification}
        onChangeSpeakerSettings={handleChangeSpeakerSettings}
        onChangeWakeWord={handleChangeWakeWord}
        onChangeNotificationReader={handleChangeNotificationReader}
        onClose={() => setShowVoiceModal(false)}
      />

      {/* Automation Notification Toast */}
      <AnimatePresence>
        {automationNotice && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            role="status"
            aria-live="polite"
            className={`fixed top-20 inset-x-4 max-w-md mx-auto z-50 rounded-2xl bg-[#070B14]/95 border p-3.5 shadow-2xl flex items-start gap-3 ${
              automationNotice.status === "सफल"
                ? "border-emerald-400/50 shadow-[0_0_20px_rgba(16,185,129,0.2)]"
                : automationNotice.status === "रोका गया"
                ? "border-amber-400/50 shadow-[0_0_20px_rgba(245,158,11,0.2)]"
                : "border-rose-400/50 shadow-[0_0_20px_rgba(244,63,94,0.2)]"
            }`}
          >
            <Bell
              size={18}
              className={`shrink-0 mt-0.5 ${
                automationNotice.status === "सफल"
                  ? "text-emerald-400"
                  : automationNotice.status === "रोका गया"
                  ? "text-amber-400"
                  : "text-rose-400"
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-white">{automationNotice.title}</p>
              <p className="text-xs text-white/80 mt-0.5 break-words">{automationNotice.body}</p>
            </div>
            <button
              type="button"
              onClick={() => setAutomationNotice(null)}
              className="text-xs text-white/50 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Ephemeral Notification Voice Reply Banner (Never saved to chatHistory or memory.json) */}
      <AnimatePresence>
        {pendingNotifReply && (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 18 }}
            role="status"
            aria-live="polite"
            className="fixed bottom-28 inset-x-4 max-w-md mx-auto z-50 rounded-2xl bg-[#070C14]/95 border border-cyan-400/55 p-4 shadow-[0_0_28px_rgba(34,211,238,0.25)] space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-mono uppercase tracking-wider text-cyan-300">
                  {pendingNotifReply.stage === "confirm" ? "जवाब कन्फर्म करें" : "जवाब देना है?"}
                </p>
                <p className="text-sm font-bold text-white truncate">
                  {pendingNotifReply.sender} ({pendingNotifReply.sendApp.toUpperCase()})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingNotifReply(null)}
                className="text-xs text-white/50 hover:text-white cursor-pointer"
                aria-label="Dismiss reply"
              >
                ✕
              </button>
            </div>

            {pendingNotifReply.stage === "confirm" ? (
              <>
                <div className="px-3 py-2 rounded-xl bg-black/60 border border-cyan-400/30 text-sm text-cyan-100">
                  &ldquo;{pendingNotifReply.draftReply}&rdquo;
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingNotifReply(null)}
                    className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-xs text-white/80 cursor-pointer"
                  >
                    रद्द करें
                  </button>
                  <button
                    type="button"
                    onClick={() => void confirmSendNotificationReply()}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs cursor-pointer"
                  >
                    हाँ, भेजें
                  </button>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={captureVoiceNotificationReply}
                  className="flex-1 py-2 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Mic size={14} />
                  <span>{pendingNotifReply.listening ? "सुन रही हूँ..." : "बोलकर जवाब दें"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingNotifReply(null)}
                  className="py-2 px-3 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-xs text-white/80 cursor-pointer"
                >
                  छोड़ें
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Staged Voice Automation Confirmation Card */}
      <AnimatePresence>
        {pendingAutomationDraft && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed bottom-28 inset-x-4 max-w-md mx-auto z-40 rounded-2xl bg-[#09101B]/95 border border-cyan-400/50 p-4 shadow-[0_0_25px_rgba(34,211,238,0.2)] space-y-2.5"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-start gap-2.5">
              <Clock size={18} className="text-cyan-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                  यही काम तय समय पर करना है? ({pendingAutomationDraft.time})
                </p>
                <p className="text-sm text-white mt-0.5 break-words">
                  {pendingAutomationDraft.type === "action"
                    ? pendingAutomationDraft.actionText
                    : pendingAutomationDraft.message}
                </p>
                <p className="text-[11px] text-white/60 mt-1">
                  बोलिए: &ldquo;हाँ यही करना है&rdquo; या &ldquo;नहीं रद्द करो&rdquo;
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  pendingAutomationRef.current = null;
                  setPendingAutomationDraft(null);
                }}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-xs text-white/80 cursor-pointer"
              >
                रद्द करें
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!pendingAutomationRef.current) return;
                  const res = await confirmAndSaveStagedAutomation(pendingAutomationRef.current);
                  setMessages((prev) => [
                    ...prev,
                    { id: `${Date.now()}-s`, sender: "suhani", text: res.reply },
                  ]);
                }}
                className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs cursor-pointer"
              >
                हाँ, सेव करें
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Voice-Only Dangerous Action Banner (No buttons; confirmed strictly by voice) */}
      <AnimatePresence>
        {pendingDangerousAction && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="fixed bottom-28 inset-x-4 max-w-md mx-auto z-40 rounded-2xl bg-[#090D16]/95 border border-amber-400/50 p-3.5 shadow-[0_0_25px_rgba(245,158,11,0.2)] flex items-start gap-3 pointer-events-none"
            role="status"
            aria-live="polite"
          >
            <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Voice Confirmation Required
              </p>
              <p className="text-xs text-white/90 mt-0.5">
                {pendingDangerousAction.spokenEcho || pendingDangerousAction.summary}
              </p>
              <p className="text-[11px] text-cyan-300 mt-1">
                बोलिए: &ldquo;हाँ कन्फर्म करो&rdquo; या &ldquo;नहीं रद्द करो&rdquo;
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Right-Side Memory & Learning Drawer */}
      <MemoryDrawer
        isOpen={showMemoryDrawer}
        onClose={() => {
          setShowMemoryDrawer(false);
          setMemoryPendingNotice(null);
        }}
        serverUrl={config?.serverUrl}
        initialTab={memoryInitialTab}
        pendingNotice={memoryPendingNotice}
        onUnlocked={async () => {
          setMemoryPendingNotice(null);
          if (pendingMemoryAction) {
            const actionToRun = pendingMemoryAction;
            setPendingMemoryAction(null);
            await executeMemoryAction(actionToRun);
          }
        }}
        onMemoryMutated={(mem) => {
          syncMemoryContexts(mem);
        }}
        onAllCleared={() => {
          setMessages([]);
          localStorage.removeItem("zoya_chat_history");
          resetZoyaSession();
        }}
      />

      {/* Right-Side Settings > Permissions & Session Log Drawer */}
      <PermissionsModal
        isOpen={showPermissionsModal}
        onClose={() => setShowPermissionsModal(false)}
        permissions={devicePermissions}
        onTogglePermission={handleToggleDevicePermission}
        automationPhoneControl={automationPhoneControl}
        onToggleAutomationPhoneControl={handleToggleAutomationPhoneControl}
        actionLog={actionLog}
        onClearActionLog={() => setActionLog([])}
      />

      {/* Right-Side Settings > Automation Drawer */}
      <AutomationDrawer
        isOpen={showAutomationDrawer}
        onClose={() => setShowAutomationDrawer(false)}
        serverUrl={config?.serverUrl}
        automationPhoneControl={automationPhoneControl}
        onToggleAutomationPhoneControl={handleToggleAutomationPhoneControl}
        permissions={devicePermissions}
        onOpenPermissions={() => {
          setShowAutomationDrawer(false);
          setShowPermissionsModal(true);
        }}
        morningBriefing={morningBriefing}
        onChangeMorningBriefing={handleChangeMorningBriefing}
        onPreviewMorningBriefing={() => runMorningBriefing(true)}
        externalRefreshKey={automationRefreshKey}
      />
    </div>
  );
}
