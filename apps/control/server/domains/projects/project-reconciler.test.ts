import { describe, expect, it, vi } from "vitest";
import { getControlConfig } from "../../infra/config/control-config";
import { createTestStore } from "../../infra/test/store";
import {
  K8S_READONLY_CARD_ID,
  K8S_READONLY_MCP_ID,
  ensureK8sReadonlyCodexBlueprint,
} from "../agent-garden/k8s-readonly-codex-seed";
import {
  BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS,
  BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES,
  DEFAULT_PERSONAL_HERMES_PERSONA_ID,
  dismissProjectBootstrapMarker,
  getProjectBootstrapMarker,
  ProjectReconciler,
} from "./project-reconciler";

function readyRouting(id: string) {
  const now = new Date().toISOString();
  return {
    id,
    name: "default-routing",
    description: "",
    gatewayId: "litellm-default",
    managementMode: "LITELLM_MANAGED" as const,
    publicModelAlias: `tali-routing-${id}`,
    routingPolicy: {
      version: 1 as const,
      mode: "SINGLE" as const,
      modelDeploymentId: "dep-1",
      fallbackModelDeploymentIds: [],
      retries: 0,
    },
    complianceDomain: "GLOBAL" as const,
    status: "READY" as const,
    isDefault: true,
    keyPolicy: { perInstance: true as const, rotationDays: 30 },
    auditPolicy: { controlPlane: true as const, requestLogs: true, capturePrompts: false as const },
    capabilities: {
      routerType: "UNKNOWN" as const,
      automaticRouting: "DISABLED" as const,
      retries: "UNKNOWN" as const,
      failover: "UNKNOWN" as const,
      generalFallback: "UNKNOWN" as const,
      contextWindowFallback: "UNKNOWN" as const,
      contentPolicyFallback: "UNKNOWN" as const,
      adaptiveRouting: "UNKNOWN" as const,
      sessionAffinity: "UNKNOWN" as const,
      requestAudit: "UNKNOWN" as const,
    },
    conditions: [],
    configurationHash: "sha256:test",
    observedGeneration: 1,
    validationMessage: "ready",
    consumers: 0,
    createdAt: now,
    updatedAt: now,
  };
}

describe("ProjectReconciler", () => {
  it("records applied and dismissed tombstone markers so deleted default Agents never respawn", async () => {
    const project = createTestStore();
    const db = project.database();
    const config = getControlConfig();
    const previous = [...config.builtin_mcp_servers];
    config.builtin_mcp_servers = [
      {
        id: "k8s-readonly-mcp",
        name: "k8s-readonly-mcp",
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
      const reconciler = new ProjectReconciler(db);
      const createDefaultCodexInstance = vi.fn(async (input, ownerUserId, key) => {
        await db.agentRecord.create({
          data: {
            projectId: project.projectId,
            id: "ti-reconciled-codex",
            kind: "SUPERVISOR",
            ownerUserId,
            createdByUserId: ownerUserId,
            creationIdempotencyKey: key,
            payload: { name: input.name, status: "PROVISIONING" },
            createdAt: new Date(),
          },
        });
      });

      // Before a READY Model Routing exists, catalog seeds but no marker is written.
      const beforeRouting = await reconciler.reconcileBuiltinResources(project.projectId, {
        targetDefaultProjectId: project.projectId,
        createDefaultCodexInstance,
      });
      expect(beforeRouting.blueprintCreated).toBe(true);
      expect(beforeRouting.defaultCodexOpsDeployed).toBe(false);
      expect(beforeRouting.defaultCodexOpsSkippedReason).toBe("not_ready");
      await expect(
        getProjectBootstrapMarker(db, project.projectId, BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS),
      ).resolves.toBeNull();

      const blueprint = await ensureK8sReadonlyCodexBlueprint(db, project.projectId);
      // Once a READY Model Routing exists, reconcile creates the instance and writes an 'applied' marker.
      await project.saveModelRouting(readyRouting("routing-1"));
      const deployed = await reconciler.reconcileBuiltinResources(project.projectId, {
        targetDefaultProjectId: project.projectId,
        createDefaultCodexInstance,
      });
      expect(deployed.defaultCodexOpsDeployed).toBe(true);
      expect(createDefaultCodexInstance).toHaveBeenCalledOnce();
      expect(createDefaultCodexInstance).toHaveBeenCalledWith(
        expect.objectContaining({
          name: K8S_READONLY_CARD_ID,
          mcpServerIds: [K8S_READONLY_MCP_ID],
          accessPolicyIds: [blueprint?.policyId],
          modelRoutingId: "routing-1",
        }),
        "local-admin",
        K8S_READONLY_CARD_ID,
      );
      await expect(
        getProjectBootstrapMarker(db, project.projectId, BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS),
      ).resolves.toEqual({ status: "applied" });

      // Subsequent reconcile short-circuits on the marker without calling createInstance.
      const repeated = await reconciler.reconcileBuiltinResources(project.projectId, {
        targetDefaultProjectId: project.projectId,
        createDefaultCodexInstance,
      });
      expect(repeated.defaultCodexOpsDeployed).toBe(false);
      expect(repeated.defaultCodexOpsSkippedReason).toBe("marker_present");
      expect(createDefaultCodexInstance).toHaveBeenCalledOnce();

      // Even if the Agent row is hard-deleted after dismissal, the tombstone prevents respawn.
      await dismissProjectBootstrapMarker(db, project.projectId, BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS);
      await db.agentRecord.deleteMany({ where: { projectId: project.projectId } });
      await expect(
        getProjectBootstrapMarker(db, project.projectId, BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS),
      ).resolves.toEqual({ status: "dismissed" });

      const afterDismiss = await reconciler.reconcileBuiltinResources(project.projectId, {
        targetDefaultProjectId: project.projectId,
        createDefaultCodexInstance,
      });
      expect(afterDismiss.defaultCodexOpsDeployed).toBe(false);
      expect(afterDismiss.defaultCodexOpsSkippedReason).toBe("marker_present");
      expect(createDefaultCodexInstance).toHaveBeenCalledOnce();
    } finally {
      config.builtin_mcp_servers = previous;
    }
  });

  it("configures Personal Hermes by default for all Projects and respects admin disable", async () => {
    const project = createTestStore();
    const db = project.database();
    const reconciler = new ProjectReconciler(db);

    const first = await reconciler.reconcileBuiltinResources(project.projectId);
    expect(first.defaultPersonalHermesConfigured).toBe(true);

    const rowAfterFirst = await db.project.findUniqueOrThrow({
      where: { id: project.projectId },
      select: { personalHermesConfig: true },
    });
    expect(rowAfterFirst.personalHermesConfig).toEqual({
      personaId: DEFAULT_PERSONAL_HERMES_PERSONA_ID,
      modelRoutingId: null,
      memory: "native",
    });
    await expect(
      getProjectBootstrapMarker(db, project.projectId, BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES),
    ).resolves.toEqual({ status: "applied" });

    // If an admin clears Personal Hermes and dismisses the marker, reconcile never re-enables it.
    await db.project.update({
      where: { id: project.projectId },
      data: { personalHermesConfig: null as never },
    });
    await dismissProjectBootstrapMarker(db, project.projectId, BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES);

    const afterDisable = await reconciler.reconcileBuiltinResources(project.projectId);
    expect(afterDisable.defaultPersonalHermesConfigured).toBe(false);
    const rowAfterDisable = await db.project.findUniqueOrThrow({
      where: { id: project.projectId },
      select: { personalHermesConfig: true },
    });
    expect(rowAfterDisable.personalHermesConfig).toBeNull();
  });
});
