import { describe, expect, it, vi } from "vitest";
import type {
  AccessPolicy,
  Instance as Agent,
  McpServerDefinition,
} from "@tali/contracts";
import {
  allowedToolNamesForServer,
  ProjectMcpGatewayService,
} from "./project-mcp-gateway-service";

const now = "2026-12-02T00:00:00.000Z";

const sampleServer: McpServerDefinition = {
  id: "srv-docs",
  litellmServerId: "tali-p1-srv-docs",
  name: "cloudflare-documentation",
  alias: "docs_mcp",
  description: "Docs search MCP",
  category: "Docs",
  transport: "http",
  endpoint: "https://mcp.example.test/mcp",
  args: [],
  environment: [],
  authType: "bearer_token",
  authReference: "memory://secret-docs",
  accessGroups: [],
  allowedTools: ["search_docs", "read_page"],
  extraHeaders: [],
  staticHeaders: [],
  internalNetworkOnly: false,
  status: "HEALTHY",
  tools: [
    { name: "search_docs", inputSchema: { type: "object" }, discoveredAt: now },
    { name: "read_page", inputSchema: { type: "object" }, discoveredAt: now },
    { name: "delete_all", inputSchema: { type: "object" }, discoveredAt: now },
  ],
  lastDiscoveryAttemptAt: now,
  lastDiscoveredAt: now,
  lastDiscoveryError: null,
};

const samplePolicy: AccessPolicy = {
  id: "pol-1",
  name: "docs-read",
  status: "ACTIVE",
  revision: 1,
  serverRules: [
    {
      mcpServerId: "srv-docs",
      defaultDecision: "DENY",
      tools: [
        { toolName: "search_docs", decision: "ALLOW" },
        { toolName: "read_page", decision: "DENY" },
      ],
    },
  ],
  createdBy: "admin",
  createdAt: now,
  updatedAt: now,
};

const sampleAgent = {
  id: "ti-agent-1",
  mcpServerIds: ["srv-docs"],
  accessPolicyIds: ["pol-1"],
} as unknown as Agent;

describe("ProjectMcpGatewayService", () => {
  it("computes allowed tools enforcing both server ceiling and active policies", () => {
    const allowed = allowedToolNamesForServer(sampleAgent, sampleServer, [samplePolicy]);
    expect([...allowed]).toEqual(["search_docs"]);
  });

  it("lists bound MCP servers with clean keys and allowed tool counts", async () => {
    const gateway = new ProjectMcpGatewayService("proj-1", {
      store: {
        get: vi.fn().mockResolvedValue(sampleAgent),
        listMcpServerDefinitions: vi.fn().mockResolvedValue([sampleServer]),
      } as never,
      policies: { list: vi.fn().mockResolvedValue([samplePolicy]) } as never,
      secrets: { get: vi.fn().mockResolvedValue("top-secret") } as never,
    });

    const listed = await gateway.listBoundServers("ti-agent-1");
    expect(listed).toEqual([
      {
        id: "srv-docs",
        key: "docs_mcp",
        name: "cloudflare-documentation",
        alias: "docs_mcp",
        description: "Docs search MCP",
        transport: "http",
        allowedToolCount: 1,
      },
    ]);
  });

  it("filters tools/list responses and denies disallowed tools/call before hitting upstream", async () => {
    const upstreamFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 7,
          result: {
            tools: [
              { name: "search_docs", description: "Search" },
              { name: "read_page", description: "Read" },
              { name: "delete_all", description: "Danger" },
            ],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const gateway = new ProjectMcpGatewayService("proj-1", {
      store: {
        get: vi.fn().mockResolvedValue(sampleAgent),
        getMcpServerDefinition: vi.fn().mockResolvedValue(sampleServer),
      } as never,
      policies: { list: vi.fn().mockResolvedValue([samplePolicy]) } as never,
      secrets: { get: vi.fn().mockResolvedValue("upstream-token") } as never,
      fetchImpl: upstreamFetch as unknown as typeof fetch,
    });

    // 1. tools/list returns only policy-allowed tool and injects upstream bearer token
    const listResp = await gateway.proxyRequest(
      "ti-agent-1",
      "srv-docs",
      new Request("http://bridge/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list", params: {} }),
      }),
    );
    expect(listResp.status).toBe(200);
    const listJson = (await listResp.json()) as { result: { tools: Array<{ name: string }> } };
    expect(listJson.result.tools.map((t) => t.name)).toEqual(["search_docs"]);
    const sentHeaders = new Headers(upstreamFetch.mock.calls[0]?.[1]?.headers);
    expect(sentHeaders.get("authorization")).toBe("Bearer upstream-token");

    // 2. tools/call on denied tool returns JSON-RPC -32003 without calling upstream
    upstreamFetch.mockClear();
    const deniedResp = await gateway.proxyRequest(
      "ti-agent-1",
      "srv-docs",
      new Request("http://bridge/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 8,
          method: "tools/call",
          params: { name: "read_page", arguments: {} },
        }),
      }),
    );
    expect(deniedResp.status).toBe(200);
    const deniedJson = (await deniedResp.json()) as { error?: { code: number; message: string } };
    expect(deniedJson.error?.code).toBe(-32003);
    expect(upstreamFetch).not.toHaveBeenCalled();

    // 3. Unbound server returns 403 immediately
    const unboundResp = await gateway.proxyRequest(
      "ti-agent-1",
      "srv-other",
      new Request("http://bridge/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/list" }),
      }),
    );
    expect(unboundResp.status).toBe(403);
  });
});
