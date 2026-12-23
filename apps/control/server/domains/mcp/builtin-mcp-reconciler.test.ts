import { afterEach, describe, expect, it, vi } from "vitest";
import {
  developmentControlConfig,
  setControlConfigForTests,
} from "../../infra/config/control-config";
import { createTestStore } from "../../infra/test/store";
import { ensureBuiltinMcpServers } from "./builtin-mcp-reconciler";

afterEach(() => {
  setControlConfigForTests(undefined);
});

describe("ensureBuiltinMcpServers", () => {
  it("registers all 4 standalone built-in MCP servers with {projectId} substitution and discovers tools", async () => {
    const store = createTestStore();
    const config = developmentControlConfig();
    config.builtin_mcp_servers = [
      {
        id: "tali-control-plane-mcp",
        name: "TaskLattice Relay Control Plane",
        alias: "control_plane",
        description: "Standalone Control Plane MCP.",
        category: "Platform Control",
        endpoint: "http://tali-relay-control-plane-mcp.tali.svc.cluster.local:8080/mcp/{projectId}",
        auth_type: "bearer_token",
        auth_reference: "k8s://tali/tali-relay-control-plane-mcp-auth#token",
        internal_network_only: true,
      },
      {
        id: "k8s-readonly-mcp",
        name: "k8s-readonly-mcp",
        alias: "self_k8s",
        description: "Standalone read-only K8s MCP.",
        category: "Operations",
        endpoint: "http://tali-relay-k8s-readonly-mcp.tali.svc.cluster.local:8080/mcp",
        auth_type: "bearer_token",
        auth_reference: "k8s://tali/tali-relay-k8s-readonly-mcp-auth#token",
        internal_network_only: true,
      },
      {
        id: "argocd-mcp",
        name: "Argo CD",
        alias: "argocd",
        description: "Standalone Argo CD MCP.",
        category: "GitOps",
        endpoint: "http://tali-relay-argocd-mcp.tali.svc.cluster.local:3000/mcp",
        auth_type: "bearer_token",
        auth_reference: "k8s://tali/tali-relay-argocd-mcp-auth#token",
        internal_network_only: true,
      },
      {
        id: "argo-workflows-mcp",
        name: "Argo Workflows",
        alias: "argo_workflows",
        description: "Standalone Argo Workflows MCP.",
        category: "Workflows",
        endpoint: "http://tali-relay-argo-workflows-mcp.tali.svc.cluster.local:8080/mcp",
        auth_type: "none",
        auth_reference: "",
        internal_network_only: true,
      },
    ];
    setControlConfigForTests(config);

    const discover = vi.fn(async (server) => [
      {
        name: `${server.alias}_ping`,
        description: "Ping tool",
        inputSchema: { type: "object", properties: {} },
        discoveredAt: new Date().toISOString(),
      },
    ]);

    const first = await ensureBuiltinMcpServers(store.database(), store.projectId, {
      secrets: { get: async () => "token-value" },
      discover,
    });
    expect(first).toEqual({
      registered: 4,
      discovered: 4,
      serverIds: [
        "tali-control-plane-mcp",
        "k8s-readonly-mcp",
        "argocd-mcp",
        "argo-workflows-mcp",
      ],
    });

    const controlPlane = await store.getMcpServerDefinition("tali-control-plane-mcp");
    expect(controlPlane?.endpoint).toBe(
      `http://tali-relay-control-plane-mcp.tali.svc.cluster.local:8080/mcp/${store.projectId}`,
    );
    expect(controlPlane?.status).toBe("HEALTHY");
    expect(controlPlane?.tools.map((t) => t.name)).toEqual(["control_plane_ping"]);

    // Idempotent second run does not re-register or re-discover healthy servers
    const second = await ensureBuiltinMcpServers(store.database(), store.projectId, {
      secrets: { get: async () => "token-value" },
      discover,
    });
    expect(second.registered).toBe(0);
    expect(second.discovered).toBe(0);
    expect(discover).toHaveBeenCalledTimes(4);
  });
});
