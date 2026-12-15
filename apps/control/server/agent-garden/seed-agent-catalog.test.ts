import { describe, expect, it, vi } from "vitest";
import { getControlConfig } from "../config/control-config";
import { createTestStore } from "../test/store";
import { databaseAgentCatalog } from "./database-agent-catalog";
import {
  ensureDefaultK8sReadonlyCodexInstance,
  K8S_READONLY_CARD_ID,
  K8S_READONLY_MCP_ID,
  K8S_READONLY_POLICY_ID,
  K8S_READONLY_TOOL_NAMES,
} from "./k8s-readonly-codex-seed";
import { seedAgentCatalogForExistingProjects } from "./seed-agent-catalog";

describe("seedAgentCatalogForExistingProjects", () => {
  it("persists the versioned catalog for every Project idempotently", async () => {
    const project = createTestStore();

    await expect(
      seedAgentCatalogForExistingProjects(project.database()),
    ).resolves.toMatchObject({
      projects: 1,
      records: databaseAgentCatalog.length,
    });
    await expect(
      seedAgentCatalogForExistingProjects(project.database()),
    ).resolves.toMatchObject({
      projects: 1,
      records: 0,
    });
    await expect(
      project.database().agentCatalogRecord.count({
        where: { projectId: project.projectId },
      }),
    ).resolves.toBe(databaseAgentCatalog.length);
  });

  it("seeds k8s-readonly-mcp, self-k8s-readonly policy, and sre-k8s-readonly-codex card when enabled", async () => {
    const project = createTestStore();
    const config = getControlConfig();
    const previous = { ...config.k8s_readonly_mcp };
    config.k8s_readonly_mcp = {
      enabled: true,
      endpoint: "http://tali-relay-k8s-readonly-mcp.tali.svc.cluster.local:8080/mcp",
      auth_reference: "k8s://tali/tali-relay-k8s-readonly-mcp-auth#token",
    };

    try {
      await expect(
        seedAgentCatalogForExistingProjects(project.database()),
      ).resolves.toMatchObject({
        projects: 1,
        records: databaseAgentCatalog.length + 1,
      });

      const mcp = await project.getMcpServerDefinition(K8S_READONLY_MCP_ID);
      expect(mcp?.alias).toBe("self_k8s");
      expect(mcp?.status).toBe("HEALTHY");
      expect(mcp?.tools.map((t) => t.name).sort()).toEqual(
        [...K8S_READONLY_TOOL_NAMES].sort(),
      );

      const policy = await project.database().accessPolicyRecord.findUnique({
        where: {
          projectId_id: {
            projectId: project.projectId,
            id: K8S_READONLY_POLICY_ID,
          },
        },
      });
      expect(policy).toBeTruthy();

      const card = await project.database().agentCatalogRecord.findUnique({
        where: {
          projectId_id: {
            projectId: project.projectId,
            id: K8S_READONLY_CARD_ID,
          },
        },
      });
      expect(card).toBeTruthy();

      // Re-running is idempotent
      await expect(
        seedAgentCatalogForExistingProjects(project.database()),
      ).resolves.toMatchObject({
        projects: 1,
        records: 0,
      });
    } finally {
      config.k8s_readonly_mcp = previous;
    }
  });

  it("auto-deploys sre-k8s-readonly-codex once a READY Model Routing exists and never respawns after deletion", async () => {
    const project = createTestStore();
    const db = project.database();
    const config = getControlConfig();
    const previous = { ...config.k8s_readonly_mcp };
    config.k8s_readonly_mcp = {
      enabled: true,
      endpoint: "http://tali-relay-k8s-readonly-mcp.tali.svc.cluster.local:8080/mcp",
      auth_reference: "k8s://tali/tali-relay-k8s-readonly-mcp-auth#token",
    };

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
          accessPolicyIds: [K8S_READONLY_POLICY_ID],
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
      config.k8s_readonly_mcp = previous;
    }
  });
});
