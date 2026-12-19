import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  parseAutomationVoiceCommand,
  parseMemoryVoiceCommand,
  processCommand,
} from "./commandService.ts";
import {
  AUTOMATION_DANGEROUS_BLOCK_MESSAGE,
  DEFAULT_DEVICE_PERMISSIONS,
  detectDangerousPhoneAction,
  getRequiredPermissionForTool,
  runPermittedPhoneTool,
} from "./phoneControlService.ts";

describe("parseMemoryVoiceCommand", () => {
  it("parses Hindi & Hinglish memory voice commands accurately", () => {
    assert.deepEqual(parseMemoryVoiceCommand("ये याद रखो मुझे काली कॉफ़ी पसंद है"), {
      type: "save_personal_memory",
      text: "मुझे काली कॉफ़ी पसंद है",
    });

    assert.deepEqual(parseMemoryVoiceCommand("ye yaad rakho mera birthday 12 May ko hai"), {
      type: "save_personal_memory",
      text: "mera birthday 12 May ko hai",
    });

    assert.deepEqual(parseMemoryVoiceCommand("मुझे बॉस बोलो"), {
      type: "add_standing_rule",
      rule: "मुझे बॉस बोलो",
    });

    assert.deepEqual(parseMemoryVoiceCommand("वो नियम बंद करो"), {
      type: "remove_standing_rule",
      query: "",
    });

    assert.deepEqual(parseMemoryVoiceCommand("बॉस बोलना बंद करो"), {
      type: "remove_standing_rule",
      query: "बॉस",
    });

    assert.deepEqual(parseMemoryVoiceCommand("चैट हिस्ट्री डिलीट करो"), {
      type: "clear_chat_history",
    });

    assert.deepEqual(parseMemoryVoiceCommand("याद दिलाना कल डॉक्टर के पास जाना है"), {
      type: "add_task_memory",
      text: "कल डॉक्टर के पास जाना है",
    });

    assert.deepEqual(parseMemoryVoiceCommand("सुहानी, ब्रेन दिखाओ"), {
      type: "open_brain",
      tab: "personal",
    });

    assert.deepEqual(parseMemoryVoiceCommand("ज़ोया, ब्रेन दिखाओ"), {
      type: "open_brain",
      tab: "personal",
    });

    assert.deepEqual(parseMemoryVoiceCommand("सुहानी, ये याद रखो मुझे अदरक वाली चाय पसंद है"), {
      type: "save_personal_memory",
      text: "मुझे अदरक वाली चाय पसंद है",
    });

    assert.deepEqual(parseMemoryVoiceCommand("ज़ोया, ये याद रखो कल मीटिंग है"), {
      type: "save_personal_memory",
      text: "कल मीटिंग है",
    });
  });

  it("parses scheduled action voice commands into staged automations and routes phone commands", () => {
    const auto = parseAutomationVoiceCommand(
      "सुहानी, रोज़ सुबह 8 बजे रोहन को WhatsApp पर सुप्रभात लिखो"
    );
    assert.ok(auto);
    assert.equal(auto?.type, "action");
    assert.equal(auto?.time, "08:00");
    assert.equal(auto?.schedule, "daily");
    assert.equal(auto?.actionText, "रोहन को WhatsApp पर सुप्रभात लिखो");

    const routed = processCommand("रोहन को WhatsApp पर सुप्रभात लिखो");
    assert.equal(routed.matched, true);
    assert.equal(routed.phoneAction?.toolName, "phone_send_message");
    assert.deepEqual(routed.phoneAction?.args, {
      app: "whatsapp",
      recipient: "रोहन",
      message: "सुप्रभात",
    });
  });
});

describe("phoneControlService permissions and safety gates", () => {
  it("maps tools to the exact Settings > Permissions toggle", () => {
    assert.equal(getRequiredPermissionForTool("phone_capture_screen"), "screen");
    assert.equal(getRequiredPermissionForTool("phone_tap"), "touch");
    assert.equal(getRequiredPermissionForTool("phone_send_message"), "touch");
    assert.equal(getRequiredPermissionForTool("phone_camera_action", { camera: "front" }), "frontCamera");
    assert.equal(getRequiredPermissionForTool("phone_camera_action", { camera: "back" }), "backCamera");
  });

  it("strictly blocks actions when the required permission toggle is OFF", async () => {
    const res = await runPermittedPhoneTool(
      "phone_tap",
      { x: 100, y: 200, targetLabel: "Play" },
      { ...DEFAULT_DEVICE_PERMISSIONS, touch: false }
    );
    assert.equal(res.status, "blocked_by_permission");
    assert.equal(res.toolResponse.requiredPermission, "touch");

    const screenRes = await runPermittedPhoneTool(
      "phone_capture_screen",
      { reason: "read game board" },
      { ...DEFAULT_DEVICE_PERMISSIONS, screen: false }
    );
    assert.equal(screenRes.status, "blocked_by_permission");
    assert.equal(screenRes.toolResponse.requiredPermission, "screen");
  });

  it("requires voice confirmation for dangerous actions (payments, deletes, sending messages)", async () => {
    assert.equal(
      detectDangerousPhoneAction("phone_tap", { targetLabel: "Pay ₹500 via UPI" }).dangerous,
      true
    );
    assert.equal(
      detectDangerousPhoneAction("phone_send_message", { recipient: "Rahul", message: "Hi" }).dangerous,
      true
    );
    assert.equal(
      detectDangerousPhoneAction("phone_tap", { targetLabel: "Open Spotify" }).dangerous,
      false
    );

    const staged = await runPermittedPhoneTool(
      "phone_send_message",
      { app: "whatsapp", recipient: "Rahul", message: "Hello" },
      { ...DEFAULT_DEVICE_PERMISSIONS, touch: true },
      false
    );
    assert.equal(staged.status, "awaiting_voice_confirmation");
    assert.ok(staged.pendingDangerous);
    assert.match(staged.pendingDangerous.spokenEcho || "", /मैंने यह सुना है/);
    assert.match(staged.toolResponse.spokenConfirmation || "", /मैंने यह सुना है/);

    const stagedMoney = await runPermittedPhoneTool(
      "phone_tap",
      { targetLabel: "रुपये 500 ट्रांसफर करें" },
      { ...DEFAULT_DEVICE_PERMISSIONS, touch: true },
      false
    );
    assert.equal(stagedMoney.status, "awaiting_voice_confirmation");
    assert.match(stagedMoney.pendingDangerous?.spokenEcho || "", /मैंने यह सुना है/);

    const stagedDelete = await runPermittedPhoneTool(
      "phone_tap",
      { targetLabel: "चैट डिलीट करें" },
      { ...DEFAULT_DEVICE_PERMISSIONS, touch: true },
      false
    );
    assert.equal(stagedDelete.status, "awaiting_voice_confirmation");
    assert.match(stagedDelete.pendingDangerous?.spokenEcho || "", /मैंने यह सुना है/);

    // Dangerous payment via automation must always be strictly blocked
    const autoPayBlocked = await runPermittedPhoneTool(
      "phone_tap",
      { targetLabel: "Pay via UPI" },
      { ...DEFAULT_DEVICE_PERMISSIONS, touch: true },
      false,
      { fromAutomation: true }
    );
    assert.equal(autoPayBlocked.status, "blocked_by_permission");
    assert.equal(autoPayBlocked.toolResponse.message, AUTOMATION_DANGEROUS_BLOCK_MESSAGE);
  });
});
