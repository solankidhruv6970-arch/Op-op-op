import { VOICE_ACTION_DECLARATIONS } from "./voiceActions";
import ContactCall from "../plugins/contactCall";

export const PHONE_CALL_TOOL_NAME = "phone_call_contact";

// Register the voice tool so Gemini can call people by name or number
if (!(VOICE_ACTION_DECLARATIONS as any[]).some((d) => d?.name === PHONE_CALL_TOOL_NAME)) {
  (VOICE_ACTION_DECLARATIONS as any[]).push({
    name: PHONE_CALL_TOOL_NAME,
    description:
      "Place a normal phone call to a contact by name (looked up in the phone's contacts) or to a phone number. Use whenever the user says things like 'Rahul ko call karo'. Say the contact name exactly as the user said it.",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING", description: "Contact name as spoken by the user." },
        number: { type: "STRING", description: "Phone number, only if the user dictated digits." },
      },
    },
  });
}

export async function runCallContact(args: Record<string, any>): Promise<Record<string, any>> {
  const name = args.name ? String(args.name).trim() : "";
  const number = args.number ? String(args.number).trim() : "";
  if (!name && !number) {
    throw new Error("Kisko call karna hai? Naam ya number batayein.");
  }
  return await ContactCall.callContact({ name, number });
}

// Turns a spoken contact name into a number; falls back to the original text when not found
export async function resolveRecipientNumber(recipient: string, app: string): Promise<string> {
  const raw = (recipient || "").trim();
  if (!raw) return "";
  let target = raw;
  if (raw.replace(/\D/g, "").length < 7) {
    try {
      const found = await ContactCall.lookupContact({ name: raw });
      if (found?.found && found.number) target = found.number;
    } catch {
      return raw;
    }
  }
  if (target.replace(/\D/g, "").length < 7) return raw;
  if (/^(sms|messages)$/i.test(app)) return target;
  // WhatsApp needs digits with country code (India default)
  let digits = target.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}
