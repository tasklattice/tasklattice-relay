import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createControlPlaneMcpApp,
  createControlPlaneRestClient,
} from "./control-plane-mcp.js";

const servers: Array<{ close: (cb: () => void) => void }> = [];

afterEach(async () => {
  while (servers.length) {
    const s = servers.pop()!;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
});

describe("standalone tali-control-plane-mcp", () => {
  it("lists all 17 project-scoped tools and forwards calls to Control Plane REST API", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const target = String(url);
      if (target.endsWith("/api/v1/projects/tp-demo/instances") && init?.method === "GET") {
        expect((init.headers as Record<string, string>).authorization).toBe("Bearer upstream-secret");
        return new Response(JSON.stringify([{ id: "ti-1", name: "ops-agent" }]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (target.endsWith("/api/v1/projects/tp-demo/overview?range=7d") && init?.method === "GET") {
        return new Response(JSON.stringify({ range: "7d", activeInstances: 1 }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ detail: "Not found" }), { status: 404 });
    });

    const restClient = createControlPlaneRestClient({
      baseUrl: "http://control.internal:8080",
      token: "upstream-secret",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const app = createControlPlaneMcpApp({
      mcpToken: "inbound-mcp-token",
      client: restClient,
    });
    const httpServer = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    servers.push(httpServer);
    const { port } = httpServer.address() as AddressInfo;

    // Health endpoint is unauthenticated
    const health = await fetch(`http://127.0.0.1:${port}/healthz`);
    expect(health.status).toBe(200);

    // Rejects unauthorized MCP requests
    const unauthorized = await fetch(`http://127.0.0.1:${port}/mcp/tp-demo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(unauthorized.status).toBe(401);

    // Works via Streamable HTTP with multi-project /mcp/:projectId endpoint
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${port}/mcp/tp-demo`),
      { requestInit: { headers: { authorization: "Bearer inbound-mcp-token" } } },
    );
    const client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(transport);
    try {
      const listed = await client.listTools();
      expect(listed.tools).toHaveLength(17);
      expect(listed.tools.map((t) => t.name)).toContain("agent_list");
      expect(listed.tools.map((t) => t.name)).toContain("memory_create");

      const agentsResult = await client.callTool({ name: "agent_list", arguments: {} });
      const text = (agentsResult.content as Array<{ text: string }>)[0]!.text;
      expect(JSON.parse(text)).toEqual([{ id: "ti-1", name: "ops-agent" }]);

      const overviewResult = await client.callTool({
        name: "project_get_overview",
        arguments: { range: "7d" },
      });
      const overviewText = (overviewResult.content as Array<{ text: string }>)[0]!.text;
      expect(JSON.parse(overviewText)).toEqual({ range: "7d", activeInstances: 1 });
    } finally {
      await client.close();
    }
  });

  it("supports standalone single-project deployment via CONTROL_PLANE_PROJECT_ID on /mcp", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      expect(String(url)).toBe("http://remote-relay.example/api/v1/projects/tp-standalone/catalog");
      return new Response(JSON.stringify({ skills: [], mcpServers: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const app = createControlPlaneMcpApp({
      mcpToken: "standalone-token",
      defaultProjectId: "tp-standalone",
      client: createControlPlaneRestClient({
        baseUrl: "http://remote-relay.example",
        token: "remote-api-token",
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    });
    const httpServer = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    servers.push(httpServer);
    const { port } = httpServer.address() as AddressInfo;

    const transport = new StreamableHTTPClientTransport(
      new URL(`http://127.0.0.1:${port}/mcp`),
      { requestInit: { headers: { authorization: "Bearer standalone-token" } } },
    );
    const client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(transport);
    try {
      const result = await client.callTool({ name: "catalog_list_resources", arguments: {} });
      const text = (result.content as Array<{ text: string }>)[0]!.text;
      expect(JSON.parse(text)).toEqual({ skills: [], mcpServers: [] });
    } finally {
      await client.close();
    }
  });
});
