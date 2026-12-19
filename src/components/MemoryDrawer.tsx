import React, { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Brain,
  X,
  Trash2,
  ShieldCheck,
  Clock,
  MessageSquare,
  UserCheck,
  Plus,
  Lock,
  RefreshCw,
  AlertTriangle,
  Sparkles,
  LogOut,
  GraduationCap,
  Gamepad2,
} from "lucide-react";
import {
  MemoryAuthStatus,
  MemoryData,
} from "../services/memoryTypes";
import {
  addLearningEntry,
  addMemoryEntry,
  claimMemoryAuthCredentials,
  clearMemoryCredentialsInSession,
  deleteAllServerMemory,
  deleteLearningById,
  deleteMemoryById,
  fetchLearning,
  fetchMemory,
  fetchMemoryAuthStatus,
  getMemoryAuthUsername,
  hasMemoryAuthHeader,
  LearningData,
  triggerDailyImprovement,
  unlockMemoryWithCredentials,
} from "../services/memoryClient";

export type MemoryTab = "personal" | "chat" | "tasks" | "learning";

interface MemoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  serverUrl?: string;
  initialTab?: MemoryTab;
  pendingNotice?: string | null;
  onUnlocked?: () => void;
  onMemoryMutated?: (memory: MemoryData) => void;
  onAllCleared?: () => void;
}

const EMPTY_LEARNING: LearningData = {
  habits: [],
  likes: [],
  dislikes: [],
  mistakes: [],
  gamingSkills: [],
  dailyImprovements: [],
  lastDailyJobDate: null,
};

function formatTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function MemoryDrawer({
  isOpen,
  onClose,
  serverUrl,
  initialTab = "personal",
  pendingNotice = null,
  onUnlocked,
  onMemoryMutated,
  onAllCleared,
}: MemoryDrawerProps) {
  const [activeTab, setActiveTab] = useState<MemoryTab>(initialTab);
  const [authStatus, setAuthStatus] = useState<MemoryAuthStatus | null>(null);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(hasMemoryAuthHeader());
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");
  const [username, setUsername] = useState(getMemoryAuthUsername() || "suhani");
  const [password, setPassword] = useState("");

  const [memory, setMemory] = useState<MemoryData>({
    personalMemories: [],
    standingRules: [],
    taskMemory: [],
    chatHistory: [],
  });
  const [learning, setLearning] = useState<LearningData>(EMPTY_LEARNING);
  const [loadingMemory, setLoadingMemory] = useState(false);
  const [actionError, setActionError] = useState("");

  const [newPersonalText, setNewPersonalText] = useState("");
  const [newRuleText, setNewRuleText] = useState("");
  const [newTaskText, setNewTaskText] = useState("");
  const [newLearnType, setNewLearnType] = useState<"habits" | "likes" | "dislikes" | "mistakes">("habits");
  const [newLearnText, setNewLearnText] = useState("");
  const [runningDailyReview, setRunningDailyReview] = useState(false);
  const [dailyReviewMsg, setDailyReviewMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadMemoryAndLearning = useCallback(async () => {
    setLoadingMemory(true);
    setActionError("");
    try {
      const [memData, learnData] = await Promise.all([
        fetchMemory(serverUrl),
        fetchLearning(serverUrl).catch(() => EMPTY_LEARNING),
      ]);
      setMemory(memData);
      setLearning(learnData);
      setIsUnlocked(true);
      onMemoryMutated?.(memData);
    } catch (err: any) {
      if (err?.status === 401) {
        clearMemoryCredentialsInSession();
        setIsUnlocked(false);
        setAuthError(err.message || "Authentication required");
      } else {
        setActionError(err?.message || "Failed to load memory from server");
      }
    } finally {
      setLoadingMemory(false);
    }
  }, [serverUrl, onMemoryMutated]);

  useEffect(() => {
    if (!isOpen) return;
    setConfirmDeleteAll(false);
    setAuthError("");
    setActionError("");
    setDailyReviewMsg("");

    let cancelled = false;
    (async () => {
      try {
        const status = await fetchMemoryAuthStatus(serverUrl);
        if (cancelled) return;
        setAuthStatus(status);
        if (hasMemoryAuthHeader()) {
          await loadMemoryAndLearning();
        } else {
          setIsUnlocked(false);
        }
      } catch (err: any) {
        if (!cancelled) {
          setAuthError(err?.message || "Could not reach memory server.");
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, serverUrl, loadMemoryAndLearning]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");

    const cleanUser = username.trim();
    const cleanPass = password.trim();
    if (!cleanUser) {
      setAuthError("Please enter a username.");
      return;
    }
    if (!cleanPass) {
      setAuthError("Please enter a password.");
      return;
    }

    setAuthLoading(true);
    try {
      if (authStatus?.mode === "unclaimed") {
        if (cleanPass.length < 4) {
          setAuthError("Password must be at least 4 characters.");
          setAuthLoading(false);
          return;
        }
        await claimMemoryAuthCredentials(cleanUser, cleanPass, serverUrl);
        setAuthStatus({ configured: true, mode: "claimed" });
      }
      const data = await unlockMemoryWithCredentials(cleanUser, cleanPass, serverUrl);
      const learnData = await fetchLearning(serverUrl).catch(() => EMPTY_LEARNING);
      setMemory(data);
      setLearning(learnData);
      setIsUnlocked(true);
      setPassword("");
      onMemoryMutated?.(data);
      onUnlocked?.();
    } catch (err: any) {
      setAuthError(err?.message || "Invalid username or password.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAddPersonal = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newPersonalText.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    setActionError("");
    try {
      const res = await addMemoryEntry({ type: "personalMemories", text: clean }, serverUrl);
      setMemory(res.memory);
      setNewPersonalText("");
      onMemoryMutated?.(res.memory);
    } catch (err: any) {
      setActionError(err?.message || "Could not save personal memory.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newRuleText.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    setActionError("");
    try {
      const res = await addMemoryEntry({ type: "standingRules", rule: clean }, serverUrl);
      setMemory(res.memory);
      setNewRuleText("");
      onMemoryMutated?.(res.memory);
    } catch (err: any) {
      setActionError(err?.message || "Could not save standing rule.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTaskText.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    setActionError("");
    try {
      const res = await addMemoryEntry({ type: "taskMemory", text: clean }, serverUrl);
      setMemory(res.memory);
      setNewTaskText("");
      onMemoryMutated?.(res.memory);
    } catch (err: any) {
      setActionError(err?.message || "Could not add task.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddLearningNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newLearnText.trim();
    if (!clean || submitting) return;
    setSubmitting(true);
    setActionError("");
    try {
      const res = await addLearningEntry({ type: newLearnType, text: clean }, serverUrl);
      setLearning(res.learning);
      setNewLearnText("");
    } catch (err: any) {
      setActionError(err?.message || "Could not save learning note.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunDailyReview = async () => {
    setRunningDailyReview(true);
    setActionError("");
    setDailyReviewMsg("");
    try {
      const res = await triggerDailyImprovement(serverUrl);
      setLearning(res.learning);
      setDailyReviewMsg(res.summary);
    } catch (err: any) {
      setActionError(err?.message || "Daily review failed.");
    } finally {
      setRunningDailyReview(false);
    }
  };

  const handleDeleteMemoryItem = async (id: string) => {
    setActionError("");
    try {
      const res = await deleteMemoryById(id, serverUrl);
      setMemory(res.memory);
      onMemoryMutated?.(res.memory);
    } catch (err: any) {
      setActionError(err?.message || "Delete failed.");
    }
  };

  const handleDeleteLearningItem = async (id: string) => {
    setActionError("");
    try {
      const res = await deleteLearningById(id, serverUrl);
      setLearning(res.learning);
    } catch (err: any) {
      setActionError(err?.message || "Failed to delete learning item.");
    }
  };

  const handleConfirmDeleteAll = async () => {
    setDeletingAll(true);
    setActionError("");
    try {
      const res = await deleteAllServerMemory(serverUrl);
      setMemory(res.memory);
      setConfirmDeleteAll(false);
      onMemoryMutated?.(res.memory);
      onAllCleared?.();
    } catch (err: any) {
      setActionError(err?.message || "Failed to delete all memory and chat.");
    } finally {
      setDeletingAll(false);
    }
  };

  const handleLock = () => {
    clearMemoryCredentialsInSession();
    setIsUnlocked(false);
    setPassword("");
    setConfirmDeleteAll(false);
  };

  const learningCount =
    learning.habits.length +
    learning.likes.length +
    learning.dislikes.length +
    learning.mistakes.length +
    learning.gamingSkills.length;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm font-sans"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label="Suhani Memory"
        >
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full bg-[#05070B] border-l border-cyan-400/35 shadow-[-10px_0_40px_rgba(0,212,255,0.12)] flex flex-col text-white relative overflow-hidden"
          >
            {/* Subtle top neon accent hairline */}
            <div className="h-[2px] w-full bg-gradient-to-r from-transparent via-cyan-400 to-blue-500 shrink-0" />

            {/* Header */}
            <div className="shrink-0 px-5 py-4 border-b border-cyan-500/20 bg-[#080B12] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
                  <Brain size={20} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold tracking-wider uppercase text-white truncate">
                    Suhani Memory
                  </h2>
                  <p className="text-xs text-cyan-300/70 truncate">
                    {isUnlocked
                      ? `${memory.personalMemories.length} memories • ${memory.standingRules.length} rules • ${learningCount} learned`
                      : "Basic Auth Protected Vault"}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {isUnlocked && (
                  <>
                    <button
                      type="button"
                      onClick={loadMemoryAndLearning}
                      disabled={loadingMemory}
                      className="p-2 rounded-lg bg-white/5 hover:bg-cyan-500/15 border border-white/10 hover:border-cyan-400/40 text-cyan-300 transition-colors cursor-pointer"
                      title="Refresh memory"
                      aria-label="Refresh memory"
                    >
                      <RefreshCw size={16} className={loadingMemory ? "animate-spin" : ""} />
                    </button>
                    <button
                      type="button"
                      onClick={handleLock}
                      className="p-2 rounded-lg bg-white/5 hover:bg-cyan-500/15 border border-white/10 hover:border-cyan-400/40 text-white/70 hover:text-cyan-300 transition-colors cursor-pointer"
                      title="Lock memory"
                      aria-label="Lock memory"
                    >
                      <LogOut size={16} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
                  title="Close Memory"
                  aria-label="Close Memory"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {pendingNotice && !isUnlocked && (
              <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-cyan-500/10 border border-cyan-400/40 text-xs text-cyan-200">
                {pendingNotice}
              </div>
            )}

            {/* Auth Gate or Tabs */}
            {!isUnlocked ? (
              <div className="flex-1 overflow-y-auto p-5 flex flex-col justify-center">
                <form
                  onSubmit={handleAuthSubmit}
                  className="rounded-2xl bg-[#0A0E17] border border-cyan-400/30 p-5 space-y-4 shadow-[0_0_25px_rgba(6,182,212,0.08)]"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-cyan-500/15 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shrink-0">
                      <Lock size={18} />
                    </div>
                    <div>
                      <h3 className="text-base font-bold tracking-wide text-white">
                        {authStatus?.mode === "unclaimed"
                          ? "Create Memory Credentials"
                          : "Unlock Memory Vault"}
                      </h3>
                      <p className="text-xs text-white/60">
                        {authStatus?.mode === "unclaimed"
                          ? "Set a username & password (Basic Auth) to protect Suhani's memory."
                          : "Enter your Basic Auth username and password."}
                      </p>
                    </div>
                  </div>

                  {authError && (
                    <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-xs">
                      {authError}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label htmlFor="memory-auth-user" className="block text-xs font-semibold tracking-wide text-cyan-200">
                      Username
                    </label>
                    <input
                      id="memory-auth-user"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="suhani"
                      className="w-full bg-black/70 border border-cyan-500/30 focus:border-cyan-400 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-white/30 outline-none"
                      autoComplete="username"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="memory-auth-pass" className="block text-xs font-semibold tracking-wide text-cyan-200">
                      Password
                    </label>
                    <input
                      id="memory-auth-pass"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={authStatus?.mode === "unclaimed" ? "Minimum 4 characters" : "Enter password"}
                      className="w-full bg-black/70 border border-cyan-500/30 focus:border-cyan-400 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-white/30 outline-none"
                      autoComplete={authStatus?.mode === "unclaimed" ? "new-password" : "current-password"}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-sm tracking-wide transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {authLoading
                      ? "Verifying..."
                      : authStatus?.mode === "unclaimed"
                      ? "Save & Unlock Memory"
                      : "Unlock Memory"}
                  </button>
                </form>
              </div>
            ) : (
              <>
                {/* 4 Tabs: Personal Memories, Chat History, Tasks, Learning */}
                <div
                  role="tablist"
                  aria-label="Memory categories"
                  className="shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-3 bg-[#080B12] border-b border-cyan-500/20"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "personal"}
                    onClick={() => setActiveTab("personal")}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold tracking-wide transition-all flex items-center justify-center gap-1 cursor-pointer border ${
                      activeTab === "personal"
                        ? "bg-cyan-500/20 text-cyan-300 border-cyan-400/60 shadow-[0_0_12px_rgba(34,211,238,0.18)]"
                        : "bg-black/40 text-white/60 border-white/10 hover:text-white hover:border-cyan-500/30"
                    }`}
                  >
                    <UserCheck size={13} />
                    <span className="truncate">Personal</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "chat"}
                    onClick={() => setActiveTab("chat")}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold tracking-wide transition-all flex items-center justify-center gap-1 cursor-pointer border ${
                      activeTab === "chat"
                        ? "bg-cyan-500/20 text-cyan-300 border-cyan-400/60 shadow-[0_0_12px_rgba(34,211,238,0.18)]"
                        : "bg-black/40 text-white/60 border-white/10 hover:text-white hover:border-cyan-500/30"
                    }`}
                  >
                    <MessageSquare size={13} />
                    <span className="truncate">Chat History</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "tasks"}
                    onClick={() => setActiveTab("tasks")}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold tracking-wide transition-all flex items-center justify-center gap-1 cursor-pointer border ${
                      activeTab === "tasks"
                        ? "bg-cyan-500/20 text-cyan-300 border-cyan-400/60 shadow-[0_0_12px_rgba(34,211,238,0.18)]"
                        : "bg-black/40 text-white/60 border-white/10 hover:text-white hover:border-cyan-500/30"
                    }`}
                  >
                    <Clock size={13} />
                    <span className="truncate">Tasks ({memory.taskMemory.length})</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "learning"}
                    onClick={() => setActiveTab("learning")}
                    className={`py-2 px-2 rounded-xl text-[11px] font-bold tracking-wide transition-all flex items-center justify-center gap-1 cursor-pointer border ${
                      activeTab === "learning"
                        ? "bg-cyan-500/20 text-cyan-300 border-cyan-400/60 shadow-[0_0_12px_rgba(34,211,238,0.18)]"
                        : "bg-black/40 text-white/60 border-white/10 hover:text-white hover:border-cyan-500/30"
                    }`}
                  >
                    <GraduationCap size={13} />
                    <span className="truncate">Learning</span>
                  </button>
                </div>

                {/* Error Banner */}
                {actionError && (
                  <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-300 shrink-0">
                    {actionError}
                  </div>
                )}

                {/* Tab Panel Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-5">
                  {/* TAB 1: PERSONAL MEMORIES & STANDING RULES */}
                  {activeTab === "personal" && (
                    <div className="space-y-5" data-testid="memory-panel-personal">
                      <section className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
                            <ShieldCheck size={14} />
                            <span>Standing Rules ({memory.standingRules.length})</span>
                          </h3>
                          <span className="text-[11px] text-white/45">Permanent until stopped</span>
                        </div>

                        <form onSubmit={handleAddRule} className="flex gap-2">
                          <input
                            type="text"
                            aria-label="Add standing rule"
                            value={newRuleText}
                            onChange={(e) => setNewRuleText(e.target.value)}
                            placeholder='e.g. "मुझे बॉस बोलो"'
                            className="flex-1 bg-[#0A0E17] border border-cyan-500/30 focus:border-cyan-400 rounded-xl px-3 py-2 text-sm text-white placeholder:text-white/30 outline-none"
                          />
                          <button
                            type="submit"
                            disabled={!newRuleText.trim() || submitting}
                            className="px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 text-cyan-200 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Plus size={14} />
                            <span>Rule</span>
                          </button>
                        </form>

                        {memory.standingRules.length === 0 ? (
                          <div className="p-3.5 rounded-xl bg-[#090D16] border border-white/10 text-xs text-white/45">
                            No standing rules yet. Say &ldquo;मुझे बॉस बोलो&rdquo; or add one above.
                          </div>
                        ) : (
                          <ul className="space-y-2">
                            {memory.standingRules.map((item) => (
                              <li
                                key={item.id}
                                className="p-3 rounded-xl bg-[#0A101C] border border-cyan-400/35 flex items-start justify-between gap-2.5"
                              >
                                <div className="min-w-0 space-y-1">
                                  <p className="text-sm font-medium text-white break-words">{item.rule}</p>
                                  <div className="flex items-center gap-2 text-[11px] text-cyan-300/70">
                                    <span>Active Rule</span>
                                    <span>•</span>
                                    <span>{formatTimestamp(item.createdAt)}</span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMemoryItem(item.id)}
                                  className="p-1.5 rounded-lg text-white/50 hover:text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer shrink-0"
                                  aria-label={`Delete standing rule ${item.rule}`}
                                  title="Delete rule"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>

                      <section className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
                            <Sparkles size={14} />
                            <span>Personal Memories ({memory.personalMemories.length})</span>
                          </h3>
                          <span className="text-[11px] text-white/45">Say &ldquo;ये याद रखो...&rdquo;</span>
                        </div>

                        <form onSubmit={handleAddPersonal} className="flex gap-2">
                          <input
                            type="text"
                            aria-label="Add personal memory"
                            value={newPersonalText}
                            onChange={(e) => setNewPersonalText(e.target.value)}
                            placeholder='e.g. "मुझे कॉफ़ी पसंद है"'
                            className="flex-1 bg-[#0A0E17] border border-cyan-500/30 focus:border-cyan-400 rounded-xl px-3 py-2 text-sm text-white placeholder:text-white/30 outline-none"
                          />
                          <button
                            type="submit"
                            disabled={!newPersonalText.trim() || submitting}
                            className="px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                          >
                            <Plus size={14} />
                            <span>Save</span>
                          </button>
                        </form>

                        {memory.personalMemories.length === 0 ? (
                          <div className="p-4 rounded-xl bg-[#090D16] border border-white/10 text-xs text-white/45 text-center">
                            No personal memories saved yet.
                          </div>
                        ) : (
                          <ul className="space-y-2">
                            {memory.personalMemories.map((item) => (
                              <li
                                key={item.id}
                                className="p-3 rounded-xl bg-[#0A0E17] border border-white/10 hover:border-cyan-400/35 flex items-start justify-between gap-2.5 transition-colors"
                              >
                                <div className="min-w-0 space-y-1">
                                  <p className="text-sm text-white/95 break-words">{item.text}</p>
                                  <p className="text-[11px] text-white/40">{formatTimestamp(item.createdAt)}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMemoryItem(item.id)}
                                  className="p-1.5 rounded-lg text-white/50 hover:text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer shrink-0"
                                  aria-label={`Delete memory ${item.text}`}
                                  title="Delete memory"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    </div>
                  )}

                  {/* TAB 2: CHAT HISTORY */}
                  {activeTab === "chat" && (
                    <div className="space-y-3" data-testid="memory-panel-chat">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                          Unified Chat History ({memory.chatHistory.length})
                        </h3>
                        <span className="text-[11px] text-white/45">
                          Say &ldquo;चैट हिस्ट्री डिलीट करो&rdquo;
                        </span>
                      </div>

                      {memory.chatHistory.length === 0 ? (
                        <div className="p-6 rounded-xl bg-[#090D16] border border-white/10 text-center text-xs text-white/45">
                          Chat history is empty.
                        </div>
                      ) : (
                        <ul className="space-y-2.5">
                          {memory.chatHistory.map((entry) => {
                            const isUser = entry.sender === "user";
                            return (
                              <li
                                key={entry.id}
                                className={`p-3 rounded-xl border flex items-start justify-between gap-2.5 ${
                                  isUser
                                    ? "bg-[#0A111E] border-cyan-500/30"
                                    : "bg-[#090D15] border-white/10"
                                }`}
                              >
                                <div className="min-w-0 space-y-1">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`text-[11px] font-bold uppercase tracking-wider ${
                                        isUser ? "text-cyan-300" : "text-sky-200/80"
                                      }`}
                                    >
                                      {isUser ? "You" : "Suhani"}
                                    </span>
                                    <span className="text-[10px] text-white/35">
                                      {formatTimestamp(entry.createdAt)}
                                    </span>
                                  </div>
                                  <p className="text-sm text-white/90 break-words leading-snug">
                                    {entry.text}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMemoryItem(entry.id)}
                                  className="p-1.5 rounded-lg text-white/40 hover:text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer shrink-0"
                                  aria-label={`Delete message ${entry.text.slice(0, 24)}`}
                                  title="Delete message"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* TAB 3: TASKS */}
                  {activeTab === "tasks" && (
                    <div className="space-y-4" data-testid="memory-panel-tasks">
                      <div className="flex items-center justify-between">
                        <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                          7-Day Task Memory ({memory.taskMemory.length})
                        </h3>
                        <span className="text-[11px] text-white/45">Auto-deletes after 7 days</span>
                      </div>

                      <form onSubmit={handleAddTask} className="flex gap-2">
                        <input
                          type="text"
                          aria-label="Add 7-day task"
                          value={newTaskText}
                          onChange={(e) => setNewTaskText(e.target.value)}
                          placeholder='e.g. "कल 10 बजे मीटिंग है"'
                          className="flex-1 bg-[#0A0E17] border border-cyan-500/30 focus:border-cyan-400 rounded-xl px-3 py-2 text-sm text-white placeholder:text-white/30 outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!newTaskText.trim() || submitting}
                          className="px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <Plus size={14} />
                          <span>Add</span>
                        </button>
                      </form>

                      {memory.taskMemory.length === 0 ? (
                        <div className="p-6 rounded-xl bg-[#090D16] border border-white/10 text-center text-xs text-white/45">
                          No active tasks. Tasks expire automatically after 7 days.
                        </div>
                      ) : (
                        <ul className="space-y-2.5">
                          {memory.taskMemory.map((task) => {
                            const urgent = task.daysLeft <= 2;
                            return (
                              <li
                                key={task.id}
                                className="p-3.5 rounded-xl bg-[#0A0E17] border border-cyan-500/25 flex items-start justify-between gap-3"
                              >
                                <div className="min-w-0 space-y-1.5">
                                  <p className="text-sm font-medium text-white break-words">
                                    {task.text}
                                  </p>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                        urgent
                                          ? "bg-amber-500/15 text-amber-300 border-amber-400/40"
                                          : "bg-cyan-500/15 text-cyan-300 border-cyan-400/40"
                                      }`}
                                    >
                                      <Clock size={11} />
                                      <span>
                                        {task.daysLeft} {task.daysLeft === 1 ? "day" : "days"} left
                                      </span>
                                    </span>
                                    <span className="text-[11px] text-white/40">
                                      Added {formatTimestamp(task.createdAt)}
                                    </span>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleDeleteMemoryItem(task.id)}
                                  className="p-2 rounded-lg bg-white/5 hover:bg-red-500/20 text-white/60 hover:text-red-400 border border-white/10 hover:border-red-500/40 transition-colors cursor-pointer shrink-0"
                                  aria-label={`Delete task ${task.text}`}
                                  title="Delete task"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* TAB 4: LEARNING (HABITS, LIKES, DISLIKES, MISTAKES, GAMING SKILLS, DAILY REVIEW) */}
                  {activeTab === "learning" && (
                    <div className="space-y-5" data-testid="memory-panel-learning">
                      {/* Daily Improvement Review Card */}
                      <section className="p-3.5 rounded-xl bg-[#0A101C] border border-cyan-400/35 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                              Daily Self-Improvement
                            </h3>
                            <p className="text-[11px] text-white/55">
                              Last run: {learning.lastDailyJobDate || "Scheduled nightly"}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleRunDailyReview}
                            disabled={runningDailyReview}
                            className="px-3 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            {runningDailyReview ? "Running..." : "Run Review Now"}
                          </button>
                        </div>

                        {dailyReviewMsg && (
                          <p className="text-xs text-cyan-200 bg-cyan-500/10 border border-cyan-400/30 rounded-lg p-2">
                            {dailyReviewMsg}
                          </p>
                        )}

                        {learning.dailyImprovements.length > 0 && (
                          <ul className="space-y-1.5 pt-1">
                            {learning.dailyImprovements.slice(0, 3).map((imp) => (
                              <li
                                key={imp.id}
                                className="p-2.5 rounded-lg bg-black/50 border border-white/10 flex items-start justify-between gap-2"
                              >
                                <div className="min-w-0">
                                  <span className="text-[10px] font-mono text-cyan-300">{imp.date}</span>
                                  <p className="text-xs text-white/85 break-words">{imp.summary}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteLearningItem(imp.id)}
                                  className="p-1 rounded text-white/40 hover:text-red-400 cursor-pointer shrink-0"
                                  aria-label={`Delete daily review ${imp.date}`}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>

                      {/* Add Learning Note */}
                      <section className="space-y-2.5">
                        <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                          Habits, Likes, Dislikes & Mistakes
                        </h3>
                        <form onSubmit={handleAddLearningNote} className="space-y-2">
                          <div className="flex gap-2">
                            <select
                              aria-label="Learning category"
                              value={newLearnType}
                              onChange={(e) => setNewLearnType(e.target.value as any)}
                              className="bg-[#0A0E17] border border-cyan-500/30 rounded-xl px-2.5 py-2 text-xs text-cyan-200 outline-none"
                            >
                              <option value="habits">Habit</option>
                              <option value="likes">Like</option>
                              <option value="dislikes">Dislike</option>
                              <option value="mistakes">Mistake</option>
                            </select>
                            <input
                              type="text"
                              aria-label="Add learning note"
                              value={newLearnText}
                              onChange={(e) => setNewLearnText(e.target.value)}
                              placeholder="Add habit, preference, or mistake..."
                              className="flex-1 bg-[#0A0E17] border border-cyan-500/30 focus:border-cyan-400 rounded-xl px-3 py-2 text-sm text-white placeholder:text-white/30 outline-none"
                            />
                            <button
                              type="submit"
                              disabled={!newLearnText.trim() || submitting}
                              className="px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-black text-xs font-bold cursor-pointer disabled:opacity-40"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                        </form>

                        {(
                          [
                            ["habits", "Habit", learning.habits],
                            ["likes", "Like", learning.likes],
                            ["dislikes", "Dislike", learning.dislikes],
                            ["mistakes", "Past Mistake", learning.mistakes],
                          ] as const
                        ).every(([, , list]) => list.length === 0) ? (
                          <div className="p-4 rounded-xl bg-[#090D16] border border-white/10 text-xs text-white/45 text-center">
                            No habits, likes, dislikes, or mistakes learned yet.
                          </div>
                        ) : (
                          <ul className="space-y-2">
                            {(
                              [
                                ["habits", "Habit", learning.habits],
                                ["likes", "Like", learning.likes],
                                ["dislikes", "Dislike", learning.dislikes],
                                ["mistakes", "Mistake", learning.mistakes],
                              ] as const
                            ).flatMap(([, label, list]) =>
                              list.map((item) => (
                                <li
                                  key={item.id}
                                  className="p-3 rounded-xl bg-[#0A0E17] border border-white/10 flex items-start justify-between gap-2.5"
                                >
                                  <div className="min-w-0 space-y-1">
                                    <span className="inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                                      {label}
                                    </span>
                                    <p className="text-sm text-white/95 break-words">{item.text}</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteLearningItem(item.id)}
                                    className="p-1.5 rounded-lg text-white/50 hover:text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer shrink-0"
                                    aria-label={`Delete learning ${item.text}`}
                                    title="Delete"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </li>
                              ))
                            )}
                          </ul>
                        )}
                      </section>

                      {/* Gaming Skills Section */}
                      <section className="space-y-2.5">
                        <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
                          <Gamepad2 size={14} />
                          <span>Gaming Skills ({learning.gamingSkills.length})</span>
                        </h3>

                        {learning.gamingSkills.length === 0 ? (
                          <div className="p-4 rounded-xl bg-[#090D16] border border-white/10 text-xs text-white/45 text-center">
                            No games played yet. Game scores and strategies appear here.
                          </div>
                        ) : (
                          <ul className="space-y-2.5">
                            {learning.gamingSkills.map((game) => (
                              <li
                                key={game.id}
                                className="p-3.5 rounded-xl bg-[#0A0E17] border border-cyan-500/30 space-y-1.5"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-bold text-white">{game.gameName}</span>
                                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-400/40">
                                      {game.status}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteLearningItem(game.id)}
                                    className="p-1.5 rounded-lg text-white/50 hover:text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer shrink-0"
                                    aria-label={`Delete game skill ${game.gameName}`}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                                <div className="text-xs text-cyan-200/80 font-mono">
                                  Games: {game.gamesPlayed} • Best: {game.bestScore} • Last: {game.lastScore}
                                </div>
                                {game.observations && (
                                  <p className="text-xs text-white/75 break-words">
                                    <strong className="text-white/90">Seen:</strong> {game.observations}
                                  </p>
                                )}
                                {game.strategy && (
                                  <p className="text-xs text-white/75 break-words">
                                    <strong className="text-white/90">How to play:</strong> {game.strategy}
                                  </p>
                                )}
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    </div>
                  )}
                </div>

                {/* Sticky Red Delete All Footer with Confirmation */}
                <div className="shrink-0 p-4 border-t border-cyan-500/20 bg-[#080B12]">
                  {confirmDeleteAll ? (
                    <div
                      className="p-3.5 rounded-xl bg-red-950/50 border border-red-500/60 space-y-3"
                      role="alertdialog"
                      aria-label="Confirm delete all memory and chat"
                    >
                      <div className="flex items-start gap-2.5 text-red-200">
                        <AlertTriangle size={18} className="text-red-400 shrink-0 mt-0.5" />
                        <p className="text-xs leading-relaxed">
                          Are you sure? This will permanently delete all personal memories, standing rules, tasks, and chat history.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAll(false)}
                          disabled={deletingAll}
                          className="flex-1 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmDeleteAll}
                          disabled={deletingAll}
                          className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          {deletingAll ? "Deleting..." : "Confirm Delete All"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteAll(true)}
                      className="w-full py-3 rounded-xl bg-red-600/20 hover:bg-red-600/35 border border-red-500/60 text-red-300 hover:text-red-200 font-bold text-sm tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Trash2 size={16} />
                      <span>Delete all memory and chat</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
