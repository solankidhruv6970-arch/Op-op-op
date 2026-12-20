import { registerPlugin } from "@capacitor/core";

export interface ContactCallPlugin {
  callContact(options: {
    name?: string;
    number?: string;
  }): Promise<{ success: boolean; name?: string; number?: string }>;
  lookupContact(options: { name: string }): Promise<{ found: boolean; number?: string }>;
}

const ContactCall = registerPlugin<ContactCallPlugin>("ContactCall", {
  web: (): ContactCallPlugin => ({
    async callContact({ name, number }) {
      if (typeof window !== "undefined" && number) {
        window.location.href = `tel:${number}`;
      }
      return { success: Boolean(number), name, number };
    },
    async lookupContact() {
      return { found: false };
    },
  }),
});

export default ContactCall;
