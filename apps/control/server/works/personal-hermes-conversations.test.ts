import { describe, expect, it } from "vitest";
import { hermesTurnStream } from "./personal-hermes-conversations";

describe("personal Hermes turn stream", () => {
  it("preserves split UTF-8 replies and only exposes the events Works renders", async () => {
    const lines = [
      ": keepalive",
      'event: run.started\r\ndata: {"session_id":"native-id"}',
      'event: tool.started\r\ndata: {"args":{"value":"private tool input"}}',
      'event: assistant.delta\r\ndata: {"delta":"你好"}',
      'event: assistant.completed\r\ndata: {"content":"你好"}',
      'event: run.completed\r\ndata: {"messages":[{"content":"private tool result"}]}',
    ];
    const bytes = new TextEncoder().encode(lines.join("\r\n\r\n") + "\r\n\r\n");
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
        controller.close();
      },
    });

    const output = await new Response(hermesTurnStream(source)).text();
    expect(output.trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      { type: "started" },
      { type: "working" },
      { type: "delta", text: "你好" },
      { type: "final", text: "你好" },
      { type: "complete" },
    ]);
  });

  it("keeps native approval and failure states distinct", async () => {
    const source = new Response([
      "event: approval.request\ndata: {}\n\n",
      'event: error\ndata: {"message":"private native diagnostic"}\n\n',
    ].join("")).body!;

    expect(await new Response(hermesTurnStream(source)).text())
      .toBe('{"type":"approval_required"}\n{"type":"error"}\n');
  });

  it("streams structured tool lifecycle and thinking events without leaking raw tool args", async () => {
    const source = new Response([
      'event: tool.progress\ndata: {"tool_name":"_thinking","delta":"Analyzing query..."}\n\n',
      'event: tool.started\ndata: {"tool_name":"memory_recall","preview":"Searching memory","args":{"secret":"do-not-leak"}}\n\n',
      'event: tool.completed\ndata: {"tool_name":"memory_recall","preview":"Found 3 items","args":{"secret":"do-not-leak"}}\n\n',
      'event: tool.failed\ndata: {"tool_name":"terminal","preview":"Exit code 1"}\n\n',
    ].join("")).body!;

    const output = await new Response(hermesTurnStream(source)).text();
    expect(output).not.toContain("do-not-leak");
    expect(output.trim().split("\n").map((line) => JSON.parse(line))).toEqual([
      { type: "thinking", text: "Analyzing query..." },
      { type: "tool_start", tool: "memory_recall", preview: "Searching memory" },
      { type: "tool_end", tool: "memory_recall", status: "completed", preview: "Found 3 items" },
      { type: "tool_end", tool: "terminal", status: "failed", preview: "Exit code 1" },
    ]);
  });
});
