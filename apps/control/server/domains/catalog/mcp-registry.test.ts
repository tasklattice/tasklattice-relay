import { describe, expect, it, vi } from "vitest";
import { selfHostedMcpPresets, type McpServerDefinition } from "@tali/contracts";
import {
  builtInMcpRegistryServers,
  fetchExternalMcpRegistry,
  getProjectMcpRegistryServerVersion,
  listProjectMcpRegistryServers,
  OFFICIAL_REGISTRY_META_KEY,
  registryServerToCreateInput,
  RELAY_META_KEY,
  resolveMcpRegistryServersUrl,
  toMcpRegistryServerResponse,
} from "./mcp-registry";

const sampleControlPlaneServer: McpServerDefinition = {
  id: "tali-control-plane-mcp",
  hostingMode: "external",
  name: "TaskLattice Relay Control Plane",
  alias: "control_plane",
  description: "Built-in Project-scoped TaskLattice Relay Control Plane MCP Server.",
  category: "Control Plane",
  transport: "http",
  endpoint: "http://tali-relay-control.tali.svc.cluster.local:8080/api/internal/mcp/tp-demo",
  args: [],
  environment: [],
  authType: "bearer_token",
  authReference: "internal://control-plane-mcp/tp-demo",
  accessGroups: [],
  allowedTools: [],
  readOnlyTools: [],
  extraHeaders: [],
  staticHeaders: [],
  internalNetworkOnly: true,
  litellmServerId: "legacy-control-plane-mcp",
  status: "HEALTHY",
  tools: [
    { name: "agent_list", description: "List agents", inputSchema: {}, discoveredAt: "2026-12-02T00:00:00.000Z" },
    { name: "memory_list", description: "List memories", inputSchema: {}, discoveredAt: "2026-12-02T00:00:00.000Z" },
  ],
  lastDiscoveryAttemptAt: "2026-12-02T00:00:00.000Z",
  lastDiscoveryError: null,
  lastDiscoveredAt: "2026-12-02T00:00:00.000Z",
};

describe("Official MCP Registry v0.1 implementation", () => {
  it("maps a Project MCP Server into a spec-compliant server.json ServerResponse", () => {
    const entry = toMcpRegistryServerResponse(sampleControlPlaneServer, "tp-demo");
    expect(entry.server.name).toBe("io.tasklattice/control_plane");
    expect(entry.server.title).toBe("TaskLattice Relay Control Plane");
    expect(entry.server.version).toBe("1.0.0");
    expect(entry.server.remotes).toEqual([
      {
        type: "streamable-http",
        url: sampleControlPlaneServer.endpoint,
        headers: [{ name: "Authorization", isRequired: true, isSecret: true }],
      },
    ]);
    expect(entry.server._meta?.[RELAY_META_KEY]).toMatchObject({
      category: "Control Plane",
      status: "HEALTHY",
      toolCount: 2,
      projectId: "tp-demo",
    });
    expect(entry._meta?.[OFFICIAL_REGISTRY_META_KEY]).toMatchObject({
      status: "active",
      isLatest: true,
    });
  });

  it("supports search, version, updated_since, and cursor pagination in v0.1/servers", () => {
    const second: McpServerDefinition = {
      ...sampleControlPlaneServer,
      id: "jira-1",
      name: "Internal Jira",
      alias: "internal_jira",
      description: "Query internal Jira issues.",
      lastDiscoveredAt: "2026-12-01T00:00:00.000Z",
    };

    const all = listProjectMcpRegistryServers([sampleControlPlaneServer, second], { limit: 1 });
    expect(all.servers).toHaveLength(1);
    expect(all.metadata).toEqual({ count: 1, nextCursor: "1" });

    const page2 = listProjectMcpRegistryServers([sampleControlPlaneServer, second], {
      limit: 1,
      cursor: "1",
    });
    expect(page2.servers).toHaveLength(1);
    expect(page2.servers[0]?.server.name).toBe("io.tasklattice/internal_jira");
    expect(page2.metadata.nextCursor).toBeUndefined();

    const filtered = listProjectMcpRegistryServers([sampleControlPlaneServer, second], {
      search: "jira",
    });
    expect(filtered.servers.map((e) => e.server.name)).toEqual(["io.tasklattice/internal_jira"]);

    const incremental = listProjectMcpRegistryServers([sampleControlPlaneServer, second], {
      updated_since: "2026-12-01T12:00:00.000Z",
    });
    expect(incremental.servers.map((e) => e.server.name)).toEqual(["io.tasklattice/control_plane"]);

    const byVersion = getProjectMcpRegistryServerVersion(
      [sampleControlPlaneServer],
      "io.tasklattice/control_plane",
      "latest",
    );
    expect(byVersion?.server.title).toBe("TaskLattice Relay Control Plane");
  });

  it("converts both remote and stdio server.json manifests to CreateMcpServerDefinitionInput", () => {
    const remoteEntry = builtInMcpRegistryServers.find(
      ({ server }) => server.name === "io.github/github-mcp-server",
    )!;
    expect(registryServerToCreateInput(remoteEntry.server)).toMatchObject({
      templateId: "io.github/github-mcp-server",
      name: "GitHub",
      transport: "http",
      endpoint: "https://api.githubcopilot.com/mcp/",
      authType: "oauth2",
    });

    const stdioEntry = builtInMcpRegistryServers.find(
      ({ server }) => server.name === "io.modelcontextprotocol/postgresql",
    )!;
    expect(registryServerToCreateInput(stdioEntry.server)).toMatchObject({
      templateId: "io.modelcontextprotocol/postgresql",
      name: "PostgreSQL",
      transport: "stdio",
      command: "uvx",
      args: ["postgresql-mcp"],
    });
  });

  it("normalizes external MCP Registry v0.1 URLs and validates responses", async () => {
    expect(resolveMcpRegistryServersUrl("https://mcp.corp.internal").toString()).toBe(
      "https://mcp.corp.internal/v0.1/servers",
    );
    expect(
      resolveMcpRegistryServersUrl("https://mcp.corp.internal/api/v0.1/servers", {
        search: "jira",
        limit: 20,
      }).toString(),
    ).toBe("https://mcp.corp.internal/api/v0.1/servers?search=jira&limit=20");

    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          servers: [builtInMcpRegistryServers[0]],
          metadata: { count: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const result = await fetchExternalMcpRegistry(
      { registryUrl: "https://mcp.corp.internal", limit: 20 },
      mockFetch as unknown as typeof fetch,
    );
    expect(result.servers).toHaveLength(1);
    expect(result.servers[0]?.server.name).toBe(builtInMcpRegistryServers[0]?.server.name);
  });

  it("exposes Kubernetes, Argo CD, Argo Workflows, and Jupyter as self-hosted presets and keeps remote registry in 2 categories", () => {
    expect(selfHostedMcpPresets.map((preset) => preset.id)).toEqual([
      "kubernetes",
      "argocd",
      "argo-workflows",
      "jupyter",
      "custom",
    ]);
    expect(
      builtInMcpRegistryServers.some((entry) => entry.server.name === "org.jupyter/jupyterhub-mcp"),
    ).toBe(true);
    const categories = [...new Set(
      builtInMcpRegistryServers.map((entry) =>
        (entry.server._meta as Record<string, { category?: string }>)?.["io.tasklattice/relay"]?.category,
      ),
    )];
    expect(categories.sort()).toEqual(["General", "Technical"]);
  });
});
