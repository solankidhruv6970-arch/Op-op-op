import React from "react";
import { motion } from "motion/react";
import { MicOff, RotateCw, MessageSquare } from "lucide-react";

interface Props {
  assistantName?: string;
  onClose: () => void;
  onRetry?: () => void;
  onOpenTextChat?: () => void;
}

export default function PermissionModal({
  assistantName,
  onClose,
  onRetry,
  onOpenTextChat,
}: Props) {
  const companionName = assistantName?.trim() || "Suhani";
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 font-sans"
      role="dialog"
      aria-modal="true"
      aria-label="Microphone Blocked"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#070B12] border border-cyan-400/30 rounded-3xl p-6 sm:p-7 shadow-[0_0_40px_rgba(0,212,255,0.14)] flex flex-col items-center text-center relative overflow-hidden"
      >
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-red-500 via-amber-500 to-cyan-400" />

        <div className="w-16 h-16 rounded-full bg-red-500/15 border border-red-400/30 flex items-center justify-center mb-4">
          <MicOff size={30} className="text-red-400" />
        </div>

        <h2 className="text-2xl font-bold tracking-wide text-white mb-2">
          Microphone Blocked
        </h2>
        <p className="text-white/70 text-sm mb-5 leading-relaxed">
          माइक्रोफ़ोन की अनुमति बंद है। जब तक आप माइक Allow नहीं करते, {companionName} आपकी आवाज़ नहीं सुन पाएगी।
        </p>

        <div className="bg-black/40 border border-white/10 rounded-2xl p-4 text-left w-full mb-6">
          <p className="text-xs font-bold uppercase tracking-wider text-cyan-300 mb-2">
            कैसे चालू करें (How to fix):
          </p>
          <ol className="text-xs text-white/70 list-decimal pl-4 space-y-1.5 leading-relaxed">
            <li>ब्राउज़र के URL बार के पास <strong>lock (🔒)</strong> या <strong>settings (⚙️)</strong> आइकन पर क्लिक करें।</li>
            <li><strong>Microphone</strong> को <strong>Allow</strong> करें।</li>
            <li>अगर ऐप प्रीव्यू फ़्रेम में खुला है और माइक ब्लॉक है, तो उसे नए ब्राउज़र टैब में खोलें या नीचे टेक्स्ट चैट चुनें।</li>
          </ol>
        </div>

        <div className="flex flex-col w-full gap-2.5">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="w-full py-3 px-4 bg-cyan-500 hover:bg-cyan-400 text-black font-bold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCw size={16} />
              <span>Retry Microphone / दोबारा कोशिश करें</span>
            </button>
          )}
          {onOpenTextChat && (
            <button
              type="button"
              onClick={onOpenTextChat}
              className="w-full py-3 px-4 bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <MessageSquare size={16} className="text-cyan-300" />
              <span>Use Text Chat / टेक्स्ट चैट करें</span>
            </button>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="py-2.5 px-3 bg-white/5 hover:bg-white/10 border border-white/10 text-white/85 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
            >
              Refresh Page
            </button>
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-3 bg-white/5 hover:bg-white/10 border border-white/10 text-white/65 text-xs font-semibold rounded-xl transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
