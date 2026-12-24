import { createInstanceSchema, mcpServerDefinitionSchema, type McpToolDefinition } from "@tali/contracts";
import { describe, expect, it, vi } from "vitest";
import { configuredService } from "../../infra/test/configured-agent-service";
import { createTestStore } from "../../infra/test/store";
import type { ProjectStore } from "../projects/project-store";
import { AgentGardenService } from "./agent-garden-service";
import { AgentGardenStore } from "./agent-garden-store";
import {
  ARGOCD_READONLY_ALLOWED_TOOLS,
  ARGOCD_READONLY_CARD_ID,
  ARGOCD_READONLY_DISPLAY_NAME,
  ARGOCD_READONLY_POLICY_NAME,
  ARGO_WORKFLOWS_READONLY_ALLOWED_TOOLS,
  ARGO_WORKFLOWS_READONLY_CARD_ID,
  ARGO_WORKFLOWS_READONLY_DISPLAY_NAME,
  ARGO_WORKFLOWS_READONLY_POLICY_NAME,
  ensureAllBuiltinSpecialistBlueprints,
  JUPYTER_ANALYST_CARD_ID,
  JUPYTER_ANALYST_DISPLAY_NAME,
  JUPYTER_ANALYST_POLICY_NAME,
} from "./builtin-specialist-blueprints";
import {
  ensureDefaultK8sReadonlyCodexInstance,
  ensureK8sReadonlyCodexBlueprint,
  K8S_READONLY_ALLOWED_TOOLS,
  K8S_READONLY_CARD_ID,
  K8S_READONLY_DISPLAY_NAME,
  K8S_READONLY_POLICY_NAME,
  K8S_READONLY_SYSTEM_PROMPT,
  LEGACY_K8S_READONLY_CARD_ID,
  LEGACY_K8S_READONLY_MCP_ID,
  LEGACY_K8S_READONLY_POLICY_NAME,
} from "./k8s-readonly-codex-seed";
import { seedAgentCatalogForExistingProjects } from "./seed-agent-catalog";

async function seedSelfHostedKubernetesMcp(
  store: ProjectStore,
  options?: {
    id?: string;
    readOnly?: boolean;
    status?: "HEALTHY" | "UNAVAILABLE";
    toolNames?: readonly string[];
  },
) {
  const now = new Date().toISOString();
  const id = options?.id ?? "self-hosted-k8s-mcp-1";
  const toolNames = options?.toolNames ?? K8S_READONLY_ALLOWED_TOOLS;
  const tools: McpToolDefinition[] = toolNames.map((name) => ({
    name,
    description: `Kubernetes MCP tool ${name}`,
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false },
    discoveredAt: now,
  }));
  const definition = mcpServerDefinitionSchema.parse({
    id,
    litellmServerId: `${id}-${store.projectId}`,
    name: "kubernetes-mcp",
    alias: "self_k8s",
    category: "Operations",
    description: "Self-hosted upstream Kubernetes MCP server.",
    hostingMode: "self_hosted",
    selfHosted: {
      presetId: "kubernetes",
      image: "ghcr.io/containers/kubernetes-mcp-server:v0.2.0",
      port: 8080,
      mcpPath: "/mcp",
      readOnly: options?.readOnly ?? true,
      config: {},
      secretRefs: {},
      phase: "RUNNING",
      desiredReplicas: 1,
      readyReplicas: 1,
    },
    transport: "http",
    endpoint: `http://tali-mcp-k8s.${store.projectId}.svc.cluster.local:8080/mcp`,
    authType: "none",
    authReference: "",
    internalNetworkOnly: true,
    allowedTools: [],
    readOnlyTools: [],
    status: options?.status ?? "HEALTHY",
    tools,
    lastDiscoveryAttemptAt: now,
    lastDiscoveredAt: now,
    lastDiscoveryError: null,
  });
  await store.saveMcpServerDefinition(definition);
  return store.saveMcpDiscovery(definition.id, {
    status: options?.status ?? "HEALTHY",
    attemptedAt: now,
    discoveredAt: now,
    tools,
  });
}

describe("seedAgentCatalogForExistingProjects", () => {
  it("is a no-op when no self-hosted read-only Kubernetes MCP server exists", async () => {
    const project = createTestStore();

    await expect(
      seedAgentCatalogForExistingProjects(project.database()),
    ).resolves.toMatchObject({
      projects: 1,
      records: 0,
    });
  });

  it("seeds self-k8s-readonly policy and sre-k8s-readonly-codex card when a healthy read-only self-hosted Kubernetes MCP exists", async () => {
    const project = createTestStore();
    const mcp = await seedSelfHostedKubernetesMcp(project);

    await expect(
      seedAgentCatalogForExistingProjects(project.database()),
    ).resolves.toMatchObject({
      projects: 1,
      records: 1,
    });

    const blueprint = await ensureK8sReadonlyCodexBlueprint(project.database(), project.projectId);
    if (!blueprint?.policyId) throw new Error("Missing inspector policy");
    expect(blueprint.created).toBe(false);
    expect(blueprint.mcpServerId).toBe(mcp.id);
    expect(blueprint.card.configuration).not.toHaveProperty("defaultAccessPolicyIds");
    expect(blueprint.card.configuration.defaultSystemPrompt).toBe(K8S_READONLY_SYSTEM_PROMPT);

    const policy = await project.database().accessPolicyRecord.findUniqueOrThrow({
      where: { projectId_id: { projectId: project.projectId, id: blueprint.policyId } },
    });
    expect(policy.payload).toMatchObject({
      id: blueprint.policyId,
      name: K8S_READONLY_POLICY_NAME,
      status: "ACTIVE",
      serverRules: [
        {
          mcpServerId: mcp.id,
          defaultDecision: "DENY",
        },
      ],
    });

    // Re-running is idempotent
    await expect(
      seedAgentCatalogForExistingProjects(project.database()),
    ).resolves.toMatchObject({
      projects: 1,
      records: 0,
    });
  });

  it("migrates a legacy self-k8s-readonly policy and sre-k8s-readonly-codex card to k8s-readonly and k8s-ops", async () => {
    const project = createTestStore();
    const db = project.database();
    const garden = new AgentGardenStore(project.projectId, db);
    const now = new Date().toISOString();

    const legacyPolicyId = "11111111-1111-4111-8111-111111111111";
    await db.accessPolicyRecord.create({
      data: {
        projectId: project.projectId,
        id: legacyPolicyId,
        payload: {
          id: legacyPolicyId,
          name: LEGACY_K8S_READONLY_POLICY_NAME,
          status: "ACTIVE",
          serverRules: [
            {
              mcpServerId: LEGACY_K8S_READONLY_MCP_ID,
              defaultDecision: "DENY",
              tools: [{ toolName: "k8s_cluster_overview", decision: "ALLOW" }],
            },
          ],
          revision: 1,
          createdBy: "system:setup",
          createdAt: now,
          updatedAt: now,
        },
        createdAt: now,
        updatedAt: now,
      },
    });
    await db.agentCatalogRecord.create({
      data: {
        projectId: project.projectId,
        id: LEGACY_K8S_READONLY_CARD_ID,
        payload: {
          id: LEGACY_K8S_READONLY_CARD_ID,
          name: LEGACY_K8S_READONLY_CARD_ID,
          description: "Legacy card",
          source: "BUILT_IN",
          integrationType: "codex",
          platformLabel: "Codex",
          category: "Operations",
          owner: "TaskLattice Relay",
          tags: ["Kubernetes"],
          status: "READY",
          usageMode: "HYBRID",
          usageCapabilities: { interactive: true, canDelegate: false, acceptsDelegation: true },
          endpoint: null,
          agentCardUrl: null,
          a2a: null,
          authType: "none",
          authReference: "",
          internalNetworkOnly: true,
          configuration: { onboardingSource: "MANAGED_BLUEPRINT" },
          skills: [],
          specializationId: null,
          createdAt: now,
          updatedAt: now,
          lastDiscoveredAt: now,
          lastDiscoveryError: null,
        },
        createdAt: now,
        updatedAt: now,
      },
    });

    const mcp = await seedSelfHostedKubernetesMcp(project, { id: "self-hosted-k8s-new" });
    const blueprint = await ensureK8sReadonlyCodexBlueprint(db, project.projectId);
    expect(blueprint?.mcpServerId).toBe(mcp.id);
    expect(blueprint?.policyId).toBe(legacyPolicyId);
    expect(blueprint?.card.id).toBe(K8S_READONLY_CARD_ID);
    expect(blueprint?.card.name).toBe(K8S_READONLY_DISPLAY_NAME);
    await expect(garden.getAgent(LEGACY_K8S_READONLY_CARD_ID)).resolves.toBeUndefined();

    const migrated = await db.accessPolicyRecord.findUniqueOrThrow({
      where: { projectId_id: { projectId: project.projectId, id: legacyPolicyId } },
    });
    expect(migrated.payload).toMatchObject({
      name: K8S_READONLY_POLICY_NAME,
      revision: 2,
      serverRules: [
        {
          mcpServerId: mcp.id,
          defaultDecision: "DENY",
        },
      ],
    });
  });

  it("binds the project policy only at instance creation and skips disabled policies or writable MCP servers", async () => {
    const { store, service } = await configuredService();
    const mcp = await seedSelfHostedKubernetesMcp(store);

    const db = store.database();
    const blueprint = await ensureK8sReadonlyCodexBlueprint(db, store.projectId);
    if (!blueprint?.policyId) throw new Error("Missing inspector policy");
    const { policyId } = blueprint;
    const garden = new AgentGardenStore(store.projectId, db);
    const snapshot = async () => (await new AgentGardenService(garden, store).snapshot())
      .agents.find((card) => card.id === K8S_READONLY_CARD_ID);
    expect(await snapshot()).toMatchObject({
      id: K8S_READONLY_CARD_ID,
      name: K8S_READONLY_DISPLAY_NAME,
      status: "READY",
      configuration: {
        defaultInstanceName: K8S_READONLY_CARD_ID,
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

    // Respects admin-disabled policy
    await service.accessPolicies.update(policyId, { status: "DRAFT" }, "local-admin");
    const disabled = await snapshot();
    expect(disabled?.status).toBe("UNAVAILABLE");
    expect(disabled?.configuration).not.toHaveProperty("defaultAccessPolicyIds");
    await expect(deploy()).resolves.toBe(false);

    // Re-enable policy, but reject writable (readOnly: false) self-hosted MCP
    await service.accessPolicies.update(policyId, { status: "ACTIVE" }, "local-admin");
    await store.saveMcpServerDefinition({
      ...mcp,
      selfHosted: { ...mcp.selfHosted!, readOnly: false },
    });
    expect((await snapshot())?.status).toBe("UNAVAILABLE");

    // Restore readOnly: true and deploy
    await store.saveMcpServerDefinition(mcp);
    await expect(deploy()).resolves.toBe(true);
    const instance = await store.getByCreationIdempotencyKey("local-admin", K8S_READONLY_CARD_ID);
    expect(instance?.accessPolicyIds).toEqual([policyId]);
    expect(instance?.mcpServerIds).toEqual([blueprint.mcpServerId]);
    const updated = await ensureK8sReadonlyCodexBlueprint(db, store.projectId);
    expect(updated?.card.configuration.defaultModelRoutingId).toBe("routing-a");
    expect(updated?.card.configuration).not.toHaveProperty("defaultAccessPolicyIds");
  });

  it("auto-deploys sre-k8s-readonly-codex once a READY Model Routing exists and never respawns after deletion", async () => {
    const project = createTestStore();
    const db = project.database();
    const mcp = await seedSelfHostedKubernetesMcp(project);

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
        mcpServerIds: [mcp.id],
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
  });

  it("seeds Argo CD GitOps, Argo Workflows Operations, and Jupyter Data Analyst with policies, guardrails, skills, and persistence instructions", async () => {
    const project = createTestStore();
    const db = project.database();
    const now = new Date().toISOString();

    const makeTools = (names: readonly string[]): McpToolDefinition[] =>
      names.map((name) => ({
        name,
        description: `Tool ${name}`,
        inputSchema: { type: "object", properties: {} },
        discoveredAt: now,
      }));

    // 1. Self-hosted read-only Argo CD MCP
    const argocdTools = makeTools(ARGOCD_READONLY_ALLOWED_TOOLS);
    await project.saveMcpServerDefinition(mcpServerDefinitionSchema.parse({
      id: "mcp-argocd-1",
      litellmServerId: `mcp-argocd-1-${project.projectId}`,
      name: "argocd-mcp",
      alias: "argocd",
      category: "Operations",
      description: "Self-hosted read-only Argo CD MCP server.",
      hostingMode: "self_hosted",
      selfHosted: {
        presetId: "argocd",
        image: "ghcr.io/argoproj-labs/mcp-for-argocd:v0.9.1",
        port: 3000,
        mcpPath: "/mcp",
        readOnly: true,
        config: { argocdBaseUrl: "https://argocd.internal" },
        secretRefs: {},
        phase: "RUNNING",
        desiredReplicas: 1,
        readyReplicas: 1,
      },
      transport: "http",
      endpoint: `http://tali-mcp-argocd.${project.projectId}.svc.cluster.local:3000/mcp`,
      authType: "bearer_token",
      authReference: "k8s://tali/argocd-token#token",
      internalNetworkOnly: true,
      allowedTools: [],
      readOnlyTools: [],
      status: "HEALTHY",
      tools: argocdTools,
      lastDiscoveryAttemptAt: now,
      lastDiscoveredAt: now,
      lastDiscoveryError: null,
    }));
    await project.saveMcpDiscovery("mcp-argocd-1", {
      status: "HEALTHY",
      attemptedAt: now,
      discoveredAt: now,
      tools: argocdTools,
    });

    // 2. Self-hosted read-only Argo Workflows MCP
    const argowfTools = makeTools(ARGO_WORKFLOWS_READONLY_ALLOWED_TOOLS);
    await project.saveMcpServerDefinition(mcpServerDefinitionSchema.parse({
      id: "mcp-argowf-1",
      litellmServerId: `mcp-argowf-1-${project.projectId}`,
      name: "argo-workflows-mcp",
      alias: "argo_workflows",
      category: "Operations",
      description: "Self-hosted read-only Argo Workflows MCP server.",
      hostingMode: "self_hosted",
      selfHosted: {
        presetId: "argo-workflows",
        image: "ghcr.io/pipekit/mcp-for-argo-workflows:0.6.0",
        port: 8080,
        mcpPath: "/mcp",
        readOnly: true,
        config: {},
        secretRefs: {},
        phase: "RUNNING",
        desiredReplicas: 1,
        readyReplicas: 1,
      },
      transport: "http",
      endpoint: `http://tali-mcp-argowf.${project.projectId}.svc.cluster.local:8080/mcp`,
      authType: "none",
      authReference: "",
      internalNetworkOnly: true,
      allowedTools: [],
      readOnlyTools: [],
      status: "HEALTHY",
      tools: argowfTools,
      lastDiscoveryAttemptAt: now,
      lastDiscoveredAt: now,
      lastDiscoveryError: null,
    }));
    await project.saveMcpDiscovery("mcp-argowf-1", {
      status: "HEALTHY",
      attemptedAt: now,
      discoveredAt: now,
      tools: argowfTools,
    });

    // 3. Built-in Remote JupyterHub MCP
    const jupyterTools = makeTools(["list_notebooks", "read_cell", "insert_execute_code_cell"]);
    await project.saveMcpServerDefinition(mcpServerDefinitionSchema.parse({
      id: "mcp-jupyter-1",
      templateId: "org.jupyter/jupyterhub-mcp",
      litellmServerId: `mcp-jupyter-1-${project.projectId}`,
      name: "jupyterhub-mcp",
      alias: "jupyterhub",
      category: "Data & Analytics",
      description: "Remote JupyterHub MCP endpoint.",
      transport: "http",
      endpoint: "https://jupyterhub.internal/user/alice/mcp",
      authType: "bearer_token",
      authReference: "k8s://tali/jupyter-token#token",
      internalNetworkOnly: true,
      allowedTools: [],
      readOnlyTools: [],
      status: "HEALTHY",
      tools: jupyterTools,
      lastDiscoveryAttemptAt: now,
      lastDiscoveredAt: now,
      lastDiscoveryError: null,
    }));
    await project.saveMcpDiscovery("mcp-jupyter-1", {
      status: "HEALTHY",
      attemptedAt: now,
      discoveredAt: now,
      tools: jupyterTools,
    });

    const { resultsById, createdCount } = await ensureAllBuiltinSpecialistBlueprints(db, project.projectId);
    expect(createdCount).toBe(3);

    const garden = new AgentGardenStore(project.projectId, db);
    const snapshot = await new AgentGardenService(garden, project).snapshot();

    const argocdCard = snapshot.agents.find((agent) => agent.id === ARGOCD_READONLY_CARD_ID);
    const argowfCard = snapshot.agents.find((agent) => agent.id === ARGO_WORKFLOWS_READONLY_CARD_ID);
    const jupyterCard = snapshot.agents.find((agent) => agent.id === JUPYTER_ANALYST_CARD_ID);

    expect(argocdCard).toMatchObject({
      name: ARGOCD_READONLY_DISPLAY_NAME,
      status: "READY",
      configuration: {
        defaultInstanceName: ARGOCD_READONLY_CARD_ID,
        defaultPolicyId: "managed-runtime",
        defaultGuardrailIds: JSON.stringify(["guardrail-pii-secret-shield", "guardrail-readonly-prod-guard"]),
        defaultMcpServerIds: JSON.stringify(["mcp-argocd-1"]),
        defaultAccessPolicyIds: JSON.stringify([resultsById.get(ARGOCD_READONLY_CARD_ID)?.policyId]),
      },
    });
    expect(argocdCard?.configuration.defaultSystemPrompt).toContain("<role>");
    expect(argocdCard?.configuration.defaultSystemPrompt).toContain("<workflow>");
    expect(argocdCard?.configuration.defaultSystemPrompt).toContain("<persistence_and_memory>");
    expect(argocdCard?.configuration.defaultSystemPrompt).toContain("<guardrails>");
    expect(argocdCard?.configuration.defaultSystemPrompt).toContain("<output_contract>");

    expect(argowfCard).toMatchObject({
      name: ARGO_WORKFLOWS_READONLY_DISPLAY_NAME,
      status: "READY",
      configuration: {
        defaultInstanceName: ARGO_WORKFLOWS_READONLY_CARD_ID,
        defaultPolicyId: "managed-runtime",
        defaultGuardrailIds: JSON.stringify(["guardrail-pii-secret-shield", "guardrail-readonly-prod-guard"]),
        defaultMcpServerIds: JSON.stringify(["mcp-argowf-1"]),
        defaultAccessPolicyIds: JSON.stringify([resultsById.get(ARGO_WORKFLOWS_READONLY_CARD_ID)?.policyId]),
      },
    });

    expect(jupyterCard).toMatchObject({
      name: JUPYTER_ANALYST_DISPLAY_NAME,
      status: "READY",
      configuration: {
        defaultInstanceName: JUPYTER_ANALYST_CARD_ID,
        defaultPolicyId: "managed-runtime",
        defaultGuardrailIds: JSON.stringify(["guardrail-pii-secret-shield"]),
        defaultMcpServerIds: JSON.stringify(["mcp-jupyter-1"]),
        defaultAccessPolicyIds: JSON.stringify([resultsById.get(JUPYTER_ANALYST_CARD_ID)?.policyId]),
      },
    });

    const policies = await db.accessPolicyRecord.findMany({
      where: { projectId: project.projectId, deletedAt: null },
      select: { payload: true },
    });
    const policyNames = policies.map((row) => (row.payload as { name: string }).name);
    expect(policyNames).toEqual(expect.arrayContaining([
      ARGOCD_READONLY_POLICY_NAME,
      ARGO_WORKFLOWS_READONLY_POLICY_NAME,
      JUPYTER_ANALYST_POLICY_NAME,
    ]));
  });
});
