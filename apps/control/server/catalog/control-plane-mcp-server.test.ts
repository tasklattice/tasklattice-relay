import { describe, expect, it, vi } from "vitest";
import {
  BUILT_IN_CONTROL_PLANE_MCP_ALIAS,
  BUILT_IN_CONTROL_PLANE_MCP_ID,
  BUILT_IN_CONTROL_PLANE_MCP_NAME,
  controlPlaneMcpAuthReference,
  controlPlaneMcpBearerToken,
  isControlPlaneMcpAuthorized,
} from "./control-plane-mcp-auth";
import {
  CONTROL_PLANE_MCP_READ_ONLY_TOOLS,
  CONTROL_PLANE_MCP_TOOL_NAMES,
  handleControlPlaneMcpRequest,
  type ControlPlaneMcpDependencies,
} from "./control-plane-mcp-server";
import { ResourceCatalogService } from "./resource-catalog-service";
import { ProjectQuotaService } from "../quotas/project-quota-service";
import { createTestStore } from "../test/store";
import { getControlConfig } from "../config/control-config";
import type { LiteLLMAdminClient } from "../providers/litellm-client";

function rpcRequest(body: unknown, method = "POST"): Request {
  return new Request("http://control.internal/api/internal/mcp/proj-1", {
    method,
    headers: { "Content-Type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
  });
}

function makeDeps(): ControlPlaneMcpDependencies {
  const sampleAgent = {
    schemaVersion: 2 as const,
    id: "ti-agent-1",
    name: "Ops Assistant",
    description: "Helps with ops",
    runtime: "openshell" as const,
    agentPlatform: "hermes" as const,
    servingMode: "interactive" as const,
    sandboxName: "ti-agent-1",
    modelRoutingId: "routing-1",
    model: "deepseek-chat",
    modelDeploymentId: "dep-1",
    providerAccountId: "prov-1",
    providerName: "DeepSeek",
    policyId: "default",
    accessPolicyIds: ["policy-default"],
    systemPrompt: "You are a helpful operations assistant.",
    skillIds: ["k8s-helper"],
    mcpServerIds: [BUILT_IN_CONTROL_PLANE_MCP_ID],
    knowledgeSourceIds: [],
    status: "READY" as const,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    logs: ["Instance ready."],
  } as unknown as Awaited<ReturnType<ControlPlaneMcpDependencies["instances"]["list"]>>[number];

  return {
    store: {} as ControlPlaneMcpDependencies["store"],
    instances: {
      list: vi.fn(async () => [sampleAgent]),
      get: vi.fn(async (id: string) => (id === sampleAgent.id ? sampleAgent : undefined)),
      create: vi.fn(async (input) => ({
        ...sampleAgent,
        id: "ti-agent-new",
        name: input.name,
        agentPlatform: input.agentPlatform,
        modelRoutingId: input.modelRoutingId,
        accessPolicyIds: input.accessPolicyIds,
      })),
      destroy: vi.fn(async (id: string) => id === sampleAgent.id),
      updateAccessPolicies: vi.fn(async (id: string, accessPolicyIds: string[]) =>
        id === sampleAgent.id ? { ...sampleAgent, accessPolicyIds } : undefined,
      ) as ControlPlaneMcpDependencies["instances"]["updateAccessPolicies"],
    },
    memories: {
      listResources: vi.fn(async () => ({
        items: [],
        nextCursor: null,
        totalCount: 0,
      })),
      getResource: vi.fn(async (memoryId: string) => ({
        id: memoryId,
        displayName: "Ops Memory",
        provider: "hindsight",
        status: "ready" as const,
        activeBinding: null,
        counts: { facts: 3, experiences: 1, insights: 1, conversations: 2 },
        lastActivityAt: null,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        bindingHistory: [],
        degradedReason: null,
        retentionPolicy: {},
      })),
      provision: vi.fn(async (input) => ({
        id: "11111111-1111-4111-8111-111111111111",
        projectId: "proj-1",
        displayName: input.displayName,
        provider: "hindsight",
        providerRef: "bank-1",
        status: "ready",
        idempotencyKey: input.idempotencyKey,
        retentionPolicy: {},
        lastErrorSummary: null,
        createdAt: new Date("2026-12-01T00:00:00.000Z"),
        updatedAt: new Date("2026-12-01T00:00:00.000Z"),
        deletedAt: null,
      }) as never),
      rename: vi.fn(async (memoryId: string, displayName: string) => ({
        id: memoryId,
        displayName,
        provider: "hindsight",
        status: "ready" as const,
        activeBinding: null,
        counts: null,
        lastActivityAt: null,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        bindingHistory: [],
        degradedReason: null,
        retentionPolicy: {},
      })),
      attachExisting: vi.fn(async (input) => ({
        id: "22222222-2222-4222-8222-222222222222",
        instanceId: input.instanceId,
        runtimeType: input.runtimeType,
        status: "active" as const,
        attachedAt: "2026-12-01T00:00:00.000Z",
        detachedAt: null,
      })),
      detachBinding: vi.fn(async (memoryId: string) => ({
        id: memoryId,
        displayName: "Ops Memory",
        provider: "hindsight",
        status: "unbound" as const,
        activeBinding: null,
        counts: null,
        lastActivityAt: null,
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
        bindingHistory: [],
        degradedReason: null,
        retentionPolicy: {},
      })),
      listFacts: vi.fn(async () => ({ items: [{ id: "f1", kind: "fact" as const, text: "Uses OrbStack", status: "active" as const }], nextCursor: null }) as never),
      listExperiences: vi.fn(async () => ({ items: [], nextCursor: null }) as never),
      listInsights: vi.fn(async () => ({ items: [], nextCursor: null }) as never),
      delete: vi.fn(async (memoryId: string) => ({
        id: memoryId,
        status: "deleted",
      }) as never),
    },
    catalog: {
      catalog: vi.fn(async () => ({
        skills: [],
        mcpServers: [],
        mcpRegistryServers: [],
        vectorDatabases: [],
        specializations: [],
      })),
    },
    overview: {
      overview: vi.fn(async (range) => ({
        range,
        timezone: "UTC",
        generatedAt: "2026-12-01T00:00:00.000Z",
        kpis: { activeAgents: 1, totalAgents: 1, runs: 5, successRate: 1, spendUsd: 0.12, budgetUsd: null },
        usageSeries: [],
        modelAssignment: { totalAgents: 1, segments: [] },
        attention: [],
        agentActivity: [],
      }) as never),
    },
    accessPolicies: {
      list: vi.fn(async () => [
        {
          id: "policy-default",
          name: "Default",
          status: "ACTIVE" as const,
          serverRules: [],
          revision: 1,
          createdBy: "system",
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ] as never),
    },
    modelRoutings: {
      list: vi.fn(async () => [
        {
          id: "routing-1",
          name: "DeepSeek Default",
          description: "Default routing",
          gatewayId: "litellm-default",
          publicModelAlias: "tali-routing-1",
          complianceDomain: "INTERNAL" as const,
          routingPolicy: { mode: "SINGLE" as const, modelDeploymentId: "dep-1", fallbackModelDeploymentIds: [], retries: 0 },
          isDefault: true,
          status: "READY" as const,
          createdAt: "2026-12-01T00:00:00.000Z",
          updatedAt: "2026-12-01T00:00:00.000Z",
        },
      ] as never),
    },
  };
}

describe("Built-in Control Plane MCP Server", () => {
  it("authenticates strictly per-project with HMAC bearer tokens", () => {
    const tokenA = controlPlaneMcpBearerToken("proj-a");
    const tokenB = controlPlaneMcpBearerToken("proj-b");
    expect(tokenA).not.toBe(tokenB);
    expect(isControlPlaneMcpAuthorized("proj-a", `Bearer ${tokenA}`)).toBe(true);
    expect(isControlPlaneMcpAuthorized("proj-b", `Bearer ${tokenA}`)).toBe(false);
    expect(isControlPlaneMcpAuthorized("proj-a", null)).toBe(false);
    expect(isControlPlaneMcpAuthorized("proj-a", "Bearer wrong")).toBe(false);
  });

  it("handles stateless Streamable HTTP MCP lifecycle and exposes all 17 project tools", async () => {
    const deps = makeDeps();

    const initRes = await handleControlPlaneMcpRequest(
      "proj-1",
      rpcRequest({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "1.0" } },
      }),
      deps,
    );
    expect(initRes.status).toBe(200);
    const initBody = await initRes.json() as { result: { serverInfo: { name: string }; protocolVersion: string } };
    expect(initBody.result.serverInfo.name).toBe("tali-control-plane-mcp");

    const notifRes = await handleControlPlaneMcpRequest(
      "proj-1",
      rpcRequest({ jsonrpc: "2.0", method: "notifications/initialized" }),
      deps,
    );
    expect(notifRes.status).toBe(202);

    const listRes = await handleControlPlaneMcpRequest(
      "proj-1",
      rpcRequest({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      deps,
    );
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json() as {
      result: {
        tools: Array<{
          name: string;
          inputSchema: { type: string };
          annotations: { readOnlyHint: boolean };
          _meta: { scope: string; group: string; capability: string; accessLevel: string; restMapping: string };
        }>;
      };
    };
    expect(listBody.result.tools.map((t) => t.name)).toEqual(CONTROL_PLANE_MCP_TOOL_NAMES);
    expect(listBody.result.tools.length).toBe(17);
    expect(
      listBody.result.tools.filter((t) => t.annotations.readOnlyHint).map((t) => t.name),
    ).toEqual(CONTROL_PLANE_MCP_READ_ONLY_TOOLS);
    for (const tool of listBody.result.tools) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool._meta.scope).toBe("project");
      expect(tool._meta.group).toMatch(/^project\.(overview|governance|agents|memories)$/);
      expect(tool._meta.capability).toMatch(/^CAP_/);
      expect(tool._meta.restMapping).toMatch(/^(GET|POST|PUT|PATCH|DELETE) \/api\/v1\/projects\/\{projectId\}\//);
    }

    expect((await handleControlPlaneMcpRequest("proj-1", rpcRequest(null, "DELETE"), deps)).status).toBe(204);
    const getRes = await handleControlPlaneMcpRequest("proj-1", rpcRequest(null, "GET"), deps);
    expect(getRes.status).toBe(405);
    expect(getRes.headers.get("content-type")).toContain("application/problem+json");
    expect(getRes.headers.get("allow")).toBe("POST, DELETE");
  });

  it("executes agent and memory management tools cleanly", async () => {
    const deps = makeDeps();

    // agent_list
    const listAgentsRes = await handleControlPlaneMcpRequest(
      "proj-1",
      rpcRequest({ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "agent_list", arguments: { agentPlatform: "hermes" } } }),
      deps,
    );
    const listAgentsBody = await listAgentsRes.json() as { result: { isError: boolean; content: Array<{ text: string }> } };
    expect(listAgentsBody.result.isError).toBe(false);
    expect(JSON.parse(listAgentsBody.result.content[0]!.text).totalCount).toBe(1);

    // agent_create resolves default READY routing & ACTIVE policy automatically
    const createAgentRes = await handleControlPlaneMcpRequest(
      "proj-1",
      rpcRequest({
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "agent_create",
          arguments: {
            name: "Automation Bot",
            agentPlatform: "openclaw",
            systemPrompt: "You automate project tasks safely.",
          },
        },
      }),
      deps,
    );
    const createAgentBody = await createAgentRes.json() as { result: { isError: boolean; content: Array<{ text: string }> } };
    expect(createAgentBody.result.isError).toBe(false);
    expect(deps.instances.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Automation Bot",
        agentPlatform: "openclaw",
        modelRoutingId: "routing-1",
        accessPolicyIds: ["policy-default"],
      }),
      "control-plane-mcp",
    );

    // memory_create + memory_bind_agent + memory_list_items
    const createMemRes = await handleControlPlaneMcpRequest(
      "proj-1",
      rpcRequest({ jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "memory_create", arguments: { displayName: "Shared Ops Bank" } } }),
      deps,
    );
    const createMemBody = await createMemRes.json() as { result: { isError: boolean; content: Array<{ text: string }> } };
    expect(createMemBody.result.isError).toBe(false);
    const memId = JSON.parse(createMemBody.result.content[0]!.text).id;

    const bindRes = await handleControlPlaneMcpRequest(
      "proj-1",
      rpcRequest({ jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "memory_bind_agent", arguments: { memoryId: memId, instanceId: "ti-agent-1" } } }),
      deps,
    );
    expect((await bindRes.json() as { result: { isError: boolean } }).result.isError).toBe(false);
    expect(deps.memories.attachExisting).toHaveBeenCalledWith(
      expect.objectContaining({ memoryId: memId, instanceId: "ti-agent-1", runtimeType: "hermes" }),
    );

    const factsRes = await handleControlPlaneMcpRequest(
      "proj-1",
      rpcRequest({ jsonrpc: "2.0", id: 14, method: "tools/call", params: { name: "memory_list_items", arguments: { memoryId: memId, kind: "facts" } } }),
      deps,
    );
    const factsBody = await factsRes.json() as { result: { isError: boolean; content: Array<{ text: string }> } };
    expect(factsBody.result.isError).toBe(false);
    expect(JSON.parse(factsBody.result.content[0]!.text).items).toHaveLength(1);

    // Invalid tool arguments return structured MCP tool error
    const badRes = await handleControlPlaneMcpRequest(
      "proj-1",
      rpcRequest({ jsonrpc: "2.0", id: 15, method: "tools/call", params: { name: "memory_get", arguments: { memoryId: "not-a-uuid" } } }),
      deps,
    );
    expect((await badRes.json() as { result: { isError: boolean } }).result.isError).toBe(true);
  });

  it("auto-registers the built-in Control Plane MCP server with LiteLLM and blocks spoofed internal:// references", async () => {
    const store = createTestStore();
    const serverConfig = getControlConfig().server;
    const previousInternalUrl = serverConfig.internal_url;
    serverConfig.internal_url = "http://tali-relay-control.tali.svc.cluster.local:38080";
    try {
      const litellm = {
        baseUrl: "http://litellm:4000",
        ensureProjectTeam: vi.fn(async () => "team-1"),
        updateProjectTeam: vi.fn(async () => undefined),
        createInstanceKey: vi.fn(),
        revokeKey: vi.fn(),
        updateProjectObjectPermissions: vi.fn(async () => undefined),
        updateMcpServer: vi.fn(async () => { throw new Error("LiteLLM request failed (404): not found"); }),
        registerMcpServer: vi.fn(async () => undefined),
        discoverMcpTools: vi.fn(async () => [
          { name: "agent_list", title: "List Agents", description: "List agents", inputSchema: { type: "object" }, discoveredAt: new Date().toISOString() },
        ]),
      } as unknown as LiteLLMAdminClient;
      const service = new ResourceCatalogService(
        store,
        new ProjectQuotaService(store, litellm),
        litellm,
        { get: async () => "", put: async () => "", delete: async () => undefined, referenceFor: (k: string) => `memory://${k}` },
      );

      const registered = await service.ensureBuiltInControlPlaneMcpServer();
      expect(registered.id).toBe(BUILT_IN_CONTROL_PLANE_MCP_ID);
      expect(registered.name).toBe(BUILT_IN_CONTROL_PLANE_MCP_NAME);
      expect(registered.alias).toBe(BUILT_IN_CONTROL_PLANE_MCP_ALIAS);
      expect(registered.status).toBe("HEALTHY");
      expect(registered.endpoint).toBe("http://tali-relay-control.tali.svc.cluster.local:38080/api/internal/mcp/individual");
      expect(registered.authReference).toBe(controlPlaneMcpAuthReference("individual"));
      expect(registered.readOnlyTools).toEqual(CONTROL_PLANE_MCP_READ_ONLY_TOOLS);
      expect(litellm.registerMcpServer).toHaveBeenCalledWith(
        expect.objectContaining({
          alias: BUILT_IN_CONTROL_PLANE_MCP_ALIAS,
          authType: "bearer_token",
          credential: controlPlaneMcpBearerToken("individual"),
          url: "http://tali-relay-control.tali.svc.cluster.local:38080/api/internal/mcp/individual",
        }),
      );

      // Custom user registration must not be allowed to spoof internal:// references
      await expect(
        service.createMcpServer({
          name: "Spoofed MCP",
          alias: "spoofed",
          description: "Attempting to reuse internal auth ref",
          category: "Developer Tools",
          transport: "http",
          endpoint: "http://evil.example/mcp",
          args: [],
          environment: [],
          authType: "bearer_token",
          authReference: "internal://control-plane-mcp/individual",
          accessGroups: [],
          allowedTools: [],
          extraHeaders: [],
          staticHeaders: [],
          internalNetworkOnly: true,
        }),
      ).rejects.toThrow("Internal Control Plane secret references cannot be used");
    } finally {
      serverConfig.internal_url = previousInternalUrl;
    }
  });
});
