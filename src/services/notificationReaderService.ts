export interface NotificationReaderConfig {
  enabled: boolean;
  allowedPackages: string[];
}

export interface IncomingNotificationItem {
  id: string;
  packageName: string;
  title: string;
  text: string;
  timestamp: number;
}

export interface NotificationAppOption {
  packageName: string;
  label: string;
  sendApp: "whatsapp" | "sms" | "instagram" | "telegram";
}

export const NOTIFICATION_READER_STORAGE_KEY = "suhani_notification_reader_config";

export const SENSITIVE_NOTIFICATION_SPOKEN_TEXT = "एक संवेदनशील मैसेज आया है।";

export const NOTIFICATION_APP_OPTIONS: NotificationAppOption[] = [
  { packageName: "com.whatsapp", label: "WhatsApp", sendApp: "whatsapp" },
  { packageName: "com.whatsapp.w4b", label: "WhatsApp Business", sendApp: "whatsapp" },
  { packageName: "com.google.android.apps.messaging", label: "SMS / Messages", sendApp: "sms" },
  { packageName: "com.android.mms", label: "SMS (Classic)", sendApp: "sms" },
  { packageName: "com.instagram.android", label: "Instagram", sendApp: "instagram" },
  { packageName: "org.telegram.messenger", label: "Telegram", sendApp: "telegram" },
];

export const DEFAULT_ALLOWED_PACKAGES: string[] = [
  "com.whatsapp",
  "com.whatsapp.w4b",
  "com.google.android.apps.messaging",
  "com.android.mms",
];

export const DEFAULT_NOTIFICATION_READER_CONFIG: NotificationReaderConfig = {
  enabled: false,
  allowedPackages: [...DEFAULT_ALLOWED_PACKAGES],
};

export function loadNotificationReaderConfig(): NotificationReaderConfig {
  if (typeof localStorage === "undefined") {
    return {
      enabled: false,
      allowedPackages: [...DEFAULT_ALLOWED_PACKAGES],
    };
  }
  try {
    const raw = localStorage.getItem(NOTIFICATION_READER_STORAGE_KEY);
    if (!raw) {
      return {
        enabled: false,
        allowedPackages: [...DEFAULT_ALLOWED_PACKAGES],
      };
    }
    const parsed = JSON.parse(raw);
    const allowed = Array.isArray(parsed?.allowedPackages)
      ? parsed.allowedPackages.map((p: any) => String(p || "").trim()).filter(Boolean)
      : [...DEFAULT_ALLOWED_PACKAGES];
    return {
      enabled: Boolean(parsed?.enabled),
      allowedPackages: allowed,
    };
  } catch {
    return {
      enabled: false,
      allowedPackages: [...DEFAULT_ALLOWED_PACKAGES],
    };
  }
}

export function saveNotificationReaderConfig(
  next: Partial<NotificationReaderConfig>
): NotificationReaderConfig {
  const sanitized: NotificationReaderConfig = {
    enabled: Boolean(next?.enabled),
    allowedPackages: Array.isArray(next?.allowedPackages)
      ? Array.from(new Set(next.allowedPackages.map((p) => String(p || "").trim()).filter(Boolean)))
      : [...DEFAULT_ALLOWED_PACKAGES],
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(NOTIFICATION_READER_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {}
  }
  return sanitized;
}

const SENSITIVE_NOTIFICATION_REGEX =
  /(?:\botp\b|\bpin\b|\bcvv\b|\bupi\b|\bbank\b|\bdebit\b|\bcredit\b|\bpassword\b|\bpasscode\b|\baccount\s*(?:no|num|number)?\b|\btransaction\b|\bcredited\b|\bdebited\b|\bpaid\b|\brupees\b|\binr\b|\brs\.?\s*\d|₹\s*\d|\bavl\s*bal\b|\bbalance\b|\bnet\s*banking\b|\bifsc\b|\bneft\b|\bimps\b|\brtgs\b|\bgpay\b|\bphonepe\b|\bpaytm\b|ओटीपी|पिन|पासवर्ड|सीवीवी|यूपीआई|बैंक|खाता|खाते|पैसे|रुपये|रुपए|डेबिट|क्रेडिट|ट्रांज़ैक्शन|भुगतान|बैलेंस)/i;

const STANDALONE_OTP_DIGIT_REGEX =
  /(?:code|verification|login|secret|सत्यापन|कोड).{0,20}\b\d{4,8}\b/i;

export function isSensitiveNotification(text: string, title: string = ""): boolean {
  const combined = `${title || ""} ${text || ""}`.trim();
  if (!combined) return false;
  return (
    SENSITIVE_NOTIFICATION_REGEX.test(combined) ||
    STANDALONE_OTP_DIGIT_REGEX.test(combined)
  );
}

export function shouldReadNotification(
  item: Pick<IncomingNotificationItem, "packageName">,
  config: NotificationReaderConfig
): boolean {
  if (!config?.enabled) return false;
  if (!item?.packageName) return false;
  return (config.allowedPackages || []).includes(item.packageName);
}

export function getAppOptionForPackage(pkg: string): NotificationAppOption | undefined {
  return NOTIFICATION_APP_OPTIONS.find((opt) => opt.packageName === pkg);
}

/**
 * Formats the exact Hindi prompt Suhani speaks aloud.
 * Sensitive messages (OTP/PIN/bank/UPI/money) are strictly masked and never read aloud.
 */
export function formatNotificationSpokenPrompt(
  item: Pick<IncomingNotificationItem, "title" | "text" | "packageName">
): {
  sensitive: boolean;
  spokenText: string;
  sender: string;
  canReply: boolean;
  sendApp: "whatsapp" | "sms";
} {
  const sender = (item.title || "").trim() || "किसी संपर्क";
  const body = (item.text || "").trim();
  const appMeta = getAppOptionForPackage(item.packageName);
  const sendApp: "whatsapp" | "sms" = appMeta?.sendApp === "sms" ? "sms" : "whatsapp";

  if (isSensitiveNotification(body, sender)) {
    return {
      sensitive: true,
      spokenText: SENSITIVE_NOTIFICATION_SPOKEN_TEXT,
      sender: "",
      canReply: false,
      sendApp,
    };
  }

  const trimmedBody = body.length > 140 ? `${body.slice(0, 140)}...` : body;
  const spokenText = trimmedBody
    ? `${sender} का मैसेज आया है: ${trimmedBody}। जवाब देना है?`
    : `${sender} का नया मैसेज आया है। जवाब देना है?`;

  return {
    sensitive: false,
    spokenText,
    sender,
    canReply: true,
    sendApp,
  };
}
