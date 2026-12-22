import { describe, expect, it } from "vitest";
import { createBuiltinA2aCard, runBuiltinA2aMessage } from "./a2a.js";

describe("built-in A2A transport endpoint", () => {
  it("renders a valid A2A 1.0 Agent Card", () => {
    const card = createBuiltinA2aCard("echo-agent", "http://127.0.0.1:3000/");
    expect(card.supportedInterfaces).toEqual([
      {
        url: "http://127.0.0.1:3000",
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      },
    ]);
    expect(card.skills[0]?.id).toBe("echo");
  });

  it("handles JSON-RPC SendMessage deterministically", async () => {
    const response = await runBuiltinA2aMessage("echo-agent", {
      jsonrpc: "2.0",
      id: "req-1",
      method: "SendMessage",
      params: {
        message: {
          messageId: "msg-1",
          role: "ROLE_USER",
          parts: [{ text: "hello a2a" }],
        },
      },
    });
    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: "req-1",
      result: {
        message: {
          role: "ROLE_AGENT",
          parts: [{ text: "A2A echo (echo-agent): hello a2a" }],
        },
      },
    });
  });
});
