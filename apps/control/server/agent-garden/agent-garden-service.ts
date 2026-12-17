import { randomUUID } from "node:crypto";
import { kubernetesResourceName } from "@tali/contracts/resource-identity";
import {
  agentGardenEntrySchema,
  a2aAgentInstanceSchema,
  expertAgentRuntimeEnvelopeSchema,
  expertAgentVersionManifestSchema,
  expertAgentVersionSnapshotSchema,
  onboardAgentSchema,
  onboardContainerImageAgentSchema,
  projectAgentRuntimeInstanceSchema,
  type A2aAgentInstance,
  type AgentGardenEntry,
  type AgentGardenSnapshot,
  type OnboardAgentInput,
  type OnboardContainerImageAgentInput,
  type OnboardDifyWorkflowAgentInput,
  type OnboardExistingAgentInput,
  type ProjectAgentRuntimeInstance,
} from "@tali/contracts";
import { getControlConfig } from "../config/control-config";
import { Prisma } from "../generated/prisma/client";
import {
  createExpertAgentRuntimeClient,
  type ExpertAgentRuntimeClient,
} from "../kubernetes/expert-agent-runtime-client";
import {
  createManagedAgentRuntimeClient,
  managedAgentResourceName,
  type ManagedAgentRuntimeClient,
  type ManagedAgentRuntimeResult,
} from "../kubernetes/managed-agent-runtime-client";
import { ProjectStore } from "../projects/project-store";
import {
  deriveProjectRuntimeExpertAgentA2aToken,
  signProjectRuntimeExpertAgentToken,
} from "../runtime-bridge/project-runtime-bridge-token";
import { createSecretStore, type SecretStore } from "../secrets/secret-store";
import {
  HttpAgentDiscoveryClient,
  type AgentDiscoveryClient,
} from "./agent-discovery";
import { AgentGardenStore } from "./agent-garden-store";
import { builtInAgentCatalog } from "./built-in-agent-catalog";
import { databaseAgentCatalog } from "./database-agent-catalog";
import { configuredDemoAgent } from "./demo-agent-runtime";
import { difyBridgePaths, normalizeDifyApiBase, probeDifyApp } from "./dify-bridge";
import { ensureK8sReadonlyCodexBlueprint, k8sInspectorCreationDefaults } from "./k8s-readonly-codex-seed";

function safeError(error: unknown): string {
  return (
    error instanceof Error ? error.message : String(error)
  ).slice(0, 4_000);
}

function usageCapabilities(
  mode: AgentGardenEntry["usageMode"],
): AgentGardenEntry["usageCapabilities"] {
  return {
    interactive: mode !== "CALLABLE",
    canDelegate: false,
    acceptsDelegation: mode !== "INTERACTIVE",
  };
}

function developedSkillId(value: string, index: number): string {
  const slug = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120);
  return slug || `capability-${index + 1}`;
}

const CONTAINER_IMAGE_SOURCE = "CONTAINER_IMAGE";
const EXISTING_AGENT_SOURCE = "EXISTING_AGENT";
const DIFY_WORKFLOW_SOURCE = "DIFY_WORKFLOW";
const MANAGED_DISCOVERY_ATTEMPTS = 3;
const MANAGED_DISCOVERY_RETRY_DELAY_MS = 250;

function transientDiscoveryFailure(error: unknown): boolean {
  const message = safeError(error).toLowerCase();
  return error instanceof TypeError
    || message.includes("timeout")
    || message.includes("fetch failed")
    || /http (408|429|502|503|504)\b/.test(message);
}

function configurationList(value: string | undefined): string[] {
  if (!value) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed) || !parsed.every((item) => typeof item === "string")) {
    throw new Error("Stored Agent container command configuration is invalid.");
  }
  return parsed;
}

function containerInputFromAgent(
  agent: AgentGardenEntry,
): OnboardContainerImageAgentInput {
  return onboardContainerImageAgentSchema.parse({
    sourceType: "container-image",
    name: agent.name,
    description: agent.description,
    category: agent.category,
    owner: agent.owner,
    tags: agent.tags,
    usageMode: "CALLABLE",
    image:
      agent.configuration.imageDigest
      ?? agent.configuration.imageReference,
    containerPort: Number(agent.configuration.containerPort),
    agentCardPath: agent.configuration.agentCardPath,
    imagePullSecretName: agent.configuration.imagePullSecretName ?? "",
    command: configurationList(agent.configuration.command),
    args: configurationList(agent.configuration.args),
  });
}

function managedConfiguration(
  input: OnboardContainerImageAgentInput,
  instanceId: string,
  runtime?: ManagedAgentRuntimeResult,
  imageReference = input.image,
): Record<string, string> {
  return {
    onboardingSource: CONTAINER_IMAGE_SOURCE,
    managedInstanceId: instanceId,
    imageReference,
    containerPort: String(input.containerPort),
    agentCardPath: input.agentCardPath,
    imagePullSecretName: input.imagePullSecretName,
    command: JSON.stringify(input.command),
    args: JSON.stringify(input.args),
    ...(runtime
      ? {
          imageDigest: runtime.imageDigest,
          runtimeNamespace: runtime.namespace,
          deploymentName: runtime.deploymentName,
          podName: runtime.podName,
          serviceName: runtime.serviceName,
        }
      : {}),
  };
}

function appendLifecycleLog(
  logs: readonly string[] | undefined,
  message: string,
): string[] {
  return logs?.at(-1) === message ? [...logs] : [...(logs ?? []), message];
}

function managedInstance(
  agent: AgentGardenEntry,
  input: OnboardContainerImageAgentInput,
  instanceId: string,
  namespace: string,
  previous?: A2aAgentInstance,
  runtime?: ManagedAgentRuntimeResult,
  discovery?: {
    a2a: AgentGardenEntry["a2a"];
    endpoint: string;
    agentCardUrl: string;
    skills: AgentGardenEntry["skills"];
  },
  failure?: string,
  instanceName?: string,
): A2aAgentInstance {
  const now = new Date().toISOString();
  const resourceName = managedAgentResourceName(instanceId);
  const status = failure ? "FAILED" : discovery ? "READY" : "PROVISIONING";
  const lifecycleMessage = failure
    ? `Managed A2A Instance failed: ${failure}`
    : discovery
      ? `A2A Agent Card validated. Pod ${runtime?.podName ?? previous?.podName ?? resourceName} is ready.`
      : `Provisioning ${resourceName} in Project Main Space ${namespace}.`;
  return a2aAgentInstanceSchema.parse({
    id: instanceId,
    agentId: agent.id,
    kind: "A2A",
    name: instanceName?.trim() || previous?.name || agent.name,
    description: agent.description,
    runtime: "kubernetes",
    status,
    provisioningStage: discovery ? "READY" : runtime ? "ENDPOINT" : "POD",
    runtimeNamespace: namespace,
    deploymentName: runtime?.deploymentName ?? previous?.deploymentName ?? resourceName,
    serviceName: runtime?.serviceName ?? previous?.serviceName ?? resourceName,
    podName: runtime?.podName ?? previous?.podName ?? null,
    labelSelector: `app.kubernetes.io/instance=${resourceName}`,
    imageReference:
      agent.configuration.imageReference ?? previous?.imageReference ?? input.image,
    imageDigest: runtime?.imageDigest ?? previous?.imageDigest ?? null,
    endpoint: discovery?.endpoint ?? runtime?.endpoint ?? previous?.endpoint ?? null,
    agentCardUrl:
      discovery?.agentCardUrl
      ?? runtime?.agentCardUrl
      ?? previous?.agentCardUrl
      ?? null,
    a2a: discovery?.a2a ?? previous?.a2a ?? null,
    skills: discovery?.skills ?? previous?.skills ?? [],
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    logs: appendLifecycleLog(previous?.logs, lifecycleMessage),
    error: failure ?? null,
  });
}

function externalInstance(
  agent: AgentGardenEntry,
  instanceId: string,
  previous?: A2aAgentInstance,
  failure?: string,
  instanceName?: string,
): A2aAgentInstance {
  const now = new Date().toISOString();
  const ready = !failure
    && agent.status === "READY"
    && Boolean(agent.endpoint)
    && Boolean(agent.agentCardUrl)
    && Boolean(agent.a2a);
  return a2aAgentInstanceSchema.parse({
    id: instanceId,
    agentId: agent.id,
    kind: "A2A",
    name: instanceName?.trim() || previous?.name || agent.name,
    description: agent.description,
    runtime: "external",
    status: failure || !ready ? "FAILED" : "READY",
    provisioningStage: ready ? "READY" : "ENDPOINT",
    runtimeNamespace: null,
    deploymentName: null,
    serviceName: null,
    podName: null,
    labelSelector: null,
    imageReference: null,
    imageDigest: null,
    endpoint: agent.endpoint ?? previous?.endpoint ?? null,
    agentCardUrl: agent.agentCardUrl ?? previous?.agentCardUrl ?? null,
    a2a: agent.a2a ?? previous?.a2a ?? null,
    skills: agent.skills.length ? agent.skills : previous?.skills ?? [],
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    logs: appendLifecycleLog(
      previous?.logs,
      failure
        ? `External A2A Instance discovery failed: ${failure}`
        : "A2A Agent Card validated. The external runtime is available through the Project Runtime Bridge.",
    ),
    error: failure ?? null,
  });
}

export class AgentGardenService {
  constructor(
    readonly store = new AgentGardenStore(),
    readonly projects = new ProjectStore(
      store.projectId,
      store.database(),
    ),
    readonly discovery: AgentDiscoveryClient = new HttpAgentDiscoveryClient(),
    readonly secrets: SecretStore = createSecretStore(),
    readonly runtime: ManagedAgentRuntimeClient = createManagedAgentRuntimeClient(),
    readonly expertRuntime: ExpertAgentRuntimeClient = createExpertAgentRuntimeClient(),
    private readonly operationId?: string,
  ) {}

  private saveAgent(agent: AgentGardenEntry, ownerUserId?: string) {
    return this.store.saveAgent(agent, ownerUserId, this.operationId);
  }

  private saveManagedInstance(instance: A2aAgentInstance, ownerUserId?: string) {
    return this.store.saveManagedInstance(instance, ownerUserId, this.operationId);
  }

  async snapshot(ownerUserId?: string): Promise<AgentGardenSnapshot> {
    const inspector = await ensureK8sReadonlyCodexBlueprint(
      this.store.database(),
      this.store.projectId,
    );
    const [, managedInstances, developedInstances, developedAgents] = await Promise.all([
      this.store.ensureAgents(databaseAgentCatalog),
      this.store.listManagedInstances(ownerUserId),
      this.store.listProjectAgentInstances(ownerUserId),
      this.developedAgents(ownerUserId),
    ]);
    const persistedAgents = await this.store.listAgents(ownerUserId);
    const builtInIds = new Set(
      builtInAgentCatalog.map((agent) => agent.id),
    );
    const databaseIds = new Set(
      databaseAgentCatalog.map((agent) => agent.id),
    );
    const persistedById = new Map(
      persistedAgents.map((agent) => [agent.id, agent]),
    );
    return {
      agents: [
        ...builtInAgentCatalog,
        ...databaseAgentCatalog.map(
          (agent) => configuredDemoAgent(persistedById.get(agent.id) ?? agent),
        ),
        ...persistedAgents.filter(
          (agent) =>
            !builtInIds.has(agent.id) &&
            !databaseIds.has(agent.id) &&
            (agent.source !== "BUILT_IN" ||
              agent.configuration.onboardingSource === "MANAGED_BLUEPRINT"),
        ).map((agent) => k8sInspectorCreationDefaults(agent, inspector)),
        ...developedAgents,
      ],
      instances: [...managedInstances, ...developedInstances],
    };
  }

  private async developedAgents(_ownerUserId?: string): Promise<AgentGardenEntry[]> {
    const database = this.store.database();
    const agents = await database.expertAgentRecord.findMany({
      where: {
        projectId: this.store.projectId,
        deletedAt: null,
        latestReleasedVersionId: { not: null },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      include: {
        creator: { include: { user: { select: { displayName: true } } } },
        latestReleasedVersion: true,
        versions: {
          where: { gardenStatus: "PUBLISHED" },
          orderBy: { versionNumber: "desc" },
          include: {
            _count: {
              select: { runtimeInstances: { where: { deletedAt: null } } },
            },
          },
        },
      },
    });

    return agents.flatMap((agent) => {
      const latest = agent.latestReleasedVersion;
      if (!latest || latest.gardenStatus !== "PUBLISHED" || !agent.versions.length) return [];
      const product = expertAgentVersionSnapshotSchema.parse(latest.snapshot).product;
      return agentGardenEntrySchema.parse({
        id: agent.id,
        name: agent.name,
        description: agent.description,
        source: "PROJECT_DEVELOPED",
        integrationType: "a2a",
        platformLabel: "A2A Agent",
        category: "Developed Agent",
        owner: agent.creator.user.displayName,
        tags: ["A2A", "Developed", agent.executionMode],
        status: "READY",
        usageMode: "CALLABLE",
        usageCapabilities: {
          interactive: false,
          canDelegate: false,
          acceptsDelegation: true,
        },
        endpoint: null,
        agentCardUrl: null,
        a2a: null,
        authType: "none",
        authReference: "",
        internalNetworkOnly: true,
        distribution: {
          type: "VERSION_BUNDLE",
          agentId: agent.id,
          defaultVersionId: latest.id,
          versions: agent.versions.map((version) => ({
            id: version.id,
            versionNumber: version.versionNumber,
            contentDigest: version.contentDigest,
            manifestDigest: version.manifestDigest,
            artifactSetDigest: version.artifactSetDigest,
            publishedAt: version.publishedAt.toISOString(),
            instanceCount: version._count.runtimeInstances,
          })),
        },
        configuration: {
          lifecycle: "PUBLISHED",
          currentVersion: `v${latest.versionNumber}`,
          executionMode: agent.executionMode,
        },
        skills: product.capabilities.map((capability, index) => ({
          id: developedSkillId(capability, index),
          name: capability,
          description: "Declared by the Agent product contract.",
          tags: [],
        })),
        specializationId: null,
        createdAt: agent.createdAt.toISOString(),
        updatedAt: agent.updatedAt.toISOString(),
        lastDiscoveredAt: null,
        lastDiscoveryError: null,
      });
    });
  }

  private async instantiateDevelopedAgent(
    gardenAgent: AgentGardenEntry,
    ownerUserId: string,
    requestedVersionId?: string,
    instanceName?: string,
  ): Promise<ProjectAgentRuntimeInstance> {
    const bundle = gardenAgent.distribution;
    if (!bundle || bundle.type !== "VERSION_BUNDLE") {
      throw new Error("The Agent Garden entry has no releasable Version bundle.");
    }
    const versionId = requestedVersionId ?? bundle.defaultVersionId;
    if (!bundle.versions.some((version) => version.id === versionId)) {
      throw new Error("The selected Version is not published in Agent Garden.");
    }
    const database = this.store.database();
    const [version, target, project, creator] = await Promise.all([
      database.expertAgentVersionRecord.findFirst({
        where: {
          projectId: this.store.projectId,
          id: versionId,
          agentId: bundle.agentId,
          gardenStatus: "PUBLISHED",
          agent: { deletedAt: null },
        },
        include: { agent: true },
      }),
      this.requireRuntimeTarget(),
      database.project.findUnique({
        where: { id: this.store.projectId },
        select: { name: true },
      }),
      database.user.findUnique({
        where: { id: ownerUserId },
        select: { id: true, displayName: true, username: true },
      }),
    ]);
    if (!version || !project || !creator) {
      throw new Error("The selected Agent Version cannot be materialized.");
    }

    const snapshot = expertAgentVersionSnapshotSchema.parse(version.snapshot);
    const manifest = expertAgentVersionManifestSchema.parse(version.manifest);
    const envelope = expertAgentRuntimeEnvelopeSchema.parse({
      versionId: version.id,
      versionNumber: version.versionNumber,
      contentDigest: version.contentDigest,
      snapshot,
      manifest,
    });
    const instanceId = kubernetesResourceName("instance", this.operationId ?? randomUUID());
    const now = new Date().toISOString();
    const createdBy = {
      id: creator.id,
      displayName: creator.displayName,
      username: creator.username ?? creator.displayName,
    };
    const base = projectAgentRuntimeInstanceSchema.parse({
      id: instanceId,
      agentId: version.agentId,
      developedAgentId: version.agentId,
      versionId: version.id,
      versionNumber: version.versionNumber,
      contentDigest: version.contentDigest,
      kind: "PROJECT_AGENT",
      name: instanceName?.trim() || snapshot.product.name,
      description: snapshot.product.purpose,
      runtime: "kubernetes",
      status: "PROVISIONING",
      provisioningStage: "RUNTIME",
      runtimeNamespace: target.namespace,
      deploymentName: null,
      serviceName: null,
      podName: null,
      labelSelector: null,
      imageReference: null,
      imageDigest: null,
      endpoint: null,
      agentCardUrl: null,
      a2a: null,
      skills: gardenAgent.skills,
      createdBy,
      createdAt: now,
      updatedAt: now,
      logs: [`Creating Instance from v${version.versionNumber}.`],
      error: null,
    });
    const payload = (value: ProjectAgentRuntimeInstance): Prisma.InputJsonValue => {
      const { createdBy: _createdBy, ...stored } = value;
      return JSON.parse(JSON.stringify(stored)) as Prisma.InputJsonValue;
    };
    const existing = await database.agentRecord.findUnique({ where: { projectId_id: { projectId: this.store.projectId, id: instanceId } } });
    if (existing && (existing.payload as Record<string, unknown>).status === "READY") {
      return projectAgentRuntimeInstanceSchema.parse({ ...existing.payload as object, createdBy });
    }
    await database.agentRecord.upsert({
      where: { projectId_id: { projectId: this.store.projectId, id: instanceId } }, update: {},
      create: {
        projectId: this.store.projectId,
        id: instanceId,
        kind: "PROJECT_AGENT",
        developedAgentId: version.agentId,
        agentVersionId: version.id,
        ownerUserId,
        createdByUserId: ownerUserId,
        payload: payload(base),
        createdAt: new Date(now),
        updatedAt: new Date(now),
      },
    });

    const identity = {
      projectId: this.store.projectId,
      namespace: target.namespace,
      agentId: version.agentId,
      versionId: version.id,
      contentDigest: version.contentDigest,
    };
    try {
      const secret = getControlConfig().auth.secret;
      const runtime = await this.expertRuntime.activate({
        projectId: this.store.projectId,
        projectName: project.name,
        namespace: target.namespace,
        instanceId,
        agentId: version.agentId,
        agentName: snapshot.product.name,
        envelope,
        runtimeToken: signProjectRuntimeExpertAgentToken({
          ...identity,
          expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1_000).toISOString(),
        }, secret),
        a2aBearerToken: deriveProjectRuntimeExpertAgentA2aToken(identity, secret),
      });
      const endpointRoot = runtime.endpoint.replace(/\/a2a\/?$/, "");
      const ready = projectAgentRuntimeInstanceSchema.parse({
        ...base,
        status: "READY",
        provisioningStage: "READY",
        deploymentName: runtime.resourceName,
        serviceName: runtime.resourceName,
        labelSelector: `app.kubernetes.io/instance=${runtime.resourceName}`,
        endpoint: runtime.endpoint,
        agentCardUrl: `${endpointRoot}/.well-known/agent-card.json`,
        a2a: {
          protocolBinding: "JSONRPC",
          protocolVersion: "1.0",
          tenant: this.store.projectId,
          streaming: false,
          pushNotifications: false,
          extendedAgentCard: false,
          defaultInputModes: ["text/plain", "application/json"],
          defaultOutputModes: ["text/plain", "application/json"],
        },
        updatedAt: new Date().toISOString(),
        logs: [...base.logs, `Instance is ready on v${version.versionNumber}.`],
      });
      await database.agentRecord.update({
        where: { projectId_id: { projectId: this.store.projectId, id: instanceId } },
        data: { payload: payload(ready) },
      });
      return ready;
    } catch (error) {
      const failed = projectAgentRuntimeInstanceSchema.parse({
        ...base,
        status: "FAILED",
        updatedAt: new Date().toISOString(),
        logs: [...base.logs, "Instance creation failed."],
        error: safeError(error),
      });
      await database.agentRecord.update({
        where: { projectId_id: { projectId: this.store.projectId, id: instanceId } },
        data: { payload: payload(failed) },
      });
      return failed;
    }
  }

  private async onboardExisting(
    input: OnboardExistingAgentInput,
    ownerUserId?: string,
  ): Promise<AgentGardenEntry> {
    const now = new Date().toISOString();
    const agent = agentGardenEntrySchema.parse({
      id: this.operationId ?? randomUUID(),
      name: input.name,
      description: input.description,
      source: "PROJECT_REGISTERED",
      integrationType: "a2a",
      platformLabel: "A2A Standard",
      category: input.category,
      owner: input.owner,
      tags: input.tags,
      status: "UNCHECKED",
      usageMode: "CALLABLE",
      usageCapabilities: usageCapabilities("CALLABLE"),
      endpoint: null,
      agentCardUrl: input.agentCardUrl,
      a2a: null,
      authType: input.authType,
      authReference: input.authReference,
      internalNetworkOnly: input.internalNetworkOnly,
      configuration: { onboardingSource: EXISTING_AGENT_SOURCE },
      skills: [],
      specializationId: null,
      createdAt: now,
      updatedAt: now,
      lastDiscoveredAt: null,
      lastDiscoveryError: null,
    });
    await this.saveAgent(agent, ownerUserId);
    return this.discover(agent.id, ownerUserId);
  }

  private async onboardDifyWorkflow(
    input: OnboardDifyWorkflowAgentInput,
    ownerUserId?: string,
  ): Promise<AgentGardenEntry> {
    const now = new Date().toISOString();
    const id = this.operationId ?? randomUUID();
    const authReference = input.apiKey
      ? await this.secrets.put(this.store.projectId, `dify-agent-${id}`, input.apiKey)
      : input.authReference;
    const normalizedBase = normalizeDifyApiBase(input.difyBaseUrl);
    const agent = agentGardenEntrySchema.parse({
      id,
      name: input.name,
      description: input.description,
      source: "PROJECT_REGISTERED",
      integrationType: "a2a",
      platformLabel: input.appMode === "chatflow" ? "Dify Chatflow" : "Dify Workflow",
      category: input.category,
      owner: input.owner,
      tags: input.tags,
      status: "UNCHECKED",
      usageMode: "CALLABLE",
      usageCapabilities: usageCapabilities("CALLABLE"),
      endpoint: null,
      agentCardUrl: null,
      a2a: null,
      authType: "bearer_token",
      authReference,
      internalNetworkOnly: input.internalNetworkOnly,
      configuration: {
        onboardingSource: DIFY_WORKFLOW_SOURCE,
        difyBaseUrl: normalizedBase,
        difyAppMode: input.appMode,
        difyInputKey: input.inputKey,
        ...(input.outputKey ? { difyOutputKey: input.outputKey } : {}),
      },
      skills: [],
      specializationId: null,
      createdAt: now,
      updatedAt: now,
      lastDiscoveredAt: null,
      lastDiscoveryError: null,
    });
    await this.saveAgent(agent, ownerUserId);
    return this.discover(agent.id, ownerUserId);
  }

  async instantiate(
    id: string,
    ownerUserId?: string,
    versionId?: string,
    instanceName?: string,
  ): Promise<A2aAgentInstance | ProjectAgentRuntimeInstance> {
    if (!ownerUserId) {
      throw new Error("An owner user is required when creating an A2A Instance.");
    }
    const agent = await this.requireCallableAgent(id);
    if (agent.status !== "READY") {
      throw new Error("Only a READY Agent can be instantiated.");
    }
    if (!agent.usageCapabilities.acceptsDelegation) {
      throw new Error("This Agent does not accept delegated tasks.");
    }
    if (agent.source === "PROJECT_DEVELOPED") {
      return this.instantiateDevelopedAgent(agent, ownerUserId, versionId, instanceName);
    }
    if (!agent.endpoint || !agent.agentCardUrl || !agent.a2a) {
      throw new Error("A validated A2A Agent Card is required before creating an Instance.");
    }
    const managedCatalogAgent = agent.configuration.onboardingSource === CONTAINER_IMAGE_SOURCE;
    const existing = await this.store.getManagedInstanceForAgent(agent.id);
    if (existing && (!managedCatalogAgent ||
      (existing.runtime === "kubernetes" && existing.status === "READY"))) return existing;
    if (managedCatalogAgent) {
      return this.instantiateManagedAgent(agent, ownerUserId, existing, instanceName);
    }
    if (existing) return existing;
    return this.saveManagedInstance(
      externalInstance(agent, this.operationId ?? randomUUID(), undefined, undefined, instanceName),
      ownerUserId,
    );
  }

  async onboard(
    rawInput: OnboardAgentInput,
    ownerUserId?: string,
  ): Promise<AgentGardenEntry> {
    const input = onboardAgentSchema.parse(rawInput);
    if (input.sourceType === "git-repository") {
      throw new Error(
        "Git Repository onboarding is not enabled yet. Build and publish the repository as an OCI image, then use Container Image onboarding.",
      );
    }
    if (input.sourceType === "existing-agent") {
      return this.onboardExisting(input, ownerUserId);
    }
    if (input.sourceType === "dify-workflow") {
      return this.onboardDifyWorkflow(input, ownerUserId);
    }

    const now = new Date().toISOString();
    const instanceId = kubernetesResourceName("instance", this.operationId ?? randomUUID());
    const agent = agentGardenEntrySchema.parse({
      id: this.operationId ?? randomUUID(),
      name: input.name,
      description: input.description,
      source: "PROJECT_REGISTERED",
      integrationType: "a2a",
      platformLabel: "A2A Container",
      category: input.category,
      owner: input.owner,
      tags: input.tags,
      status: "UNCHECKED",
      usageMode: "CALLABLE",
      usageCapabilities: usageCapabilities("CALLABLE"),
      endpoint: null,
      agentCardUrl: null,
      a2a: null,
      authType: "none",
      authReference: "",
      internalNetworkOnly: true,
      configuration: managedConfiguration(input, instanceId),
      skills: [],
      specializationId: null,
      createdAt: now,
      updatedAt: now,
      lastDiscoveredAt: null,
      lastDiscoveryError: null,
    });
    await this.saveAgent(agent, ownerUserId);
    return this.discover(agent.id);
  }

  async discover(
    id: string,
    ownerUserId?: string,
  ): Promise<AgentGardenEntry> {
    const current = await this.requireProjectRegisteredAgent(id);
    let checking = await this.saveAgent({
      ...current,
      status: "UNCHECKED",
      updatedAt: new Date().toISOString(),
      lastDiscoveryError: null,
    });
    let runtimeInstance: A2aAgentInstance | undefined;
    let runtimeResult: ManagedAgentRuntimeResult | undefined;
    try {
      if (checking.configuration.onboardingSource === CONTAINER_IMAGE_SOURCE) {
        const input = containerInputFromAgent(checking);
        const target = await this.requireRuntimeTarget();
        const previous = await this.store.getManagedInstanceForAgent(checking.id);
        const configuredId = checking.configuration.managedInstanceId;
        const retired = configuredId && !previous
          ? await this.store.getManagedInstance(configuredId, true) : undefined;
        const instanceId = previous?.id ?? (retired ? undefined : configuredId)
          ?? kubernetesResourceName("instance", this.operationId ?? randomUUID());
        if (checking.configuration.managedInstanceId !== instanceId) {
          checking = await this.saveAgent({
            ...checking,
            configuration: managedConfiguration(
              input,
              instanceId,
              undefined,
              checking.configuration.imageReference ?? input.image,
            ),
            updatedAt: new Date().toISOString(),
          });
        }
        const ownerUserId = await this.store.ownerUserId(checking.id);
        if (!ownerUserId) {
          throw new Error("Managed A2A Instance ownership could not be resolved.");
        }
        runtimeInstance = managedInstance(
          checking,
          input,
          instanceId,
          target.namespace,
          previous,
        );
        await this.saveManagedInstance(runtimeInstance, ownerUserId);
        const runtime = await this.runtime.onboard({
          ...input,
          agentId: checking.id,
          instanceId,
          namespace: target.namespace,
          projectId: this.store.projectId,
          assertActive: () => this.store.assertManagedInstanceActive(instanceId, this.operationId),
        });
        runtimeResult = runtime;
        runtimeInstance = managedInstance(
          checking,
          input,
          instanceId,
          target.namespace,
          runtimeInstance,
          runtime,
        );
        await this.saveManagedInstance(runtimeInstance);
        checking = await this.saveAgent({
          ...checking,
          endpoint: runtime.endpoint,
          agentCardUrl: runtime.agentCardUrl,
          configuration: managedConfiguration(
            input,
            instanceId,
            runtime,
            checking.configuration.imageReference ?? input.image,
          ),
          updatedAt: new Date().toISOString(),
        });
      }
      const credential = checking.authReference
        ? await this.secrets.get(checking.authReference)
        : undefined;
      if (checking.configuration.onboardingSource === DIFY_WORKFLOW_SOURCE) {
        const difyBaseUrl = checking.configuration.difyBaseUrl;
        if (!difyBaseUrl) throw new Error("Dify API base URL is missing.");
        if (!credential) throw new Error("Dify App API Key secret could not be resolved.");
        const probe = await probeDifyApp({ baseUrl: difyBaseUrl, apiKey: credential });
        if (!probe.ok) {
          throw new Error(probe.error ?? "Dify probe failed.");
        }
        const mode = checking.configuration.difyAppMode === "chatflow" ? "chatflow" : "workflow";
        const server = getControlConfig().server;
        const baseOrigin = (server.internal_url ?? server.public_urls[0] ?? "http://localhost:38080").replace(/\/+$/, "");
        const paths = difyBridgePaths(this.store.projectId, checking.id);
        const endpoint = `${baseOrigin}${paths.a2aPath}`;
        const agentCardUrl = `${baseOrigin}${paths.agentCardPath}`;
        const detectedInputKey = checking.configuration.difyInputKey || probe.inputKeys[0] || "query";
        const skills = [
          {
            id: `dify-${mode}`,
            name: probe.appName ?? checking.name,
            description: probe.description ?? checking.description,
            tags: ["dify", mode, ...probe.inputKeys.slice(0, 4)],
          },
        ];
        const ready = await this.saveAgent({
          ...checking,
          endpoint,
          agentCardUrl,
          a2a: {
            protocolBinding: "JSONRPC",
            protocolVersion: "1.0",
            tenant: this.store.projectId,
            streaming: false,
            pushNotifications: false,
            extendedAgentCard: false,
            defaultInputModes: ["text/plain"],
            defaultOutputModes: ["text/plain", "application/json"],
          },
          configuration: {
            ...checking.configuration,
            difyInputKey: detectedInputKey,
          },
          skills,
          status: "READY",
          updatedAt: new Date().toISOString(),
          lastDiscoveredAt: new Date().toISOString(),
          lastDiscoveryError: null,
        });
        const previous = await this.store.getManagedInstanceForAgent(ready.id);
        if (previous || ownerUserId) {
          await this.saveManagedInstance(
            externalInstance(ready, previous?.id ?? this.operationId ?? randomUUID(), previous),
            previous ? undefined : ownerUserId,
          );
        }
        return ready;
      }
      const result = runtimeResult
        ? await this.discoverManagedAgent(checking, credential)
        : await this.discovery.discover(checking, credential);
      const ready = await this.saveAgent({
        ...checking,
        endpoint: result.endpoint,
        agentCardUrl: result.agentCardUrl,
        a2a: result.a2a,
        skills: result.skills,
        status: "READY",
        updatedAt: new Date().toISOString(),
        lastDiscoveredAt: new Date().toISOString(),
        lastDiscoveryError: null,
      });
      if (runtimeInstance) {
        const input = containerInputFromAgent(ready);
        const target = await this.requireRuntimeTarget();
        const instanceId = ready.configuration.managedInstanceId;
        if (!instanceId) {
          throw new Error("Managed A2A Instance identifier was not persisted.");
        }
        await this.saveManagedInstance(managedInstance(
          ready,
          input,
          instanceId,
          target.namespace,
          runtimeInstance,
          runtimeResult,
          result,
        ));
      } else if (checking.configuration.onboardingSource === EXISTING_AGENT_SOURCE) {
        const previous = await this.store.getManagedInstanceForAgent(ready.id);
        if (previous || ownerUserId) {
          await this.saveManagedInstance(
            externalInstance(ready, previous?.id ?? this.operationId ?? randomUUID(), previous),
            previous ? undefined : ownerUserId,
          );
        }
      }
      return ready;
    } catch (error) {
      const message = safeError(error);
      if (runtimeInstance) {
        const input = containerInputFromAgent(checking);
        if (!runtimeInstance.runtimeNamespace) {
          throw new Error("Managed A2A Instance Runtime Namespace is missing.");
        }
        await this.saveManagedInstance(managedInstance(
          checking,
          input,
          runtimeInstance.id,
          runtimeInstance.runtimeNamespace,
          runtimeInstance,
          undefined,
          undefined,
          message,
        ));
      } else if (
        checking.configuration.onboardingSource === EXISTING_AGENT_SOURCE
        || checking.configuration.onboardingSource === DIFY_WORKFLOW_SOURCE
      ) {
        const previous = await this.store.getManagedInstanceForAgent(checking.id);
        if (previous) {
          await this.saveManagedInstance(
            externalInstance(checking, previous.id, previous, message),
          );
        }
      }
      return this.saveAgent({
        ...checking,
        status: "UNAVAILABLE",
        updatedAt: new Date().toISOString(),
        lastDiscoveryError: message,
      });
    }
  }

  async remove(id: string): Promise<boolean> {
    const agent = await this.store.getAgent(id, true);
    if (!agent) return false;
    if (agent.source !== "PROJECT_REGISTERED") {
      throw new Error("Built-in Agents are managed by TaskLattice Relay.");
    }
    const instances = await this.store.managedInstancesForCleanup(agent.id);
    for (const instance of instances) await this.removeInstance(instance.id);
    if (!instances.length && agent.configuration.onboardingSource === CONTAINER_IMAGE_SOURCE) {
      // Legacy registrations can have runtime metadata only on the definition.
      const target = await this.store.database().projectRuntimeTarget.findUnique({
        where: { projectId: this.store.projectId }, select: { namespace: true },
      });
      const instanceId = agent.configuration.managedInstanceId;
      if (!target || !instanceId) throw new Error("Managed A2A Instance metadata is missing. Reconcile the Agent before removal.");
      await this.runtime.remove({
        agentId: agent.id, instanceId, namespace: target.namespace, projectId: this.store.projectId,
      });
    }
    return this.store.deleteAgent(id);
  }

  async removeInstance(id: string): Promise<boolean> {
    const instance = await this.store.getManagedInstance(id, true);
    if (!instance) {
      const database = this.store.database();
      const projectAgent = await database.agentRecord.findFirst({
        where: {
          projectId: this.store.projectId,
          id,
          kind: "PROJECT_AGENT",
        },
        select: { payload: true },
      });
      if (!projectAgent) return false;
      const stored = projectAgent.payload as Record<string, unknown>;
      if (typeof stored.deletionCompletedAt === "string") return false;
      const namespace = typeof stored.runtimeNamespace === "string"
        ? stored.runtimeNamespace
        : null;
      if (namespace) {
        await this.expertRuntime.deactivate({ namespace, instanceId: id });
      }
      const removedAt = new Date();
      const logs = Array.isArray(stored.logs)
        ? stored.logs.filter((item): item is string => typeof item === "string")
        : [];
      const removed = await database.agentRecord.updateMany({
        where: {
          projectId: this.store.projectId,
          id,
          kind: "PROJECT_AGENT",
        },
        data: {
          deletedAt: removedAt,
          updatedAt: removedAt,
          payload: {
            ...stored,
            status: "DESTROYING",
            deletionCompletedAt: removedAt.toISOString(),
            updatedAt: removedAt.toISOString(),
            logs: [...logs, "Instance runtime removed."].slice(-100),
          } as Prisma.InputJsonValue,
        },
      });
      return removed.count === 1;
    }
    if (instance.deletionCompletedAt) return false;
    if (instance.runtime !== "external") {
      if (!instance.runtimeNamespace) {
        throw new Error("Managed A2A Instance Runtime Namespace is missing.");
      }
      await this.runtime.remove({
        agentId: instance.agentId,
        instanceId: instance.id,
        namespace: instance.runtimeNamespace,
        projectId: this.store.projectId,
      });
    }
    await this.store.completeManagedInstanceDeletion(instance);
    return true;
  }

  private async instantiateManagedAgent(
    agent: AgentGardenEntry,
    ownerUserId: string,
    previous?: A2aAgentInstance,
    instanceName?: string,
  ): Promise<A2aAgentInstance> {
    const input = containerInputFromAgent(agent);
    const target = await this.requireRuntimeTarget();
    const instanceId = previous?.id ?? kubernetesResourceName("instance", this.operationId ?? randomUUID());
    let instance = managedInstance(
      agent,
      input,
      instanceId,
      target.namespace,
      previous,
      undefined,
      undefined,
      undefined,
      instanceName,
    );
    await this.saveManagedInstance(
      instance,
      previous ? undefined : ownerUserId,
    );
    try {
      const runtime = await this.runtime.onboard({
        ...input,
        ...(agent.source === "BUILT_IN" ? {
          imagePullPolicy: getControlConfig().demo_agents.imagePullPolicy,
          imagePullSecrets: getControlConfig().demo_agents.imagePullSecrets,
          prepareImagePull: true,
        } : {}),
        assertActive: () => this.store.assertManagedInstanceActive(instanceId, this.operationId),
        agentId: agent.id,
        instanceId,
        namespace: target.namespace,
        projectId: this.store.projectId,
      });
      instance = managedInstance(
        agent,
        input,
        instanceId,
        target.namespace,
        instance,
        runtime,
      );
      await this.saveManagedInstance(instance);
      const discovery = await this.discoverManagedAgent({
        ...agent,
        endpoint: runtime.endpoint,
        agentCardUrl: runtime.agentCardUrl,
      });
      if (agent.source === "PROJECT_REGISTERED") {
        await this.saveAgent({
          ...agent,
          endpoint: discovery.endpoint,
          agentCardUrl: discovery.agentCardUrl,
          a2a: discovery.a2a,
          skills: discovery.skills,
          configuration: managedConfiguration(
            input, instanceId, runtime, agent.configuration.imageReference ?? input.image,
          ),
          updatedAt: new Date().toISOString(),
          lastDiscoveredAt: new Date().toISOString(),
          lastDiscoveryError: null,
        });
      }
      return this.saveManagedInstance(managedInstance(
        agent,
        input,
        instanceId,
        target.namespace,
        instance,
        runtime,
        discovery,
      ));
    } catch (error) {
      return this.saveManagedInstance(managedInstance(
        agent,
        input,
        instanceId,
        target.namespace,
        instance,
        undefined,
        undefined,
        safeError(error),
      ));
    }
  }

  async saveManagedAgentCard(
    input: {
      id?: string | undefined;
      name: string;
      description: string;
      agentPlatform: "hermes" | "openclaw" | "codex" | "claude";
      servingMode: "interactive" | "service" | "hybrid";
      category?: string | undefined;
      owner?: string | undefined;
      tags?: string[] | undefined;
      icon?: string | undefined;
      specializationId?: string | null | undefined;
      systemPrompt?: string | undefined;
      skillIds?: string[] | undefined;
      mcpServerIds?: string[] | undefined;
      knowledgeSourceIds?: string[] | undefined;
      accessPolicyIds?: string[] | undefined;
      policyId?: string | null | undefined;
      guardrailIds?: string[] | undefined;
      modelRoutingId?: string | null | undefined;
      durableMemoryId?: string | null | undefined;
      evaluationSuiteId?: string | null | undefined;
      budget?: Record<string, unknown> | null | undefined;
    },
    ownerUserId?: string,
  ): Promise<AgentGardenEntry> {
    const platformLabelMap: Record<string, string> = {
      codex: "Codex",
      claude: "Claude Code",
      hermes: "Hermes",
      openclaw: "OpenClaw",
    };
    const now = new Date().toISOString();
    const slugBase = (input.id?.trim() || input.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
    const id = slugBase || `${input.agentPlatform}-agent-${randomUUID().slice(0, 6)}`;
    const existing = await this.store.getAgent(id);
    if (existing && existing.source === "BUILT_IN") {
      throw new Error("Built-in Agent Cards cannot be overwritten. Choose a distinct Card name.");
    }
    const isServiceCapable = input.servingMode === "hybrid" || input.servingMode === "service";
    const usageMode: AgentGardenEntry["usageMode"] =
      input.servingMode === "hybrid"
        ? "HYBRID"
        : input.servingMode === "service"
          ? "CALLABLE"
          : "INTERACTIVE";

    const skillIds = (input.skillIds ?? []).filter(Boolean);
    const mcpServerIds = (input.mcpServerIds ?? []).filter(Boolean);
    const knowledgeSourceIds = (input.knowledgeSourceIds ?? []).filter(Boolean);
    const accessPolicyIds = (input.accessPolicyIds ?? []).filter(Boolean);
    const guardrailIds = (input.guardrailIds ?? []).filter(Boolean);
    const configuredSkills = skillIds.map((skillId) => ({
      id: skillId,
      name: skillId
        .split(/[-_]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" "),
      description: `Bound ${platformLabelMap[input.agentPlatform] ?? input.agentPlatform} skill (${skillId}).`,
      tags: [input.agentPlatform, input.servingMode, skillId],
    }));

    const inferredIcon =
      input.icon?.trim()
      || (/[k8s|kubernetes]/i.test(`${input.name} ${input.description} ${(input.tags ?? []).join(" ")}`)
        ? "k8s-iac"
        : "");

    const existingSourceInstanceId = existing?.configuration.sourceInstanceId;
    const existingSourceInstanceName = existing?.configuration.sourceInstanceName;

    const entry = agentGardenEntrySchema.parse({
      id,
      name: input.name.trim(),
      description: input.description.trim(),
      source: "PROJECT_REGISTERED",
      integrationType: input.agentPlatform,
      platformLabel: platformLabelMap[input.agentPlatform] ?? input.agentPlatform,
      category: input.category?.trim() || "Developer Tools",
      owner: input.owner?.trim() || existing?.owner || "Agent Developer",
      tags: (
        input.tags?.length
          ? input.tags
          : [platformLabelMap[input.agentPlatform] ?? input.agentPlatform, usageMode]
      ).slice(0, 32),
      status: "READY",
      usageMode,
      usageCapabilities: {
        interactive: input.servingMode !== "service",
        canDelegate: input.agentPlatform === "hermes",
        acceptsDelegation: isServiceCapable,
      },
      endpoint: existing?.endpoint ?? null,
      agentCardUrl: existing?.agentCardUrl ?? null,
      a2a: isServiceCapable
        ? {
            protocolBinding: "JSONRPC" as const,
            protocolVersion: "1.0" as const,
            tenant: null,
            streaming: true,
            pushNotifications: false,
            extendedAgentCard: false,
            defaultInputModes: ["text/plain"],
            defaultOutputModes: ["text/plain"],
          }
        : null,
      authType: "none",
      authReference: "",
      internalNetworkOnly: true,
      distribution: null,
      configuration: {
        onboardingSource: "MANAGED_BLUEPRINT",
        ...(existingSourceInstanceId ? { sourceInstanceId: existingSourceInstanceId } : {}),
        ...(existingSourceInstanceName ? { sourceInstanceName: existingSourceInstanceName } : {}),
        servingMode: input.servingMode,
        ...(inferredIcon ? { icon: inferredIcon } : {}),
        ...(input.systemPrompt?.trim() ? { defaultSystemPrompt: input.systemPrompt.trim() } : {}),
        ...(skillIds.length ? { defaultSkillIds: JSON.stringify(skillIds) } : {}),
        ...(mcpServerIds.length ? { defaultMcpServerIds: JSON.stringify(mcpServerIds) } : {}),
        ...(knowledgeSourceIds.length ? { defaultKnowledgeSourceIds: JSON.stringify(knowledgeSourceIds) } : {}),
        ...(accessPolicyIds.length ? { defaultAccessPolicyIds: JSON.stringify(accessPolicyIds) } : {}),
        ...(input.policyId ? { defaultPolicyId: input.policyId } : {}),
        ...(guardrailIds.length ? { defaultGuardrailIds: JSON.stringify(guardrailIds) } : {}),
        ...(input.modelRoutingId ? { defaultModelRoutingId: input.modelRoutingId } : {}),
        ...(input.durableMemoryId ? { defaultDurableMemoryId: input.durableMemoryId } : {}),
        ...(input.evaluationSuiteId ? { evaluationSuiteId: input.evaluationSuiteId } : {}),
        ...(input.budget ? { defaultBudget: JSON.stringify(input.budget) } : {}),
      },
      skills: configuredSkills,
      specializationId: input.specializationId?.trim() || null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastDiscoveredAt: isServiceCapable ? now : null,
      lastDiscoveryError: null,
    });

    return this.saveAgent(entry, ownerUserId);
  }

  async publishManagedInstanceCard(
    input: {
      instanceId: string;
      id?: string | undefined;
      name: string;
      description: string;
      category?: string | undefined;
      owner?: string | undefined;
      tags?: string[] | undefined;
      icon?: string | undefined;
      evaluationSuiteId?: string | null | undefined;
    },
    ownerUserId?: string,
  ): Promise<AgentGardenEntry> {
    const instance = await this.projects.get(input.instanceId);
    if (!instance) {
      throw new Error("Source Agent Instance was not found in this Project.");
    }
    const platformLabelMap: Record<string, string> = {
      codex: "Codex",
      claude: "Claude Code",
      hermes: "Hermes",
      openclaw: "OpenClaw",
    };
    const now = new Date().toISOString();
    const slugBase = (input.id?.trim() || input.name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
    const id = slugBase || `${instance.agentPlatform}-${instance.id}`;
    const existing = await this.store.getAgent(id);
    const isServiceCapable = instance.servingMode === "hybrid" || instance.servingMode === "service";
    const usageMode: AgentGardenEntry["usageMode"] =
      instance.servingMode === "hybrid"
        ? "HYBRID"
        : instance.servingMode === "service"
          ? "CALLABLE"
          : "INTERACTIVE";
    const internalOrigin = (
      getControlConfig().server.internal_url || "http://localhost:38080"
    ).replace(/\/+$/, "");
    const serviceBase = `${internalOrigin}/api/v1/projects/${encodeURIComponent(this.store.projectId)}/instances/${encodeURIComponent(instance.id)}/service`;

    const configuredSkills = (instance.skillIds ?? []).map((skillId) => ({
      id: skillId,
      name: skillId
        .split(/[-_]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" "),
      description: `Bound ${platformLabelMap[instance.agentPlatform] ?? instance.agentPlatform} skill (${skillId}).`,
      tags: [instance.agentPlatform, instance.servingMode, skillId],
    }));

    const inferredIcon =
      input.icon?.trim()
      || (/[k8s|kubernetes]/i.test(`${input.name} ${input.description} ${(input.tags ?? []).join(" ")}`)
        ? "k8s-iac"
        : "");

    const entry = agentGardenEntrySchema.parse({
      id,
      name: input.name.trim(),
      description: input.description.trim(),
      source: "PROJECT_REGISTERED",
      integrationType: instance.agentPlatform,
      platformLabel: platformLabelMap[instance.agentPlatform] ?? instance.agentPlatform,
      category: input.category?.trim() || "Developer Tools",
      owner: input.owner?.trim() || "Agent Developer",
      tags: (input.tags?.length ? input.tags : [platformLabelMap[instance.agentPlatform] ?? instance.agentPlatform, usageMode]).slice(0, 32),
      status: "READY",
      usageMode,
      usageCapabilities: {
        interactive: instance.servingMode !== "service",
        canDelegate: instance.agentPlatform === "hermes",
        acceptsDelegation: isServiceCapable,
      },
      endpoint: isServiceCapable ? `${serviceBase}/a2a` : null,
      agentCardUrl: isServiceCapable ? `${serviceBase}/.well-known/agent-card.json` : null,
      a2a: isServiceCapable
        ? {
            protocolBinding: "JSONRPC" as const,
            protocolVersion: "1.0" as const,
            tenant: null,
            streaming: true,
            pushNotifications: false,
            extendedAgentCard: false,
            defaultInputModes: ["text/plain"],
            defaultOutputModes: ["text/plain"],
          }
        : null,
      authType: "none",
      authReference: "",
      internalNetworkOnly: true,
      distribution: null,
      configuration: {
        onboardingSource: "MANAGED_BLUEPRINT",
        sourceInstanceId: instance.id,
        sourceInstanceName: instance.name,
        servingMode: instance.servingMode,
        ...(inferredIcon ? { icon: inferredIcon } : {}),
        ...(instance.systemPrompt?.trim() ? { defaultSystemPrompt: instance.systemPrompt.trim() } : {}),
        ...(instance.skillIds?.length ? { defaultSkillIds: JSON.stringify(instance.skillIds) } : {}),
        ...(instance.mcpServerIds?.length ? { defaultMcpServerIds: JSON.stringify(instance.mcpServerIds) } : {}),
        ...(instance.knowledgeSourceIds?.length ? { defaultKnowledgeSourceIds: JSON.stringify(instance.knowledgeSourceIds) } : {}),
        ...(instance.accessPolicyIds?.length ? { defaultAccessPolicyIds: JSON.stringify(instance.accessPolicyIds) } : {}),
        ...(instance.policyId ? { defaultPolicyId: instance.policyId } : {}),
        ...(instance.modelRoutingId ? { defaultModelRoutingId: instance.modelRoutingId } : {}),
        ...(instance.durableMemoryId ? { defaultDurableMemoryId: instance.durableMemoryId } : {}),
        ...(instance.budget ? { defaultBudget: JSON.stringify(instance.budget) } : {}),
        ...(input.evaluationSuiteId ? { evaluationSuiteId: input.evaluationSuiteId } : {}),
      },
      skills: configuredSkills,
      specializationId: instance.specializationId ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      lastDiscoveredAt: isServiceCapable ? now : null,
      lastDiscoveryError: null,
    });

    return this.saveAgent(entry, ownerUserId);
  }

  private async requireProjectRegisteredAgent(
    id: string,
  ): Promise<AgentGardenEntry> {
    const agent = await this.store.getAgent(id);
    if (!agent) throw new Error("Registered Agent was not found.");
    if (agent.source !== "PROJECT_REGISTERED") {
      throw new Error("Built-in Agents are managed by TaskLattice Relay.");
    }
    return agent;
  }

  private async discoverManagedAgent(
    agent: AgentGardenEntry,
    credential?: string,
  ) {
    for (let attempt = 1; ; attempt += 1) {
      if (this.operationId) await this.store.assertOperationActive(this.operationId);
      try {
        return await this.discovery.discover(agent, credential);
      } catch (error) {
        if (
          attempt >= MANAGED_DISCOVERY_ATTEMPTS
          || !transientDiscoveryFailure(error)
        ) throw error;
        await new Promise((resolve) => setTimeout(
          resolve,
          MANAGED_DISCOVERY_RETRY_DELAY_MS * attempt,
        ));
      }
    }
  }

  private async requireRuntimeTarget(): Promise<{ namespace: string }> {
    const target = await this.store.database().projectRuntimeTarget.findUnique({
      where: { projectId: this.store.projectId },
      select: { namespace: true, status: true },
    });
    if (!target) {
      throw new Error(
        "This Project does not have a Runtime Namespace. Reconcile Project runtime targets before onboarding a Container Image.",
      );
    }
    if (target.status !== "ready") {
      throw new Error(
        `Project Runtime Namespace is ${target.status}. Reconcile it before onboarding a Container Image.`,
      );
    }
    return target;
  }

  private async requireCallableAgent(id: string): Promise<AgentGardenEntry> {
    const existing = await this.store.getAgent(id);
    if (existing) return configuredDemoAgent(existing);
    const developed = (await this.developedAgents()).find((agent) => agent.id === id);
    if (developed) return developed;
    const seeded = databaseAgentCatalog.find((candidate) => candidate.id === id);
    if (!seeded) throw new Error("Agent Garden entry was not found.");
    return configuredDemoAgent(await this.saveAgent(seeded));
  }
}
