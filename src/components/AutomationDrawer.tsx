import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Clock,
  X,
  Lock,
  Plus,
  Trash2,
  Play,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  MessageSquare,
  Bell,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Sun,
  MapPin,
} from "lucide-react";
import {
  addAutomationEntry,
  AutomationItem,
  AutomationSchedule,
  AutomationType,
  deleteAutomationEntry,
  fetchAutomations,
  runAutomationNow,
  toggleAutomationEntry,
} from "../services/automationClient";
import {
  claimMemoryAuthCredentials,
  clearMemoryCredentialsInSession,
  fetchMemoryAuthStatus,
  getMemoryAuthUsername,
  hasMemoryAuthHeader,
  unlockMemoryWithCredentials,
} from "../services/memoryClient";
import { MemoryAuthStatus } from "../services/memoryTypes";
import {
  AUTOMATION_DANGEROUS_BLOCK_MESSAGE,
  detectBlockedAutomationAction,
  DevicePermissionsState,
} from "../services/phoneControlService";
import { MorningBriefingConfig } from "../services/morningBriefingService";

interface AutomationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  serverUrl?: string;
  automationPhoneControl: boolean;
  onToggleAutomationPhoneControl: () => void;
  permissions: DevicePermissionsState;
  onOpenPermissions: () => void;
  morningBriefing?: MorningBriefingConfig;
  onChangeMorningBriefing?: (next: MorningBriefingConfig) => void;
  onPreviewMorningBriefing?: () => Promise<void>;
  externalRefreshKey?: number;
}

const TYPE_OPTIONS: Array<{
  value: AutomationType;
  label: string;
  icon: React.ReactNode;
}> = [
  { value: "message", label: "संदेश", icon: <MessageSquare size={14} /> },
  { value: "reminder", label: "रिमाइंडर", icon: <Bell size={14} /> },
  { value: "action", label: "काम करना", icon: <Smartphone size={14} /> },
];

const SCHEDULE_LABELS: Record<AutomationSchedule, string> = {
  daily: "रोज़ाना",
  once: "एक बार",
  weekdays: "सोम-शुक्र",
};

function formatRunTime(ts: number | null): string {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("hi-IN", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function AutomationDrawer({
  isOpen,
  onClose,
  serverUrl,
  automationPhoneControl,
  onToggleAutomationPhoneControl,
  permissions,
  onOpenPermissions,
  morningBriefing,
  onChangeMorningBriefing,
  onPreviewMorningBriefing,
  externalRefreshKey = 0,
}: AutomationDrawerProps) {
  const [authStatus, setAuthStatus] = useState<MemoryAuthStatus | null>(null);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(hasMemoryAuthHeader());
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [username, setUsername] = useState(getMemoryAuthUsername() || "suhani");
  const [password, setPassword] = useState("");

  const [automations, setAutomations] = useState<AutomationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [feedbackMsg, setFeedbackMsg] = useState("");

  // Form state
  const [type, setType] = useState<AutomationType>("message");
  const [title, setTitle] = useState("");
  const [messageText, setMessageText] = useState("");
  const [actionText, setActionText] = useState("");
  const [time, setTime] = useState("08:00");
  const [schedule, setSchedule] = useState<AutomationSchedule>("daily");
  const [submitting, setSubmitting] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [briefingPreviewing, setBriefingPreviewing] = useState(false);

  const loadList = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const list = await fetchAutomations(serverUrl);
      setAutomations(list);
      setIsUnlocked(true);
    } catch (err: any) {
      if (err?.status === 401) {
        clearMemoryCredentialsInSession();
        setIsUnlocked(false);
        setAuthError(err?.message || "Authentication required");
      } else {
        setErrorMsg(err?.message || "ऑटोमेशन लोड नहीं हो सके।");
      }
    } finally {
      setLoading(false);
    }
  }, [serverUrl]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg("");
    setFeedbackMsg("");
    setAuthError("");

    let cancelled = false;
    (async () => {
      try {
        const status = await fetchMemoryAuthStatus(serverUrl);
        if (cancelled) return;
        setAuthStatus(status);
        if (hasMemoryAuthHeader()) {
          await loadList();
        } else {
          setIsUnlocked(false);
        }
      } catch (err: any) {
        if (!cancelled) {
          setAuthError(err?.message || "सर्वर से संपर्क नहीं हो सका।");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, serverUrl, loadList]);

  // Refresh automatically when a WebSocket result completes in App.tsx
  useEffect(() => {
    if (isOpen && isUnlocked && externalRefreshKey > 0) {
      loadList();
    }
  }, [externalRefreshKey, isOpen, isUnlocked, loadList]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    const cleanUser = username.trim();
    const cleanPass = password.trim();
    if (!cleanUser || !cleanPass) {
      setAuthError("कृपया यूज़रनेम और पासवर्ड दर्ज करें।");
      return;
    }

    setAuthLoading(true);
    try {
      if (authStatus?.mode === "unclaimed") {
        if (cleanPass.length < 4) {
          setAuthError("पासवर्ड कम से कम 4 अक्षरों का होना चाहिए।");
          setAuthLoading(false);
          return;
        }
        await claimMemoryAuthCredentials(cleanUser, cleanPass, serverUrl);
        setAuthStatus({ configured: true, mode: "claimed" });
      }
      await unlockMemoryWithCredentials(cleanUser, cleanPass, serverUrl);
      setPassword("");
      setIsUnlocked(true);
      await loadList();
    } catch (err: any) {
      setAuthError(err?.message || "गलत यूज़रनेम या पासवर्ड।");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setFeedbackMsg("");

    if (type === "action") {
      const cleanAction = actionText.trim();
      if (!cleanAction) {
        setErrorMsg("कृपया लिखें कि सुहानी को क्या काम करना है।");
        return;
      }
      const dangerCheck = detectBlockedAutomationAction(cleanAction);
      if (dangerCheck.blocked) {
        setErrorMsg(AUTOMATION_DANGEROUS_BLOCK_MESSAGE);
        return;
      }
    } else if (!messageText.trim()) {
      setErrorMsg("कृपया संदेश लिखें।");
      return;
    }

    setSubmitting(true);
    try {
      const res = await addAutomationEntry(
        {
          type,
          title: title.trim() || undefined,
          message: type === "action" ? "" : messageText.trim(),
          actionText: type === "action" ? actionText.trim() : "",
          time,
          schedule,
          enabled: true,
        },
        serverUrl
      );
      setAutomations(res.automations);
      setTitle("");
      setMessageText("");
      setActionText("");
      setFeedbackMsg("नया ऑटोमेशन सेव हो गया।");
    } catch (err: any) {
      setErrorMsg(err?.message || "ऑटोमेशन सेव नहीं हो सका।");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleItem = async (item: AutomationItem) => {
    setErrorMsg("");
    try {
      const res = await toggleAutomationEntry(item.id, !item.enabled, serverUrl);
      setAutomations(res.automations);
    } catch (err: any) {
      setErrorMsg(err?.message || "बदलाव सेव नहीं हो सका।");
    }
  };

  const handleRunNow = async (item: AutomationItem) => {
    setErrorMsg("");
    setFeedbackMsg("");
    setRunningId(item.id);
    try {
      const res = await runAutomationNow(item.id, serverUrl);
      setAutomations(res.automations);
      if (res.blockedDangerous) {
        setErrorMsg(AUTOMATION_DANGEROUS_BLOCK_MESSAGE);
      } else {
        setFeedbackMsg("ऑटोमेशन चलाया गया — नतीजा नीचे अपडेट होगा।");
        setTimeout(() => {
          loadList().catch(() => {});
        }, 1400);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "ऑटोमेशन चलाने में त्रुटि आई।");
    } finally {
      setRunningId(null);
    }
  };

  const handleDeleteItem = async (id: string) => {
    setErrorMsg("");
    try {
      const res = await deleteAutomationEntry(id, serverUrl);
      setAutomations(res.automations);
    } catch (err: any) {
      setErrorMsg(err?.message || "ऑटोमेशन डिलीट नहीं हो सका।");
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/80 backdrop-blur-sm font-sans"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Suhani Automation Drawer"
        >
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full bg-[#05070B] border-l border-cyan-400/35 shadow-[-10px_0_40px_rgba(0,212,255,0.12)] flex flex-col text-white relative overflow-hidden"
          >
            <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-cyan-400 to-blue-500 shrink-0" />

            {/* Header */}
            <div className="shrink-0 px-5 py-4 border-b border-cyan-500/20 bg-[#080B12] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
                  <Clock size={20} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold tracking-wider uppercase text-white truncate">
                    सुहानी ऑटोमेशन
                  </h2>
                  <p className="text-xs text-cyan-300/70 truncate">
                    संदेश, रिमाइंडर और तय समय के फ़ोन काम
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isUnlocked && (
                  <button
                    type="button"
                    onClick={loadList}
                    disabled={loading}
                    className="p-2 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-cyan-300 transition-colors cursor-pointer"
                    title="रिफ्रेश करें"
                    aria-label="Refresh automations"
                  >
                    <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
                  aria-label="Close Automation Drawer"
                  title="Close Automation Drawer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Dedicated Safety Toggle: "ऑटोमेशन से फ़ोन कंट्रोल की अनुमति" */}
              <div
                className={`p-3.5 rounded-xl border transition-colors space-y-2.5 ${
                  automationPhoneControl
                    ? "bg-[#091522] border-cyan-400/45"
                    : "bg-[#120E12] border-amber-400/35"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {automationPhoneControl ? (
                      <ShieldCheck size={18} className="text-cyan-300 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert size={18} className="text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-white">
                          ऑटोमेशन से फ़ोन कंट्रोल की अनुमति
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                            automationPhoneControl
                              ? "bg-cyan-500/20 text-cyan-300 border-cyan-400/40"
                              : "bg-amber-500/15 text-amber-300 border-amber-400/40"
                          }`}
                        >
                          {automationPhoneControl ? "ON" : "OFF"}
                        </span>
                      </div>
                      <p className="text-xs text-white/65 mt-0.5 leading-snug">
                        {automationPhoneControl
                          ? "चालू है — सुरक्षित 'काम करना' ऑटोमेशन तय समय पर चल सकते हैं।"
                          : "बंद है (डिफ़ॉल्ट) — जब तक आप चालू न करें, कोई भी 'काम करना' ऑटोमेशन फ़ोन पर नहीं चलेगा।"}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={automationPhoneControl}
                    aria-label="ऑटोमेशन से फ़ोन कंट्रोल की अनुमति"
                    onClick={onToggleAutomationPhoneControl}
                    className={`relative w-12 h-6 rounded-full transition-colors cursor-pointer shrink-0 border ${
                      automationPhoneControl
                        ? "bg-cyan-500 border-cyan-300"
                        : "bg-white/10 border-white/20"
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        automationPhoneControl ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                {(!permissions.touch || !permissions.screen) && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px] text-amber-300">
                    <span>
                      फ़ोन काम के लिए Permissions में Screen और Touch भी ON होना ज़रूरी है।
                    </span>
                    <button
                      type="button"
                      onClick={onOpenPermissions}
                      className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 font-semibold shrink-0 cursor-pointer"
                    >
                      Permissions
                    </button>
                  </div>
                )}
              </div>

              {/* Part 2: सुबह की ब्रीफ़िंग (Morning Briefing — Open-Meteo Free API) */}
              {morningBriefing && onChangeMorningBriefing && (
                <section
                  aria-label="सुबह की ब्रीफ़िंग"
                  className="p-3.5 rounded-2xl bg-[#070C14] border border-cyan-400/40 space-y-3 shadow-[0_0_22px_rgba(34,211,238,0.1)]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0 mt-0.5">
                        <Sun size={18} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-white">सुबह की ब्रीफ़िंग</h3>
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                              morningBriefing.enabled
                                ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/45"
                                : "bg-white/5 text-white/50 border-white/15"
                            }`}
                          >
                            {morningBriefing.enabled ? "ON" : "OFF"}
                          </span>
                        </div>
                        <p className="text-xs text-white/65 mt-0.5 leading-snug">
                          तय समय पर सुहानी आज के काम, रिमाइंडर और मौसम (30 सेकंड से कम) बोलकर सुनाएगी।
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={morningBriefing.enabled}
                      aria-label="सुबह की ब्रीफ़िंग ON/OFF"
                      onClick={() =>
                        onChangeMorningBriefing({
                          ...morningBriefing,
                          enabled: !morningBriefing.enabled,
                        })
                      }
                      className={`relative w-12 h-6 rounded-full transition-colors cursor-pointer shrink-0 border mt-0.5 ${
                        morningBriefing.enabled
                          ? "bg-cyan-500 border-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.4)]"
                          : "bg-white/10 border-white/25"
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                          morningBriefing.enabled ? "translate-x-6" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 items-end">
                    <div className="space-y-1">
                      <label
                        htmlFor="morning-briefing-time"
                        className="block text-[11px] font-mono text-cyan-300/85"
                      >
                        ब्रीफ़िंग समय
                      </label>
                      <input
                        id="morning-briefing-time"
                        type="time"
                        value={morningBriefing.time}
                        onChange={(e) =>
                          onChangeMorningBriefing({
                            ...morningBriefing,
                            time: e.target.value || "07:00",
                            lastRunDate: null,
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-black/60 border border-cyan-400/30 text-sm font-mono text-white outline-none focus:border-cyan-400"
                      />
                    </div>
                    {onPreviewMorningBriefing && (
                      <button
                        type="button"
                        disabled={briefingPreviewing}
                        onClick={async () => {
                          setBriefingPreviewing(true);
                          try {
                            await onPreviewMorningBriefing();
                          } finally {
                            setBriefingPreviewing(false);
                          }
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-100 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Play size={13} className="text-cyan-300" />
                        <span>{briefingPreviewing ? "सुन रही..." : "अभी सुनकर देखें"}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-white/60">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <MapPin size={12} className="text-cyan-300 shrink-0" />
                      <span className="truncate">
                        {permissions.location
                          ? "Open-Meteo मौसम चालू है (फ़्री, बिना API key)"
                          : "मौसम के लिए Permissions में Location ON करें"}
                      </span>
                    </span>
                    {!permissions.location && (
                      <button
                        type="button"
                        onClick={onOpenPermissions}
                        className="text-cyan-300 hover:text-cyan-200 font-semibold shrink-0 cursor-pointer"
                      >
                        Location
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* Auth Lock Screen */}
              {!isUnlocked ? (
                <form
                  onSubmit={handleAuthSubmit}
                  className="p-4 rounded-2xl bg-[#090D16] border border-cyan-500/30 space-y-3"
                >
                  <div className="flex items-center gap-2.5 text-cyan-300">
                    <Lock size={18} />
                    <h3 className="text-sm font-bold uppercase tracking-wider">
                      {authStatus?.mode === "unclaimed"
                        ? "नया पासवर्ड सेट करें"
                        : "Automation अनलॉक करें"}
                    </h3>
                  </div>
                  <p className="text-xs text-white/65 leading-relaxed">
                    ऑटोमेशन सेव करने और देखने के लिए सर्वर बेसिक ऑथ पासवर्ड डालें (मेमोरी वॉल्ट वाला ही पासवर्ड काम करेगा)।
                  </p>
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Username"
                      className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-sm text-white outline-none focus:border-cyan-400"
                    />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-sm text-white outline-none focus:border-cyan-400"
                    />
                  </div>
                  {authError && (
                    <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 px-3 py-2 rounded-lg">
                      {authError}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-sm transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {authLoading
                      ? "कृपया प्रतीक्षा करें..."
                      : authStatus?.mode === "unclaimed"
                      ? "पासवर्ड सेट करें और खोलें"
                      : "अनलॉक करें"}
                  </button>
                </form>
              ) : (
                <>
                  {/* Create Automation Form */}
                  <form
                    onSubmit={handleCreate}
                    className="p-4 rounded-2xl bg-[#090D16] border border-cyan-500/25 space-y-3"
                  >
                    <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                      नया ऑटोमेशन जोड़ें
                    </h3>

                    {/* Type Chips ("प्रकार") */}
                    <div className="space-y-1.5">
                      <label className="block text-xs text-white/75 font-medium">
                        प्रकार
                      </label>
                      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="प्रकार">
                        {TYPE_OPTIONS.map((opt) => {
                          const selected = type === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => {
                                setType(opt.value);
                                setErrorMsg("");
                              }}
                              className={`py-2 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                selected
                                  ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.2)]"
                                  : "bg-black/40 border-white/10 text-white/65 hover:border-white/25"
                              }`}
                            >
                              {opt.icon}
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Conditional Field: "संदेश" vs "क्या काम करना है" */}
                    {type === "action" ? (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="automation-action-text"
                          className="block text-xs text-cyan-200 font-medium"
                        >
                          क्या काम करना है
                        </label>
                        <textarea
                          id="automation-action-text"
                          rows={2}
                          value={actionText}
                          onChange={(e) => setActionText(e.target.value)}
                          placeholder='जैसे: "रोहन को WhatsApp पर लिखो: सुप्रभात" या "WhatsApp खोलो"'
                          className="w-full px-3 py-2 rounded-xl bg-black/60 border border-cyan-500/30 text-sm text-white placeholder:text-white/35 outline-none focus:border-cyan-400 resize-none"
                        />
                        <p className="text-[11px] text-amber-300/85">
                          सुरक्षा नियम: पैसे/UPI पेमेंट, कुछ डिलीट/अनइंस्टॉल, पासवर्ड या OTP जैसे काम ऑटोमेशन से नहीं होंगे।
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label
                          htmlFor="automation-message-text"
                          className="block text-xs text-white/75 font-medium"
                        >
                          संदेश
                        </label>
                        <textarea
                          id="automation-message-text"
                          rows={2}
                          value={messageText}
                          onChange={(e) => setMessageText(e.target.value)}
                          placeholder={
                            type === "reminder"
                              ? "तय समय पर किस बात की याद दिलानी है..."
                              : "तय समय पर सुहानी क्या संदेश बोलेगी..."
                          }
                          className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-sm text-white placeholder:text-white/35 outline-none focus:border-cyan-400 resize-none"
                        />
                      </div>
                    )}

                    {/* Time + Schedule */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label htmlFor="automation-time" className="block text-xs text-white/70">
                          समय
                        </label>
                        <input
                          id="automation-time"
                          type="time"
                          value={time}
                          onChange={(e) => setTime(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-sm text-white outline-none focus:border-cyan-400"
                        />
                      </div>
                      <div className="space-y-1">
                        <label htmlFor="automation-schedule" className="block text-xs text-white/70">
                          कब चले
                        </label>
                        <select
                          id="automation-schedule"
                          value={schedule}
                          onChange={(e) => setSchedule(e.target.value as AutomationSchedule)}
                          className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-sm text-white outline-none focus:border-cyan-400"
                        >
                          <option value="daily">रोज़ाना</option>
                          <option value="once">एक बार</option>
                          <option value="weekdays">सोम-शुक्र</option>
                        </select>
                      </div>
                    </div>

                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="नाम / शीर्षक (वैकल्पिक)"
                      className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/15 text-xs text-white placeholder:text-white/35 outline-none focus:border-cyan-400"
                    />

                    {errorMsg && (
                      <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 px-3 py-2 rounded-lg flex items-start gap-2">
                        <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                    )}

                    {feedbackMsg && (
                      <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 rounded-lg">
                        {feedbackMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      <Plus size={16} />
                      <span>{submitting ? "सेव हो रहा है..." : "ऑटोमेशन सेव करें"}</span>
                    </button>
                  </form>

                  {/* Automations List */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                        सेव किए गए ऑटोमेशन ({automations.length})
                      </h3>
                    </div>

                    {automations.length === 0 ? (
                      <div className="p-5 rounded-xl bg-[#090D16] border border-white/10 text-xs text-white/50 text-center">
                        अभी कोई ऑटोमेशन सेव नहीं है। ऊपर नया जोड़ें या बोलें: &ldquo;सुहानी, रोज़ सुबह 8 बजे रोहन को WhatsApp पर सुप्रभात लिखो&rdquo;।
                      </div>
                    ) : (
                      <ul className="space-y-2.5">
                        {automations.map((item) => {
                          const typeLabel =
                            item.type === "action"
                              ? "काम करना"
                              : item.type === "reminder"
                              ? "रिमाइंडर"
                              : "संदेश";
                          const resultStatus = item.lastResult?.status;

                          return (
                            <li
                              key={item.id}
                              className={`p-3.5 rounded-xl border space-y-2.5 ${
                                item.enabled
                                  ? "bg-[#09101B] border-cyan-400/30"
                                  : "bg-[#080A0F] border-white/10 opacity-75"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 space-y-1">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                                        item.type === "action"
                                          ? "bg-cyan-500/20 text-cyan-200 border-cyan-400/40"
                                          : item.type === "reminder"
                                          ? "bg-amber-500/15 text-amber-200 border-amber-400/40"
                                          : "bg-blue-500/15 text-blue-200 border-blue-400/40"
                                      }`}
                                    >
                                      {typeLabel}
                                    </span>
                                    <span className="text-xs font-mono font-bold text-cyan-300">
                                      {item.time}
                                    </span>
                                    <span className="text-[11px] text-white/55">
                                      • {SCHEDULE_LABELS[item.schedule] || item.schedule}
                                    </span>
                                  </div>
                                  <p className="text-sm font-semibold text-white break-words">
                                    {item.type === "action" ? item.actionText : item.message}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={item.enabled}
                                  aria-label={`Toggle ${item.title}`}
                                  onClick={() => handleToggleItem(item)}
                                  className={`relative w-10 h-5 rounded-full transition-colors cursor-pointer shrink-0 border ${
                                    item.enabled
                                      ? "bg-cyan-500 border-cyan-300"
                                      : "bg-white/10 border-white/20"
                                  }`}
                                >
                                  <span
                                    className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                                      item.enabled ? "translate-x-5" : "translate-x-0.5"
                                    }`}
                                  />
                                </button>
                              </div>

                              {/* Last Run & Result */}
                              {(item.lastRun || item.lastResult) && (
                                <div className="p-2.5 rounded-lg bg-black/50 border border-white/10 space-y-1">
                                  <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="text-white/50">
                                      आख़िरी बार: {formatRunTime(item.lastRun)}
                                    </span>
                                    {resultStatus && (
                                      <span
                                        className={`inline-flex items-center gap-1 font-bold px-2 py-0.5 rounded border ${
                                          resultStatus === "सफल"
                                            ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/40"
                                            : resultStatus === "रोका गया"
                                            ? "bg-amber-500/15 text-amber-300 border-amber-400/40"
                                            : "bg-rose-500/15 text-rose-300 border-rose-400/40"
                                        }`}
                                      >
                                        {resultStatus === "सफल" ? (
                                          <CheckCircle2 size={11} />
                                        ) : resultStatus === "रोका गया" ? (
                                          <AlertTriangle size={11} />
                                        ) : (
                                          <XCircle size={11} />
                                        )}
                                        <span>{resultStatus}</span>
                                      </span>
                                    )}
                                  </div>
                                  {item.lastResult?.details && (
                                    <p className="text-[11px] text-white/70 break-words">
                                      {item.lastResult.details}
                                    </p>
                                  )}
                                </div>
                              )}

                              {/* Actions */}
                              <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleRunNow(item)}
                                  disabled={runningId === item.id}
                                  className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 text-cyan-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  <Play size={12} />
                                  <span>{runningId === item.id ? "चल रहा है..." : "चलाकर देखें"}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteItem(item.id)}
                                  className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/25 text-rose-300 transition-colors cursor-pointer"
                                  title="हटाएँ"
                                  aria-label={`Delete ${item.title}`}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
