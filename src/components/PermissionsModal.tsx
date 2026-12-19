import React, { useState, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Shield,
  X,
  Monitor,
  Hand,
  Mic,
  Camera,
  SwitchCamera,
  Activity,
  Trash2,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  MapPin,
  Bell,
} from "lucide-react";
import {
  ActionSessionLogEntry,
  DevicePermissionsState,
  PermissionKey,
} from "../services/phoneControlService";
import NativePhoneControl, {
  isAndroidNative,
  ZoyaServiceStatus,
} from "../plugins/phoneControl";

interface PermissionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  permissions: DevicePermissionsState;
  onTogglePermission: (key: PermissionKey) => void;
  automationPhoneControl?: boolean;
  onToggleAutomationPhoneControl?: () => void;
  actionLog: ActionSessionLogEntry[];
  onClearActionLog: () => void;
}

const PERMISSION_ITEMS: Array<{
  key: PermissionKey;
  label: string;
  hindiDesc: string;
  icon: React.ReactNode;
}> = [
  {
    key: "screen",
    label: "Screen",
    hindiDesc: "Allow Suhani to capture & read the screen (MediaProjection)",
    icon: <Monitor size={17} className="text-cyan-300" />,
  },
  {
    key: "touch",
    label: "Touch",
    hindiDesc: "Allow Suhani to tap, type, scroll, swipe & message (Accessibility)",
    icon: <Hand size={17} className="text-cyan-300" />,
  },
  {
    key: "mic",
    label: "Mic",
    hindiDesc: "Allow Suhani voice listening & microphone capture",
    icon: <Mic size={17} className="text-cyan-300" />,
  },
  {
    key: "frontCamera",
    label: "Front Camera",
    hindiDesc: "Allow Suhani to use the front camera when asked by voice",
    icon: <Camera size={17} className="text-cyan-300" />,
  },
  {
    key: "backCamera",
    label: "Back Camera",
    hindiDesc: "Allow Suhani to use the back camera when asked by voice",
    icon: <SwitchCamera size={17} className="text-cyan-300" />,
  },
  {
    key: "location",
    label: "Location",
    hindiDesc: "सुबह की ब्रीफ़िंग में आज के मौसम (Open-Meteo) के लिए",
    icon: <MapPin size={17} className="text-cyan-300" />,
  },
  {
    key: "notifications",
    label: "Notifications",
    hindiDesc: "चुने हुए ऐप्स के नए मैसेज पढ़कर सुनाने और जवाब देने के लिए",
    icon: <Bell size={17} className="text-cyan-300" />,
  },
];

export default function PermissionsModal({
  isOpen,
  onClose,
  permissions,
  onTogglePermission,
  automationPhoneControl = false,
  onToggleAutomationPhoneControl,
  actionLog,
  onClearActionLog,
}: PermissionsModalProps) {
  const [nativeStatus, setNativeStatus] = useState<ZoyaServiceStatus | null>(null);
  const [statusFeedback, setStatusFeedback] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    NativePhoneControl.getServiceStatus()
      .then((s) => setNativeStatus(s))
      .catch(() => {});
  }, [isOpen]);

  const handleOpenAccessibility = async () => {
    try {
      await NativePhoneControl.openAccessibilitySettings();
      setStatusFeedback("Opened Android Accessibility Settings.");
    } catch (e: any) {
      setStatusFeedback(e?.message || "Available on Android APK.");
    }
  };

  const handleRequestScreenCapture = async () => {
    try {
      const res = await NativePhoneControl.requestScreenCapture();
      setStatusFeedback(
        res.granted
          ? "Screen capture permission granted."
          : "Screen capture is active on Android APK."
      );
      const updated = await NativePhoneControl.getServiceStatus();
      setNativeStatus(updated);
    } catch (e: any) {
      setStatusFeedback(e?.message || "Screen capture permission denied or unavailable.");
    }
  };

  const handleOpenNotificationAccess = async () => {
    try {
      await NativePhoneControl.openNotificationAccessSettings();
      setStatusFeedback("Opened Android Notification Access Settings.");
    } catch (e: any) {
      setStatusFeedback(e?.message || "Available on Android APK.");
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
          aria-label="Settings Permissions and Action Log"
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
                  <Shield size={20} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-lg font-bold tracking-wider uppercase text-white truncate">
                    Permissions & Control
                  </h2>
                  <p className="text-xs text-cyan-300/70 truncate">
                    Disabled toggles strictly block Suhani from acting
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
                aria-label="Close Permissions"
                title="Close Permissions"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* 5 Separate Toggles */}
              <section className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300">
                  Device Access Toggles
                </h3>

                <div className="space-y-2">
                  {PERMISSION_ITEMS.map((item) => {
                    const enabled = permissions[item.key];
                    return (
                      <div
                        key={item.key}
                        className={`p-3.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                          enabled
                            ? "bg-[#0A111D] border-cyan-400/40"
                            : "bg-[#090C13] border-white/10"
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-0.5">
                            {item.icon}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-white">{item.label}</span>
                              <span
                                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                                  enabled
                                    ? "bg-cyan-500/15 text-cyan-300 border-cyan-400/40"
                                    : "bg-white/5 text-white/45 border-white/10"
                                }`}
                              >
                                {enabled ? "ON" : "OFF"}
                              </span>
                            </div>
                            <p className="text-xs text-white/55 leading-snug mt-0.5">
                              {item.hindiDesc}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`Toggle ${item.label} permission`}
                          onClick={() => onTogglePermission(item.key)}
                          className={`relative w-12 h-6 rounded-full transition-colors cursor-pointer shrink-0 border ${
                            enabled
                              ? "bg-cyan-500 border-cyan-300"
                              : "bg-white/10 border-white/20"
                          }`}
                        >
                          <span
                            className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                              enabled ? "translate-x-6" : "translate-x-1"
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}

                  {/* Automation Phone Control Permission (OFF by default) */}
                  {onToggleAutomationPhoneControl && (
                    <div
                      className={`p-3.5 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                        automationPhoneControl
                          ? "bg-[#0A111D] border-cyan-400/40"
                          : "bg-[#120E12] border-amber-400/35"
                      }`}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center shrink-0 mt-0.5">
                          <Shield size={17} className="text-amber-300" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-white">
                              ऑटोमेशन से फ़ोन कंट्रोल की अनुमति
                            </span>
                            <span
                              className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border ${
                                automationPhoneControl
                                  ? "bg-cyan-500/15 text-cyan-300 border-cyan-400/40"
                                  : "bg-amber-500/15 text-amber-300 border-amber-400/40"
                              }`}
                            >
                              {automationPhoneControl ? "ON" : "OFF"}
                            </span>
                          </div>
                          <p className="text-xs text-white/55 leading-snug mt-0.5">
                            बंद होने पर &lsquo;काम करना&rsquo; (action) ऑटोमेशन तय समय पर फ़ोन कंट्रोल नहीं करेंगे।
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
                  )}
                </div>
              </section>

              {/* Android Native Services Bridge Status */}
              <section className="p-3.5 rounded-xl bg-[#080D16] border border-cyan-500/25 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-cyan-300">
                    Android Native Plugin Status
                  </span>
                  <span className="text-[11px] font-mono text-white/50">
                    {isAndroidNative() ? "Android APK" : "Web Preview"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2.5 rounded-lg bg-black/50 border border-white/10 flex items-center gap-2">
                    {nativeStatus?.accessibilityEnabled ? (
                      <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle size={14} className="text-amber-400 shrink-0" />
                    )}
                    <span className="truncate text-white/80">
                      Accessibility: {nativeStatus?.accessibilityEnabled ? "Active" : "Setup"}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-white/10 flex items-center gap-2">
                    {nativeStatus?.screenCaptureReady ? (
                      <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle size={14} className="text-amber-400 shrink-0" />
                    )}
                    <span className="truncate text-white/80">
                      Screen Cast: {nativeStatus?.screenCaptureReady ? "Ready" : "Prompt"}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-white/10 flex items-center gap-2 col-span-2">
                    {nativeStatus?.notificationAccessEnabled ? (
                      <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                    ) : (
                      <AlertCircle size={14} className="text-amber-400 shrink-0" />
                    )}
                    <span className="truncate text-white/80">
                      Notification Access: {nativeStatus?.notificationAccessEnabled ? "Active" : "Setup"}
                    </span>
                  </div>
                </div>

                {isAndroidNative() && (
                  <div className="space-y-2 pt-1">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleOpenAccessibility}
                        className="flex-1 py-2 px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ExternalLink size={12} />
                        <span>Accessibility Settings</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRequestScreenCapture}
                        className="flex-1 py-2 px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Monitor size={12} />
                        <span>Grant Screen Cast</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={handleOpenNotificationAccess}
                      className="w-full py-2 px-3 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Bell size={12} />
                      <span>Notification Access Settings</span>
                    </button>
                  </div>
                )}

                {statusFeedback && (
                  <p className="text-[11px] text-cyan-300/90">{statusFeedback}</p>
                )}
              </section>

              {/* Session Action Log */}
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-cyan-300 flex items-center gap-1.5">
                    <Activity size={14} />
                    <span>Session Action Log ({actionLog.length})</span>
                  </h3>
                  {actionLog.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearActionLog}
                      className="text-[11px] text-red-300 hover:text-red-200 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 size={12} />
                      <span>Clear Log</span>
                    </button>
                  )}
                </div>

                {actionLog.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#090D16] border border-white/10 text-xs text-white/45 text-center">
                    No phone actions recorded in this session yet.
                  </div>
                ) : (
                  <ul className="space-y-2" data-testid="session-action-log">
                    {actionLog.map((entry) => (
                      <li
                        key={entry.id}
                        className="p-3 rounded-xl bg-[#090D16] border border-white/10 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-white truncate">
                            {entry.action}
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                              entry.status === "executed"
                                ? "bg-emerald-500/15 text-emerald-300 border-emerald-400/40"
                                : entry.status === "blocked_by_permission"
                                ? "bg-red-500/15 text-red-300 border-red-400/40"
                                : entry.status === "awaiting_voice_confirmation"
                                ? "bg-amber-500/15 text-amber-300 border-amber-400/40"
                                : "bg-white/10 text-white/60 border-white/20"
                            }`}
                          >
                            {entry.status.replace(/_/g, " ")}
                          </span>
                        </div>
                        <p className="text-xs text-white/75 break-words">{entry.details}</p>
                        <p className="text-[10px] text-white/40">
                          {new Date(entry.timestamp).toLocaleTimeString()}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
