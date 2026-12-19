import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_NOTIFICATION_READER_CONFIG,
  formatNotificationSpokenPrompt,
  isSensitiveNotification,
  SENSITIVE_NOTIFICATION_SPOKEN_TEXT,
  shouldReadNotification,
} from "./notificationReaderService";

describe("notificationReaderService", () => {
  it("defaults to OFF with WhatsApp and SMS pre-selected", () => {
    assert.equal(DEFAULT_NOTIFICATION_READER_CONFIG.enabled, false);
    assert.equal(
      DEFAULT_NOTIFICATION_READER_CONFIG.allowedPackages.includes("com.whatsapp"),
      true
    );
    assert.equal(
      DEFAULT_NOTIFICATION_READER_CONFIG.allowedPackages.includes("com.google.android.apps.messaging"),
      true
    );
  });

  it("filters notifications strictly by enabled state and selected package list", () => {
    assert.equal(
      shouldReadNotification({ packageName: "com.whatsapp" }, { enabled: false, allowedPackages: ["com.whatsapp"] }),
      false
    );
    assert.equal(
      shouldReadNotification({ packageName: "com.whatsapp" }, { enabled: true, allowedPackages: ["com.whatsapp"] }),
      true
    );
    assert.equal(
      shouldReadNotification({ packageName: "com.random.app" }, { enabled: true, allowedPackages: ["com.whatsapp"] }),
      false
    );
  });

  it("never reads OTP, bank, UPI, PIN, password, or money messages aloud", () => {
    const samples = [
      { title: "HDFC Bank", text: "Your OTP is 482910 for transaction." },
      { title: "SBI", text: "A/c debited by Rs. 2500 via UPI." },
      { title: "Alert", text: "आपका बैंक खाता अपडेट हुआ: ₹500 जमा।" },
      { title: "Security", text: "Do not share your PIN or password." },
      { title: "Login", text: "Verification code: 912345" },
      { title: "Paytm", text: "Payment received ₹1200" },
    ];
    for (const s of samples) {
      assert.equal(isSensitiveNotification(s.text, s.title), true, `Failed on: ${s.text}`);
      const formatted = formatNotificationSpokenPrompt({
        packageName: "com.google.android.apps.messaging",
        title: s.title,
        text: s.text,
      });
      assert.equal(formatted.sensitive, true);
      assert.equal(formatted.canReply, false);
      assert.equal(formatted.spokenText, SENSITIVE_NOTIFICATION_SPOKEN_TEXT);
      // Ensure original secret text is NEVER leaked
      assert.equal(formatted.spokenText.includes("482910"), false);
      assert.equal(formatted.spokenText.includes("2500"), false);
    }
  });

  it("formats normal messages in Hindi and asks 'जवाब देना है?'", () => {
    const formatted = formatNotificationSpokenPrompt({
      packageName: "com.whatsapp",
      title: "रोहन",
      text: "शाम को चाय पीने चलें?",
    });
    assert.equal(formatted.sensitive, false);
    assert.equal(formatted.canReply, true);
    assert.equal(formatted.sendApp, "whatsapp");
    assert.equal(formatted.spokenText, "रोहन का मैसेज आया है: शाम को चाय पीने चलें?। जवाब देना है?");
  });
});
