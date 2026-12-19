import {
  executeVoiceToolCall,
  PendingWhatsAppVerification,
  VoiceToolExecutionResult,
} from "./voiceActions";
import { AutomationSchedule, AutomationType } from "./automationClient";

export interface StagedAutomationDraft {
  id: string;
  type: AutomationType;
  title: string;
  message: string;
  actionText: string;
  time: string; // HH:MM
  schedule: AutomationSchedule;
}

export type MemoryCommandAction =
  | { type: "save_personal_memory"; text: string }
  | { type: "add_standing_rule"; rule: string }
  | { type: "remove_standing_rule"; query: string }
  | { type: "add_task_memory"; text: string }
  | { type: "clear_chat_history" }
  | { type: "open_brain"; tab?: "personal" | "chat" | "tasks" | "learning" }
  | { type: "open_automation" }
  | { type: "stage_automation"; automation: StagedAutomationDraft };

export interface PhoneCommandAction {
  toolName: "phone_send_message" | "phone_switch_app" | "phone_type";
  args: Record<string, any>;
}

export interface ProcessedTextCommand {
  matched: boolean;
  result?: VoiceToolExecutionResult;
  memoryAction?: MemoryCommandAction;
  phoneAction?: PhoneCommandAction;
}

function parseHindiTimeToHHMM(rawTimeClause: string): string | null {
  const s = (rawTimeClause || "").trim().toLowerCase();
  const numMatch = s.match(/(\d{1,2})(?::(\d{2}))?/);
  if (!numMatch) return null;

  let hour = Number(numMatch[1]);
  const minute = numMatch[2] ? Number(numMatch[2]) : 0;
  if (Number.isNaN(hour) || Number.isNaN(minute) || minute < 0 || minute > 59 || hour > 23) {
    return null;
  }

  const isMorning = /(?:सुबह|subah|morning|am\b)/i.test(s);
  const isEveningOrNight = /(?:शाम|रात|दोपहर\s*बाद|shaam|sham|raat|evening|night|pm\b)/i.test(s);
  const isNoon = /(?:दोपहर|dopahar|afternoon)/i.test(s);

  if (isEveningOrNight && hour < 12) {
    hour += 12;
  } else if (isNoon && hour >= 1 && hour <= 11) {
    hour += 12;
  } else if (isMorning && hour === 12) {
    hour = 0;
  }

  if (hour < 0 || hour > 23) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function parseAutomationVoiceCommand(command: string): StagedAutomationDraft | null {
  let raw = (command || "").trim();
  if (!raw) return null;

  // Strip optional assistant wake prefix: "सुहानी, ..." or "Suhani, ..."
  raw = raw.replace(/^(?:सुहानी|ज़ोया|जोया|suhani|zoya)\s*,?\s*/i, "").trim();

  // Detect schedule: daily vs once vs weekdays
  let schedule: AutomationSchedule = "once";
  if (/(?:रोज़|रोज|हर\s*दिन|प्रतिदिन|daily|every\s*day|roj|roz)/i.test(raw)) {
    schedule = "daily";
  } else if (/(?:weekdays|सोमवार\s*से\s*शुक्रवार|मंडे\s*टू\s*फ्राइडे)/i.test(raw)) {
    schedule = "weekdays";
  }

  // Must have an explicit time cue like "सुबह 8 बजे", "8:30 बजे", "8:00 am", "at 8:00"
  // Note: JS \b does not match Devanagari characters, so use explicit lookahead/whitespace boundaries
  const timePattern =
    /(?:(?:रोज़|रोज|हर\s*दिन|कल|आज|daily|everyday|roj|roz|tomorrow|today)\s+)*(?:(?:सुबह|शाम|रात|दोपहर|subah|shaam|sham|raat|dopahar|at)\s+)?\d{1,2}(?::\d{2})?\s*(?:बजे|baje|am|pm)(?=\s|$|[,।!?.])|(?:^|\s)at\s+\d{1,2}(?::\d{2})?(?=\s|$|[,।!?.])/i;

  const timeMatch = raw.match(timePattern);
  if (!timeMatch) return null;

  const hhmm = parseHindiTimeToHHMM(timeMatch[0]);
  if (!hhmm) return null;

  // Extract body after stripping schedule/time phrase
  let body = raw
    .replace(timeMatch[0], " ")
    .replace(/(?:^|\s)(?:रोज़|रोज|हर\s*दिन|प्रतिदिन|कल|आज|daily|everyday|every\s*day|roj|roz)(?=\s|$)/gi, " ")
    .replace(/^(?:को|पर)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[,:.\-]+\s*/, "")
    .replace(/[!?.।]+$/, "")
    .trim();

  if (!body) return null;

  // Determine Automation Type: reminder vs message vs action
  let type: AutomationType = "message";
  const isReminder =
    /^(?:मुझे\s+)?(?:याद\s*(?:दिलाना|दिला\s*देना|करवाना)|रिमाइंडर|remind\s*me|yaad\s*dilana)/i.test(
      body
    );

  const isPhoneAction =
    /(?:whatsapp|व्हाट्सएप|sms|मैसेज\s*(?:लिखो|भेजो|करो)|लिखो|खोलो|खोलना|चलाओ|टाइप|टैप|स्क्रॉल|स्वाइप|ऐप|open\s+|send\s+|type\s+|write\s+)/i.test(
      body
    ) && !/^(?:मुझे\s+.*(?:बोलो|कहो|सुनाओ|बताओ)|say\s+|speak\s+)/i.test(body);

  if (isPhoneAction) {
    type = "action";
  } else if (isReminder) {
    type = "reminder";
    body = body
      .replace(/^(?:मुझे\s+)?(?:याद\s*(?:दिलाना|दिला\s*देना|करवाना)|रिमाइंडर\s*(?:देना)?|remind\s*me\s*(?:to)?|yaad\s*dilana\s*(?:ki)?)\s*/i, "")
      .trim();
  } else {
    type = "message";
    body = body.replace(/^(?:मुझे\s+)?(?:गुड|संदेश|मैसेज)\s*/i, (m) => m).trim();
  }

  if (!body) return null;

  return {
    id: `stage_auto_${Date.now()}`,
    type,
    title: body.slice(0, 48),
    message: type === "action" ? "" : body,
    actionText: type === "action" ? body : "",
    time: hhmm,
    schedule,
  };
}

export function parseMemoryVoiceCommand(command: string): MemoryCommandAction | null {
  const raw = (command || "").trim();
  if (!raw) return null;

  // 0. Open Brain / Memory screen: "सुहानी, ब्रेन दिखाओ", "ज़ोया, ब्रेन दिखाओ", "ब्रेन दिखाओ", "मेमोरी दिखाओ", "suhani show brain"
  if (
    /^(?:(?:सुहानी|ज़ोया|जोया|suhani|zoya)\s*,?\s*)?(?:मेरा\s+|अपना\s+|my\s+)?(?:ब्रेन|मेमोरी|दिमाग|लर्निंग|brain|memory|learning)\s*(?:दिखाओ|दिखाइए|खोलो|खोलिए|show|open)(?:\s*(?:दो|करो|कर\s*दो))?[!?.।]*$/i.test(
      raw
    ) ||
    /^(?:(?:सुहानी|ज़ोया|suhani|zoya)\s*,?\s*)?(?:show|open)\s+(?:my\s+|your\s+)?(?:brain|memory|learning)[!?.।]*$/i.test(
      raw
    )
  ) {
    const wantsLearning = /लर्निंग|learning/i.test(raw);
    return { type: "open_brain", tab: wantsLearning ? "learning" : "personal" };
  }

  // 0b. Open Automation screen: "ऑटोमेशन दिखाओ", "automation open karo"
  if (
    /^(?:(?:सुहानी|ज़ोया|जोया|suhani|zoya)\s*,?\s*)?(?:मेरा\s+|अपना\s+|my\s+)?(?:ऑटोमेशन|automation|automations)\s*(?:दिखाओ|दिखाइए|खोलो|खोलिए|show|open)[!?.।]*$/i.test(
      raw
    )
  ) {
    return { type: "open_automation" };
  }

  // 0c. Scheduled Automation voice command: "सुहानी, रोज़ सुबह 8 बजे रोहन को WhatsApp पर सुप्रभात लिखो"
  const stagedAuto = parseAutomationVoiceCommand(raw);
  if (stagedAuto) {
    return { type: "stage_automation", automation: stagedAuto };
  }

  // 1. Clear Chat History: "चैट हिस्ट्री डिलीट करो", "chat history delete karo", etc.
  if (
    /^(?:कृपया\s+|जरा\s+|plz\s+|please\s+)?(?:मेरी\s+|सारी\s+|meri\s+|saari\s+|sari\s+|all\s+)?(?:चैट\s*हिस्ट्री|चैट|chat\s*history|chats?)\s*(?:डिलीट|साफ़|साफ|हटाओ|क्लियर|delete|clear|remove|wipe)(?:\s*(?:करो|कर\s*दो|दीजिए|karo|kardo|kar\s*do))?[!?.।]*$/i.test(
      raw
    ) ||
    /^(?:delete|clear|wipe)\s+(?:my\s+|all\s+)?(?:chat\s*history|chats?)[!?.।]*$/i.test(raw)
  ) {
    return { type: "clear_chat_history" };
  }

  // 2. Remove Standing Rule: "वो नियम बंद करो", "नियम बंद करो", "rule band karo", "बॉस बोलना बंद करो"
  const removeRuleDevanagari =
    raw.match(/^(?:वो|यह|ये|वह|सारे|सभी)?\s*(?:नियम|रूल)\s*(?:बंद|हटा|डिलीट|खत्म)\s*(?:करो|कर\s*दो|दीजिए)?[!?.।]*$/i) ||
    raw.match(/^(?:वो|यह|ये|वह|सारे|सभी)?\s*(.+?)\s*(?:वाला\s*)?(?:नियम|रूल)\s*(?:बंद|हटा|डिलीट|खत्म)\s*(?:करो|कर\s*दो|दीजिए)?[!?.।]*$/i) ||
    raw.match(/^(?:मुझे\s+)?(.+?)\s*(?:बोलना|कहना|बुलाना)\s+बंद\s*(?:करो|कर\s*दो|दीजिए)?[!?.।]*$/i);

  if (removeRuleDevanagari) {
    const candidateQuery = (removeRuleDevanagari[1] || "").trim();
    const isAll = /^(?:सारे|सभी|all|sab|saare|sare)$/i.test(raw) || /^(?:सारे|सभी)$/i.test(candidateQuery);
    return {
      type: "remove_standing_rule",
      query: isAll ? "all" : candidateQuery,
    };
  }

  const removeRuleHinglish =
    raw.match(/^(?:wo|woh|ye|yeh|is|iss|us|uss|saare|sare|sab|all)?\s*(.+?)\s*(?:wala\s*)?(?:niyam|rule)\s*(?:band|hatao|hata|delete|remove|stop|khatam)(?:\s*(?:karo|kardo|kar\s*do))?[!?.।]*$/i) ||
    raw.match(/^(?:wo|woh|ye|yeh|saare|sare|sab|all)?\s*(?:niyam|rule)\s*(?:band|hatao|hata|delete|remove|stop|khatam)(?:\s*(?:karo|kardo|kar\s*do))?[!?.।]*$/i) ||
    raw.match(/^(?:mujhe\s+(.+?)\s*(?:bolna|kehna|bulana)\s+band\s*(?:karo|kardo|kar\s*do)?|stop\s+calling\s+me\s+(.+)|remove\s+(?:the\s+)?(.+?)\s*rule)[!?.।]*$/i);

  if (removeRuleHinglish) {
    const candidateQuery = (
      removeRuleHinglish[1] ||
      removeRuleHinglish[2] ||
      removeRuleHinglish[3] ||
      ""
    ).trim();
    const isAll = /^(?:saare|sare|sab|all)$/i.test(candidateQuery) || /\b(?:saare|sare|all)\s+(?:niyam|rules?)\b/i.test(raw);
    return {
      type: "remove_standing_rule",
      query: isAll ? "all" : candidateQuery,
    };
  }

  // 3. Personal Memory: "ये याद रखो ...", "ye yaad rakho ...", "remember that ..."
  const personalDevanagari = raw.match(
    /^(?:(?:सुहानी|ज़ोया|जोया)\s*,?\s*)?(?:मेरी\s+ये\s+बात\s+|ये\s+|यह\s+)?याद\s*(?:रखो|रखना|रख\s*लो)\s*(?:कि\s+)?(.+)$/i
  );
  if (personalDevanagari && personalDevanagari[1]?.trim()) {
    return {
      type: "save_personal_memory",
      text: personalDevanagari[1].trim().replace(/[!?.।]+$/, "").trim(),
    };
  }

  const personalHinglish =
    raw.match(/^(?:(?:suhani|zoya)\s*,?\s*)?(?:meri\s+ye\s+baat\s+|ye\s+|yeh\s+|iss?\s+baat\s+ko\s+)?yaad\s*(?:rakho|rakhna|rakh\s*lo)\s*(?:ki\s+)?(.+)$/i) ||
    raw.match(/^(?:(?:suhani|zoya)\s*,?\s*)?remember\s+(?:that\s+|this\s*:?\s*)?(.+)$/i);
  if (personalHinglish && personalHinglish[1]?.trim()) {
    return {
      type: "save_personal_memory",
      text: personalHinglish[1].trim().replace(/[!?.।]+$/, "").trim(),
    };
  }

  // 4. Task Memory (7 days): "याद दिलाना ...", "टास्क जोड़ो ...", "task add karo ..."
  const taskMatch =
    raw.match(/^(?:मुझे\s+)?याद\s*(?:दिलाना|दिला\s*देना)\s*(?:कि\s+)?(.+)$/i) ||
    raw.match(/^(?:नया\s+)?(?:टास्क|रिमाइंडर)\s*(?:जोड़ो|बनाओ|डालो|लिखो|रखो)\s*:?\s*(.+)$/i) ||
    raw.match(/^(?:mujhe\s+)?yaad\s*(?:dilana|dila\s*dena)\s*(?:ki\s+)?(.+)$/i) ||
    raw.match(/^(?:add\s+task|new\s+task|task\s+add\s+karo|reminder\s+add\s+karo)\s*:?\s*(.+)$/i);
  if (taskMatch && taskMatch[1]?.trim()) {
    return {
      type: "add_task_memory",
      text: taskMatch[1].trim().replace(/[!?.।]+$/, "").trim(),
    };
  }

  // 5. Standing Rules: "मुझे बॉस बोलो", "हमेशा ... करो", "नियम जोड़ो ...", "call me ..."
  if (
    /^(?:मुझे\s+.+?\s*(?:बोलो|कहो|बुलाओ)|हमेशा\s+(?:मुझे\s+)?.+|अब\s*से\s+.+|नया\s*नियम\s*:?\s*.+|नियम\s*जोड़ो\s*:?\s*.+)$/i.test(
      raw
    ) ||
    /^(?:mujhe\s+.+?\s*(?:bolo|kaho|bulao)|hamesha\s+.+|ab\s*se\s+.+|(?:new|add)\s+rule\s*:?\s*.+|rule\s+add\s+karo\s*:?\s*.+|(?:always\s+)?call\s+me\s+.+)$/i.test(
      raw
    )
  ) {
    const cleanedRule = raw
      .replace(/^(?:नया\s*नियम|नियम\s*जोड़ो|(?:new|add)\s+rule|rule\s+add\s+karo)\s*:?\s*/i, "")
      .replace(/[!?.।]+$/, "")
      .trim();
    if (cleanedRule) {
      return {
        type: "add_standing_rule",
        rule: cleanedRule,
      };
    }
  }

  return null;
}

export function processCommand(
  command: string,
  pendingWhatsApp: PendingWhatsAppVerification | null = null
): ProcessedTextCommand {
  const raw = command.trim();
  const lowerCmd = raw.toLowerCase();

  // 0. Check Memory & Automation Voice Commands first
  const memoryAction = parseMemoryVoiceCommand(raw);
  if (memoryAction) {
    let fallbackReply = "जी बिल्कुल, मैंने सेव कर लिया है।";
    if (memoryAction.type === "save_personal_memory") {
      fallbackReply = `जी बिल्कुल! मैंने याद रख लिया है: "${memoryAction.text}"।`;
    } else if (memoryAction.type === "add_standing_rule") {
      fallbackReply = `जी बिल्कुल! यह नियम हमेशा के लिए सेव कर लिया है: "${memoryAction.rule}"।`;
    } else if (memoryAction.type === "remove_standing_rule") {
      fallbackReply = "जी बिल्कुल, मैंने वह नियम हटा दिया है।";
    } else if (memoryAction.type === "add_task_memory") {
      fallbackReply = `जी, मैंने यह टास्क 7 दिनों के लिए सेव कर लिया है: "${memoryAction.text}"।`;
    } else if (memoryAction.type === "clear_chat_history") {
      fallbackReply = "जी, मैंने पूरी चैट हिस्ट्री साफ़ कर दी है।";
    } else if (memoryAction.type === "open_brain") {
      fallbackReply = "जी, मैंने आपका ब्रेन और मेमोरी पैनल खोल दिया है।";
    } else if (memoryAction.type === "open_automation") {
      fallbackReply = "जी, मैंने सुहानी का ऑटोमेशन पैनल खोल दिया है।";
    } else if (memoryAction.type === "stage_automation") {
      const a = memoryAction.automation;
      const summaryLabel = a.type === "action" ? a.actionText : a.message;
      fallbackReply = `जी बॉस, समय ${a.time} बजे के लिए "${summaryLabel}" — क्या यही काम तय समय पर करना है?`;
    }

    return {
      matched: true,
      memoryAction,
      result: {
        ok: true,
        fallbackReply,
        toolResponse: { status: "success", message: fallbackReply },
      },
    };
  }

  // If a WhatsApp verification is currently pending, handle quick text confirmation or cancellation
  if (pendingWhatsApp) {
    if (/^(haan|han|yes|yep|yeah|sahi hai|theek hai|thik hai|confirm|bhej do|send|ok|okay)\b/i.test(lowerCmd)) {
      return {
        matched: true,
        result: executeVoiceToolCall(
          "confirm_and_open_whatsapp",
          {
            phoneNumber: pendingWhatsApp.digits,
            message: pendingWhatsApp.message,
            recipientName: pendingWhatsApp.recipientName,
          },
          pendingWhatsApp
        ),
      };
    }
    if (/^(nahi|no|cancel|mat bhejo|rehne do|stop)\b/i.test(lowerCmd)) {
      return {
        matched: true,
        result: executeVoiceToolCall("cancel_whatsapp_draft", {}, pendingWhatsApp),
      };
    }
  }

  // Phone-control message action (contact/name based): e.g. "रोहन को WhatsApp पर लिखो: सुप्रभात" or "रोहन को WhatsApp पर सुप्रभात लिखो"
  const phoneMsgMatch =
    raw.match(/^(.+?)\s+को\s+(whatsapp|व्हाट्सएप|sms)\s+(?:पर|पे|में)\s+(?:लिखो|भेजो|मैसेज\s*(?:लिखो|भेजो))\s*[:\-]\s*(.+)$/i) ||
    raw.match(/^(.+?)\s+को\s+(whatsapp|व्हाट्सएप|sms)\s+(?:पर|पे|में)\s+(.+?)\s+(?:लिखो|भेजो)$/i) ||
    raw.match(/^(whatsapp|sms)\s+(?:पर|पे|on)\s+(.+?)\s+(?:को|to)\s+[:\-]?\s*(.+?)\s*(?:लिखो|भेजो|send|write)?$/i);

  if (phoneMsgMatch) {
    const isAppFirst = /^(whatsapp|sms)$/i.test(phoneMsgMatch[1].trim());
    const recipient = (isAppFirst ? phoneMsgMatch[2] : phoneMsgMatch[1]).trim();
    const rawApp = (isAppFirst ? phoneMsgMatch[1] : phoneMsgMatch[2]).trim().toLowerCase();
    const message = phoneMsgMatch[3].trim().replace(/^[:\-\s]+/, "");
    // Only route directly to phone_send_message if recipient is a contact name (not a 10+ digit number, which uses verify_whatsapp_number)
    if (recipient && message && !/^\+?\d{10,15}$/.test(recipient.replace(/\s+/g, ""))) {
      return {
        matched: true,
        phoneAction: {
          toolName: "phone_send_message",
          args: {
            app: rawApp.includes("sms") ? "sms" : "whatsapp",
            recipient,
            message,
          },
        },
      };
    }
  }

  // Phone-control switch/open native app: e.g. "WhatsApp खोलो", "YouTube ऐप खोलो"
  const appOpenMatch = raw.match(
    /^([a-zA-Z0-9\s._-]+?)(?:\s+(?:ऐप|app))?\s+(?:खोलो|खोलिए|चलाओ|ओपन\s*करो)$/i
  );
  if (appOpenMatch && appOpenMatch[1]?.trim()) {
    return {
      matched: true,
      phoneAction: {
        toolName: "phone_switch_app",
        args: { appName: appOpenMatch[1].trim() },
      },
    };
  }

  // WhatsApp: always stage verification first (never bypass number verification)
  const waMatch =
    raw.match(
      /(?:send\s+(?:a\s+)?)?whatsapp\s+(?:message\s+)?to\s+([\d+\-\s]{10,18})\s+(?:saying|message|that|:)\s+(.+)$/i
    ) ||
    raw.match(
      /whatsapp\s+(?:pe|par)\s+([\d+\-\s]{10,18})\s+(?:ko)\s+(.+?)\s+(?:message\s+)?(?:bhejo|send\s*karo)$/i
    );
  if (waMatch) {
    return {
      matched: true,
      result: executeVoiceToolCall(
        "verify_whatsapp_number",
        {
          phoneNumber: waMatch[1].trim(),
          message: waMatch[2].trim(),
        },
        pendingWhatsApp
      ),
    };
  }

  // YouTube
  const ytMatch =
    raw.match(/^(?:play|search|chalao|suno)\s+(.+?)\s+(?:on|pe|par)\s+(?:youtube|yt)$/i) ||
    raw.match(/^(?:youtube|yt)\s+(?:pe|par)\s+(.+?)\s+(?:chalao|play|search|kholo)$/i) ||
    raw.match(/^(?:open|kholo)\s+(?:youtube|yt)$/i);
  if (ytMatch) {
    return {
      matched: true,
      result: executeVoiceToolCall(
        "open_youtube",
        { query: (ytMatch[1] || "").trim() },
        pendingWhatsApp
      ),
    };
  }

  // Spotify
  const spotifyMatch =
    raw.match(/^(?:play|search|chalao|suno)\s+(.+?)\s+(?:on|pe|par)\s+spotify$/i) ||
    raw.match(/^spotify\s+(?:pe|par)\s+(.+?)\s+(?:chalao|play|search|kholo)$/i) ||
    raw.match(/^(?:open|kholo)\s+spotify$/i);
  if (spotifyMatch) {
    return {
      matched: true,
      result: executeVoiceToolCall(
        "open_spotify",
        { query: (spotifyMatch[1] || "").trim() },
        pendingWhatsApp
      ),
    };
  }

  // Google Search
  const googleMatch =
    raw.match(/^(?:google|search)\s+(?:for\s+)?(.+?)(?:\s+on\s+google)?$/i) ||
    raw.match(/^google\s+(?:pe|par)\s+(.+?)\s+(?:search|dhundo|kholo)$/i);
  if (googleMatch && googleMatch[1]) {
    return {
      matched: true,
      result: executeVoiceToolCall(
        "google_search",
        { query: googleMatch[1].trim() },
        pendingWhatsApp
      ),
    };
  }

  // General website
  const openMatch = raw.match(/^(?:open|kholo)\s+([a-zA-Z0-9._\-\s]+)$/i);
  if (openMatch && openMatch[1]) {
    return {
      matched: true,
      result: executeVoiceToolCall(
        "open_website",
        { site: openMatch[1].trim() },
        pendingWhatsApp
      ),
    };
  }

  return { matched: false };
}
