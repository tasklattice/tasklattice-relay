import { describe, expect, it, vi } from "vitest";
import {
  buildDifyAgentCard,
  handleDifyA2aJsonRpc,
  invokeDifyWorkflow,
  normalizeDifyApiBase,
  probeDifyApp,
} from "./dify-bridge";

describe("Dify-to-A2A bridge", () => {
  it("normalizes base URLs with or without /v1", () => {
    expect(normalizeDifyApiBase("https://api.dify.ai")).toBe("https://api.dify.ai/v1");
    expect(normalizeDifyApiBase("https://dify.corp.internal/v1/")).toBe("https://dify.corp.internal/v1");
  });

  it("probes Dify app info and extracts workflow input keys", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.endsWith("/v1/info")) {
        return new Response(JSON.stringify({ name: "Contract Reviewer", description: "Checks clauses" }), { status: 200 });
      }
      return new Response(JSON.stringify({
        user_input_form: [{ paragraph: { variable: "document_text" } }],
      }), { status: 200 });
    });

    const probe = await probeDifyApp({ baseUrl: "https://api.dify.ai", apiKey: "app-secret" }, fetchMock);
    expect(probe).toEqual({
      ok: true,
      appName: "Contract Reviewer",
      description: "Checks clauses",
      inputKeys: ["document_text"],
    });
  });

  it("invokes Dify workflows and translates A2A JSON-RPC message/send", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.dify.ai/v1/workflows/run");
      const body = JSON.parse(String(init?.body));
      expect(body.inputs).toEqual({ query: "Summarize Q4 risks" });
      return new Response(JSON.stringify({
        workflow_run_id: "wfr-123",
        data: { status: "succeeded", outputs: { summary: "3 key risks identified." } },
      }), { status: 200 });
    });

    const direct = await invokeDifyWorkflow({
      baseUrl: "https://api.dify.ai",
      apiKey: "app-secret",
      appMode: "workflow",
      inputKey: "query",
      outputKey: "summary",
      message: "Summarize Q4 risks",
      userId: "user-1",
    }, fetchMock);
    expect(direct.text).toBe("3 key risks identified.");
    expect(direct.workflowRunId).toBe("wfr-123");

    const rpc = await handleDifyA2aJsonRpc({
      rpcBody: {
        jsonrpc: "2.0",
        id: "req-1",
        method: "message/send",
        params: { message: { parts: [{ kind: "text", text: "Summarize Q4 risks" }] } },
      },
      difyBaseUrl: "https://api.dify.ai",
      apiKey: "app-secret",
      appMode: "workflow",
      inputKey: "query",
      outputKey: "summary",
      userId: "user-1",
    }, fetchMock);

    expect(rpc.result?.id).toBe("wfr-123");
    expect(rpc.result?.status.state).toBe("completed");
    expect(rpc.result?.status.message.parts[0]?.text).toBe("3 key risks identified.");
  });

  it("synthesizes a standard A2A Agent Card for a registered Dify workflow", () => {
    const card = buildDifyAgentCard({
      agent: {
        id: "agent-dify-1",
        name: "Incident Triage Workflow",
        description: "Runs Dify incident triage workflow.",
        skills: [],
        configuration: { difyAppMode: "workflow" },
      },
      a2aEndpointUrl: "http://localhost:38080/api/v1/projects/p1/agent-garden/dify/agent-dify-1/a2a",
    });
    expect(card.supportedInterfaces[0]).toEqual({
      url: "http://localhost:38080/api/v1/projects/p1/agent-garden/dify/agent-dify-1/a2a",
      protocolBinding: "JSONRPC",
      protocolVersion: "1.0",
    });
    expect(card.skills[0]?.tags).toEqual(["dify", "workflow"]);
  });
});
