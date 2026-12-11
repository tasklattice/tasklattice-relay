import { describe, expect, it } from "vitest";
import {
  redactTrajectoryText,
  serializeAtifRecord,
  serializeDpoPair,
  type TrajectoryRecordView,
} from "./trajectory-service";

const sampleView: TrajectoryRecordView = {
  id: "trj_001",
  projectId: "tp-v3i65n4c7jslo",
  memoryId: "mem-001",
  instanceId: "ti-k4qnih4epxnq3",
  userId: "user-1",
  sessionId: "relay-works-11111111-2222-3333-4444-555555555555",
  messageKey: "msg-42",
  modelRoutingId: "routing-1",
  modelAlias: "tali-routing-routing-1",
  userPrompt: "Check token Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456 for alice@example.com",
  assistantReply: "I called the wrong tool with sk-secretkey1234567890abcdef.",
  recalledMemories: [{ id: "m1", type: "experience", text: "Contact bob@corp.io for escalations." }],
  steps: [
    { step_id: 1, source: "user", message: "Check token Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456 for alice@example.com" },
    {
      step_id: 2,
      source: "agent",
      reasoning_content: "Using sk-secretkey1234567890abcdef",
      tool_calls: [{ tool_call_id: "tc_1", function_name: "terminal", status: "completed" }],
      message: "I called the wrong tool with sk-secretkey1234567890abcdef.",
    },
  ],
  feedbackRating: "down",
  feedbackTags: ["wrong_tool"],
  feedbackNote: "Use read_file instead of terminal and never print secrets.",
  feedbackByUserId: "user-1",
  feedbackAt: "2026-12-09T02:00:00.000Z",
  syncedToMemory: true,
  memoryDocumentId: "feedback:trj_001",
  curationStatus: "approved",
  curatedBy: "admin-1",
  curatedAt: "2026-12-09T02:05:00.000Z",
  curatedNote: "Verified for eval set",
  redacted: false,
  createdAt: "2026-12-09T02:00:00.000Z",
  updatedAt: "2026-12-09T02:05:00.000Z",
};

describe("trajectory-service ATIF v1.2 & compliance redaction", () => {
  it("redacts bearer tokens, API keys, private keys, and emails", () => {
    const out = redactTrajectoryText(
      "Authorization: Bearer abcdefghijklmnop12345 sk-1234567890abcdefghij alice@example.com",
    );
    expect(out).not.toContain("abcdefghijklmnop12345");
    expect(out).not.toContain("sk-1234567890abcdefghij");
    expect(out).not.toContain("alice@example.com");
    expect(out).toContain("[REDACTED_TOKEN]");
    expect(out).toContain("[REDACTED_KEY]");
    expect(out).toContain("[REDACTED_EMAIL]");
  });

  it("serializes ATIF v1.2 records with recalled_memories and redacted steps", () => {
    const atif = serializeAtifRecord(sampleView);
    expect(atif.schema_version).toBe("ATIF-v1.2");
    expect(atif.reward).toBe(0);
    const json = JSON.stringify(atif);
    expect(json).not.toContain("sk-secretkey1234567890abcdef");
    expect(json).not.toContain("alice@example.com");
    expect(json).not.toContain("bob@corp.io");
    expect((atif.context as { recalled_memories: unknown[] }).recalled_memories).toHaveLength(1);
  });

  it("serializes DPO preference pairs only for down-rated turns with human corrections", () => {
    const pair = serializeDpoPair(sampleView);
    expect(pair).not.toBeNull();
    expect(pair?.chosen).toBe("Use read_file instead of terminal and never print secrets.");
    expect(String(pair?.rejected)).toContain("[REDACTED_KEY]");

    expect(serializeDpoPair({ ...sampleView, feedbackRating: "up" })).toBeNull();
    expect(serializeDpoPair({ ...sampleView, feedbackNote: null })).toBeNull();
  });
});
