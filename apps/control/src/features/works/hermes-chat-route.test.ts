import { describe, expect, it } from "vitest";
import { hermesChatReturnPath, hermesConversationId, hermesConversationSlug } from "./hermes-chat-route";

describe("personal chat links", () => {
  const slug = "9010162b-4ddf-43fe-a069-b82eb3e8f563";

  it("round-trips existing Hermes session IDs without exposing the storage prefix", () => {
    const sessionId = `relay-works-${slug}`;
    expect(hermesConversationSlug(sessionId)).toBe(slug);
    expect(hermesConversationId(slug)).toBe(sessionId);
  });

  it("accepts only local personal chat paths as login return destinations", () => {
    expect(hermesChatReturnPath("/proj1/chat")).toBe("/proj1/chat");
    expect(hermesChatReturnPath(`/proj1/chat/${slug}/`)).toBe(`/proj1/chat/${slug}`);
    for (const path of ["//example.test/chat", "/../chat", "/proj1/chat/../../login", "/proj1/works", "/proj1/chat?redirect=other"]) {
      expect(hermesChatReturnPath(path)).toBeUndefined();
    }
  });
});
