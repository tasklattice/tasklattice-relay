import { createInstanceSchema } from "@tali/contracts";
import { describe, expect, it, vi } from "vitest";
import { getControlConfig } from "../../infra/config/control-config";
import { configuredService } from "../../infra/test/configured-agent-service";
import { createTestStore } from "../../infra/test/store";
import { AgentGardenService } from "./agent-garden-service";
import { AgentGardenStore } from "./agent-garden-store";
import {
  ensureDefaultK8sReadonlyCodexInstance,
  ensureK8sReadonlyCodexBlueprint,
  K8S_READONLY_CARD_ID,
  K8S_READONLY_MCP_ID,
  K8S_READONLY_POLICY_NAME,
  K8S_READONLY_TOOL_NAMES,
} from "./k8s-readonly-codex-seed";
import { seedAgentCatalogForExistingProjects } from "./seed-agent-catalog";

describe("seedAgentCatalogForExistingProjects", () => {
  it("is a no-op when optional built-in blueprints are disabled", async () => {
    const project = createTestStore();

    await expect(
      seedAgentCatalogForExistingProjects(project.database()),
    ).resolves.toMatchObject({
      projects: 1,
      records: 0,
    });
  });

  it("seeds k8s-readonly-mcp, self-k8s-readonly policy, and sre-k8s-readonly-codex card when enabled", async () => {
    const project = createTestStore();
    const config = getControlConfig();
    const previous = [...config.builtin_mcp_servers];
    config.builtin_mcp_servers = [
      {
        id: K8S_READONLY_MCP_ID,
        name: K8S_READONLY_MCP_ID,
        alias: "self_k8s",
        description: "Read-only K8s MCP",
        category: "Operations",
        endpoint: "http://tali-relay-k8s-readonly-mcp.tali.svc.cluster.local:8080/mcp",
        auth_type: "bearer_token",
        auth_reference: "k8s://tali/tali-relay-k8s-readonly-mcp-auth#token",
        internal_network_only: true,
      },
    ];

    try {
      await expect(
        seedAgentCatalogForExistingProjects(project.database()),
      ).resolves.toMatchObject({
        projects: 1,
        records: 1,
      });

      const mcp = await project.getMcpServerDefinition(K8S_READONLY_MCP_ID);
      expect(mcp?.alias).toBe("self_k8s");
      expect(mcp?.status).toBe("HEALTHY");
      expect(mcp?.tools.map((t) => t.name).sort()).toEqual(
        [...K8S_READONLY_TOOL_NAMES].sort(),
      );

      const blueprint = await ensureK8sReadonlyCodexBlueprint(project.database(), project.projectId);
      if (!blueprint?.policyId) throw new Error("Missing inspector policy");
      expect(blueprint.created).toBe(false);
      expect(blueprint?.card.configuration).not.toHaveProperty("defaultAccessPolicyIds");
      const policy = await project.database().accessPolicyRecord.findUniqueOrThrow({
        where: { projectId_id: { projectId: project.projectId, id: blueprint.policyId } },
      });
      expect(policy.payload).toMatchObject({
        id: blueprint.policyId,
        name: K8S_READONLY_POLICY_NAME,
        status: "ACTIVE",
      });

      // Re-running is idempotent
      await expect(
        seedAgentCatalogForExistingProjects(project.database()),
      ).resolves.toMatchObject({
        projects: 1,
        records: 0,
      });
    } finally {
      config.builtin_mcp_servers = previous;
    }
  });

  it("binds the project policy only at instance creation and skips a disabled policy", async () => {
    const { store, service } = await configuredService();
    const config = getControlConfig();
    const previous = [...config.builtin_mcp_servers];
    config.builtin_mcp_servers = [
      {
        id: K8S_READONLY_MCP_ID,
        name: K8S_READONLY_MCP_ID,
        alias: "self_k8s",
        description: "Read-only K8s MCP",
        category: "Operations",
        endpoint: "http://tali-relay-k8s-readonly-mcp.tali.svc.cluster.local:8080/mcp",
        auth_type: "bearer_token",
        auth_reference: "k8s://tali/tali-relay-k8s-readonly-mcp-auth#token",
        internal_network_only: true,
      },
    ];

    try {
      const db = store.database();
      const blueprint = await ensureK8sReadonlyCodexBlueprint(db, store.projectId);
      if (!blueprint?.policyId) throw new Error("Missing inspector policy");
      const { policyId } = blueprint;
      const garden = new AgentGardenStore(store.projectId, db);
      const snapshot = async () => (await new AgentGardenService(garden, store).snapshot())
        .agents.find((card) => card.id === K8S_READONLY_CARD_ID);
      expect(await snapshot()).toMatchObject({
        status: "READY",
        configuration: {
          defaultInstanceName: blueprint.card.name,
          defaultAccessPolicyIds: JSON.stringify([policyId]),
          defaultMcpServerIds: JSON.stringify([blueprint.mcpServerId]),
          servingMode: "hybrid",
        },
      });
      expect((await garden.getAgent(K8S_READONLY_CARD_ID))?.configuration)
        .not.toHaveProperty("defaultAccessPolicyIds");
      const deploy = () => ensureDefaultK8sReadonlyCodexInstance(db, store.projectId, {
        targetProjectId: store.projectId,
        createInstance: (input, actor, key) =>
          service.create(createInstanceSchema.parse(input), actor, key),
      });
      await service.accessPolicies.update(policyId, { status: "DRAFT" }, "local-admin");
      const disabled = await snapshot();
      expect(disabled?.status).toBe("UNAVAILABLE");
      expect(disabled?.configuration).not.toHaveProperty("defaultAccessPolicyIds");
      await expect(deploy()).resolves.toBe(false);
      await service.accessPolicies.update(policyId, { status: "ACTIVE" }, "local-admin");
      const mcp = await store.getMcpServerDefinition(blueprint.mcpServerId);
      if (!mcp) throw new Error("Missing inspector MCP");
      await store.saveMcpServerDefinition({ ...mcp, endpoint: "http://another-service/mcp" });
      expect((await snapshot())?.status).toBe("UNAVAILABLE");
      await store.saveMcpServerDefinition(mcp);
      await expect(deploy()).resolves.toBe(true);
      const instance = await store.getByCreationIdempotencyKey("local-admin", K8S_READONLY_CARD_ID);
      expect(instance?.accessPolicyIds).toEqual([policyId]);
      expect(instance?.mcpServerIds).toEqual([blueprint.mcpServerId]);
      const updated = await ensureK8sReadonlyCodexBlueprint(db, store.projectId);
      expect(updated?.card.configuration.defaultModelRoutingId).toBe("routing-a");
      expect(updated?.card.configuration).not.toHaveProperty("defaultAccessPolicyIds");
    } finally {
      config.builtin_mcp_servers = previous;
    }
  });

  it("auto-deploys sre-k8s-readonly-codex once a READY Model Routing exists and never respawns after deletion", async () => {
    const project = createTestStore();
    const db = project.database();
    const config = getControlConfig();
    const previous = [...config.builtin_mcp_servers];
    config.builtin_mcp_servers = [
      {
        id: K8S_READONLY_MCP_ID,
        name: K8S_READONLY_MCP_ID,
        alias: "self_k8s",
        description: "Read-only K8s MCP",
        category: "Operations",
        endpoint: "http://tali-relay-k8s-readonly-mcp.tali.svc.cluster.local:8080/mcp",
        auth_type: "bearer_token",
        auth_reference: "k8s://tali/tali-relay-k8s-readonly-mcp-auth#token",
        internal_network_only: true,
      },
    ];

    try {
      const createInstance = vi.fn(async (input, ownerUserId, idempotencyKey) => {
        await db.agentRecord.create({
          data: {
            projectId: project.projectId,
            id: "ti-seeded-codex-ops",
            kind: "SUPERVISOR",
            ownerUserId,
            createdByUserId: ownerUserId,
            creationIdempotencyKey: idempotencyKey,
            payload: { name: input.name, status: "PROVISIONING" },
            createdAt: new Date(),
          },
        });
      });

      // Without a READY Model Routing, nothing is created.
      await expect(
        ensureDefaultK8sReadonlyCodexInstance(db, project.projectId, {
          targetProjectId: project.projectId,
          createInstance,
        }),
      ).resolves.toBe(false);
      expect(createInstance).not.toHaveBeenCalled();

      // Add a READY default Model Routing.
      const now = new Date().toISOString();
      await project.saveModelRouting({
        id: "routing-ready-default",
        name: "default-routing",
        description: "",
        gatewayId: "litellm-default",
        managementMode: "LITELLM_MANAGED",
        publicModelAlias: "tali-routing-routing-ready-default",
        routingPolicy: {
          version: 1,
          mode: "SINGLE",
          modelDeploymentId: "dep-1",
          fallbackModelDeploymentIds: [],
          retries: 0,
        },
        complianceDomain: "GLOBAL",
        status: "READY",
        isDefault: true,
        keyPolicy: { perInstance: true, rotationDays: 30 },
        auditPolicy: { controlPlane: true, requestLogs: true, capturePrompts: false },
        capabilities: {
          routerType: "UNKNOWN",
          automaticRouting: "DISABLED",
          retries: "UNKNOWN",
          failover: "UNKNOWN",
          generalFallback: "UNKNOWN",
          contextWindowFallback: "UNKNOWN",
          contentPolicyFallback: "UNKNOWN",
          adaptiveRouting: "UNKNOWN",
          sessionAffinity: "UNKNOWN",
          requestAudit: "UNKNOWN",
        },
        conditions: [],
        configurationHash: "sha256:test",
        observedGeneration: 1,
        validationMessage: "ready",
        consumers: 0,
        createdAt: now,
        updatedAt: now,
      });

      await expect(
        ensureDefaultK8sReadonlyCodexInstance(db, project.projectId, {
          targetProjectId: project.projectId,
          createInstance,
        }),
      ).resolves.toBe(true);
      expect(createInstance).toHaveBeenCalledOnce();
      expect(createInstance).toHaveBeenCalledWith(
        expect.objectContaining({
          name: K8S_READONLY_CARD_ID,
          agentPlatform: "codex",
          servingMode: "hybrid",
          runtime: "openshell",
          modelRoutingId: "routing-ready-default",
          mcpServerIds: [K8S_READONLY_MCP_ID],
        }),
        "local-admin",
        K8S_READONLY_CARD_ID,
      );

      // Re-running is idempotent while active.
      await expect(
        ensureDefaultK8sReadonlyCodexInstance(db, project.projectId, {
          targetProjectId: project.projectId,
          createInstance,
        }),
      ).resolves.toBe(false);
      expect(createInstance).toHaveBeenCalledOnce();

      // Soft-deleting the Agent does not trigger a respawn.
      await db.agentRecord.update({
        where: { projectId_id: { projectId: project.projectId, id: "ti-seeded-codex-ops" } },
        data: { deletedAt: new Date() },
      });
      await expect(
        ensureDefaultK8sReadonlyCodexInstance(db, project.projectId, {
          targetProjectId: project.projectId,
          createInstance,
        }),
      ).resolves.toBe(false);
      expect(createInstance).toHaveBeenCalledOnce();
    } finally {
      config.builtin_mcp_servers = previous;
    }
  });
});
