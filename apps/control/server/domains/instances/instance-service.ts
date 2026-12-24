import { hindsightCodingSkillId } from "@tali/contracts";
import { getWorkerConfig } from "../../infra/config/worker-config";
import { createHash } from "node:crypto";
import { generateKubernetesResourceId, kubernetesResourceName } from "@tali/contracts/resource-identity";
import { reconcileSandboxOwnership } from "../../infra/kubernetes/project-resource-ownership";
import {
  defaultNativeAgentMemoryConfiguration,
  getAgentPlatformDefinition,
  hasValidatedEmbeddingModel,
  resolveHarnessServingMode,
  type Instance as Agent,
  type AgentMemoryConfiguration,
  type CreateInstanceInput,
  type ModelRouting,
  type RunnerSandbox,
  type SandboxAuditEvent,
} from "@tali/contracts";
import { resolveOpenShellTarget } from "@tali/runner";
import { collectInstanceResources, type InstanceResourcesSnapshot } from "./instance-resources";
import {
  collectInstanceWorkloadIdentity,
  collectProjectWorkloadIdentity,
  type InstanceWorkloadIdentitySnapshot,
  type ProjectWorkloadIdentitySnapshot,
} from "../identity/workload-identity-service";
import { AccessPolicyService } from "../access-policies/access-policy-service";
import { AccessPolicyStore } from "../access-policies/access-policy-store";
import { ProjectStore } from "../projects/project-store";
import {
  ResourceCatalogService,
  VectorDatabaseEmbeddingRequiredError,
} from "../catalog/resource-catalog-service";
import {
  NemoClawRunnerClient,
  type CreateSandboxInput,
  type RunnerClient,
  type RunnerRuntimeTarget,
} from "../runtime/nemoclaw-runner-client";
import {
  LiteLLMClient,
  type LiteLLMAdminClient,
  type LiteLLMInstanceServiceAccountInput,
  type LiteLLMVirtualKey,
} from "../providers/litellm-client";
import { RuntimePolicyService } from "../runtime-policies/runtime-policy-service";
import {
  createStructuredLogger,
  serializeError,
} from "../../infra/observability/structured-logger";
import { ModelRoutingService } from "../model-routings/model-routing-service";
import { ProjectQuotaService } from "../quotas/project-quota-service";
import { signRunTelemetryToken } from "../runs/run-telemetry-token";
import { PlatformSettingsService } from "../platform/platform-settings-service";
import { loadPlatformRuntimeConfiguration } from "../platform/platform-runtime-config";
import { signProjectRuntimeCoordinatorToken } from "../runtime-bridge/project-runtime-bridge-token";
import { getControlConfig } from "../../infra/config/control-config";
import {
  controlJobQueue,
  type ControlJobPublisher,
} from "../../infra/jobs/control-job-queue";
import { MemoryRepository } from "../memories/memory-repository";
import {
  MemoryService,
  type PreparedAgentMemory,
  type ResolvedAgentMemory,
} from "../memories/memory-service";
import {
  DurableMemoryEmbeddingRequiredError,
  DurableMemoryFeatureDisabledError,
  durableMemoryEnabledForProject,
} from "../memories/durable-memory-feature";
import { InstanceLifecycleOperationService } from "./instance-lifecycle-service";
import {
  K8S_READONLY_CARD_ID,
  LEGACY_K8S_READONLY_CARD_ID,
} from "../agent-garden/k8s-readonly-codex-seed";
import {
  BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS,
  dismissProjectBootstrapMarker,
} from "../projects/project-reconciler";
import { personalHermesKeyPrefix } from "../works/personal-hermes-identity";

export function agentSandboxName(id: string): string {
  return kubernetesResourceName("instance", id);
}

function normalizeInstanceSkillIds(
  skillIds: readonly string[] | undefined,
  agentPlatform: Agent["agentPlatform"],
  hasDurableMemory: boolean,
): string[] {
  const base = skillIds ?? [];
  return hasDurableMemory && agentPlatform !== "hermes"
    ? [...new Set([...base, hindsightCodingSkillId])]
    : [...new Set(base.filter((skillId) => skillId !== hindsightCodingSkillId))];
}

function assertCatalogResourceIds(
  ids: readonly string[] | undefined,
  available: ReadonlyArray<{ id: string }>,
  formatError: (missing: string[]) => string,
): void {
  if (!ids?.length) return;
  const availableIds = new Set(available.map((item) => item.id));
  const missing = ids.filter((id) => !availableIds.has(id));
  if (missing.length) {
    throw new Error(formatError(missing));
  }
}

function isResourceNotFoundError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === "object" && "status" in error && (error as { status?: unknown }).status === 404) {
    return true;
  }
  if (typeof error === "object" && "statusCode" in error && (error as { statusCode?: unknown }).statusCode === 404) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /\b(not[\s_-]?found|does not exist|no such|no keys? found|unknown (?:sandbox|provider|service|endpoint|key))\b/i.test(
    message,
  );
}

const lifecycleLogger = createStructuredLogger("instance-lifecycle");

function costKeyIdentifier(value: string): string {
  return value.startsWith("sha256:")
    ? value
    : `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

export function isRunnerRuntimeTargetRoutable(target: {
  generation: number;
  observedGeneration: number;
  status: string;
}): boolean {
  return target.observedGeneration === target.generation
    && (target.status === "ready" || target.status === "reconciling");
}

function sameLogs(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}

function sameHttpEndpoint(
  left: Agent["httpEndpoint"],
  right: Agent["httpEndpoint"],
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  const leftRecord = left as unknown as Record<string, unknown>;
  const rightRecord = right as unknown as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).filter((key) => leftRecord[key] !== undefined);
  const rightKeys = Object.keys(rightRecord).filter((key) => rightRecord[key] !== undefined);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => leftRecord[key] === rightRecord[key]);
}

export function applyObservedState(
  agent: Agent,
  observed: RunnerSandbox,
): Agent {
  const transientNotFound =
    observed.phase === "NOT_FOUND" && agent.status === "PROVISIONING";
  const status: Agent["status"] =
    observed.phase === "READY"
      ? "READY"
      : observed.phase === "FAILED"
        ? "FAILED"
        : transientNotFound
          ? "PROVISIONING"
          : observed.phase === "NOT_FOUND"
            ? "FAILED"
            : observed.phase === "DESTROYING"
              ? "DESTROYING"
              : "PROVISIONING";
  const nextProvisioningStage = observed.provisioningStage ?? agent.provisioningStage;
  const nextLogs = observed.logs.length > 0 ? observed.logs : agent.logs;
  const nextHttpEndpoint = observed.httpEndpoint;
  const nextError = observed.error
    ?? (observed.phase === "NOT_FOUND" && !transientNotFound
      ? "The OpenShell Sandbox was not found while reconciling the Instance lifecycle."
      : undefined);

  if (
    agent.status === status
    && agent.runtimePhase === observed.phase
    && agent.provisioningStage === nextProvisioningStage
    && agent.error === nextError
    && sameHttpEndpoint(agent.httpEndpoint, nextHttpEndpoint)
    && sameLogs(agent.logs, nextLogs)
  ) {
    return agent;
  }

  const {
    error: _previousError,
    httpEndpoint: _previousHttpEndpoint,
    ...current
  } = agent;
  return {
    ...current,
    status,
    runtimePhase: observed.phase,
    ...(nextProvisioningStage
      ? { provisioningStage: nextProvisioningStage }
      : {}),
    logs: nextLogs,
    ...(nextHttpEndpoint ? { httpEndpoint: nextHttpEndpoint } : {}),
    updatedAt: new Date().toISOString(),
    ...(nextError ? { error: nextError } : {}),
  };
}

export class InstanceService {
  constructor(
    readonly store = new ProjectStore(),
    readonly runner: RunnerClient = new NemoClawRunnerClient(),
    readonly litellm: LiteLLMAdminClient = new LiteLLMClient(),
    readonly runtimePolicies = new RuntimePolicyService(store),
    readonly catalog = new ResourceCatalogService(store),
    readonly modelRoutings = new ModelRoutingService(store, litellm),
    readonly quotas = new ProjectQuotaService(store, litellm),
    readonly accessPolicies = new AccessPolicyService(
      new AccessPolicyStore(store.projectId, store.database()),
      store,
      litellm,
    ),
    readonly jobs: ControlJobPublisher = controlJobQueue(),
    readonly memories = new MemoryService(
      new MemoryRepository(store.projectId, store.database()),
    ),
    readonly lifecycle = new InstanceLifecycleOperationService(
      store.projectId,
      store.database(),
    ),
  ) {}

  async list(ownerUserId?: string): Promise<Agent[]> {
    const agents = await this.store.list(ownerUserId);
    if (!agents.length) return [];
    let targetOverride: RunnerRuntimeTarget | undefined;
    let batchObserved: Map<string, { name: string; phase: string }> | undefined;
    if (this.runner.listObservedSandboxes) {
      try {
        targetOverride = await this.runnerRuntimeTarget();
        batchObserved = await this.runner.listObservedSandboxes(targetOverride);
      } catch {
        // Fall back to per-instance observation if batch ListSandboxes fails.
      }
    }
    return Promise.all(
      agents.map((agent) =>
        this.refresh(
          agent,
          batchObserved ? (batchObserved.get(agent.sandboxName) ?? null) : undefined,
          targetOverride,
        ),
      ),
    );
  }

  async get(id: string): Promise<Agent | undefined> {
    const agent = await this.store.get(id);
    return agent ? this.refresh(agent) : undefined;
  }

  async getAudit(id: string): Promise<SandboxAuditEvent[] | undefined> {
    const agent = await this.store.get(id);
    if (!agent) return undefined;
    const target = await this.runnerRuntimeTarget();
    return target
      ? this.runner.getSandboxAudit(agent.sandboxName, target)
      : this.runner.getSandboxAudit(agent.sandboxName);
  }

  async getProjectSandboxAudit(
    instanceId?: string,
    { includeSensitiveContent = false } = {},
  ): Promise<{
    data: Array<SandboxAuditEvent & {
      instanceId: string;
      instanceName: string;
      sandboxName: string;
      agentPlatform: Agent["agentPlatform"];
    }>;
    sandboxes: Array<{
      id: string;
      name: string;
      sandboxName: string;
      status: Agent["status"];
      agentPlatform: Agent["agentPlatform"];
      eventCount: number;
      error?: string;
    }>;
  }> {
    const allAgents = await this.store.list();
    const candidates = instanceId
      ? allAgents.filter((agent) => agent.id === instanceId)
      : allAgents;
    const target = await this.runnerRuntimeTarget().catch(() => undefined);

    const results = await Promise.all(
      candidates.map(async (agent) => {
        if (agent.status === "DESTROYING") {
          return { agent, events: [] as SandboxAuditEvent[], error: undefined as string | undefined };
        }
        try {
          const events = target
            ? await this.runner.getSandboxAudit(agent.sandboxName, target)
            : await this.runner.getSandboxAudit(agent.sandboxName);
          return { agent, events, error: undefined as string | undefined };
        } catch (error) {
          return {
            agent,
            events: [] as SandboxAuditEvent[],
            error: includeSensitiveContent && error instanceof Error
              ? error.message
              : "Unable to read sandbox audit events.",
          };
        }
      }),
    );

    const data = results
      .flatMap(({ agent, events }) =>
        events.map((event) => ({
          id: `${agent.id}:${event.id}`,
          timestamp: event.timestamp,
          source: event.source,
          category: event.category,
          severity: event.severity,
          decision: event.decision,
          ...(event.policy ? { policy: event.policy } : {}),
          summary: includeSensitiveContent ? event.summary : "",
          raw: includeSensitiveContent ? event.raw : "",
          instanceId: agent.id,
          instanceName: agent.name,
          sandboxName: agent.sandboxName,
          agentPlatform: agent.agentPlatform,
        })),
      )
      .sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp));

    const sandboxes = allAgents
      .filter((agent) => agent.status !== "DESTROYING")
      .map((agent) => {
        const match = results.find((item) => item.agent.id === agent.id);
        return {
          id: agent.id,
          name: agent.name,
          sandboxName: agent.sandboxName,
          status: agent.status,
          agentPlatform: agent.agentPlatform,
          eventCount: match?.events.length ?? 0,
          ...(match?.error ? { error: match.error } : {}),
        };
      });

    return { data, sandboxes };
  }

  async runnerRuntimeTarget(): Promise<RunnerRuntimeTarget | undefined> {
    const runtime = await loadPlatformRuntimeConfiguration(
      this.store.database(),
    );
    if (!runtime.runtimeNamespaces.enabled) return undefined;
    const target = await this.store.database().projectRuntimeTarget.findUnique({
      where: { projectId: this.store.projectId },
      select: {
        generation: true,
        namespace: true,
        observedGeneration: true,
        status: true,
      },
    });
    if (!target || !isRunnerRuntimeTargetRoutable(target)) {
      throw new Error(
        "The Project Runtime Target is not ready for Agent lifecycle operations.",
      );
    }
    return { namespace: target.namespace };
  }

  private async runnerRuntimeTargetForDeletion(): Promise<
    | { kind: "untargeted" }
    | { kind: "absent" }
    | { kind: "target"; target: RunnerRuntimeTarget }
  > {
    const runtime = await loadPlatformRuntimeConfiguration(
      this.store.database(),
    );
    if (!runtime.runtimeNamespaces.enabled) return { kind: "untargeted" };
    const target = await this.store.database().projectRuntimeTarget.findUnique({
      where: { projectId: this.store.projectId },
      select: { namespace: true },
    });
    if (!target?.namespace) return { kind: "absent" };
    return { kind: "target", target: { namespace: target.namespace } };
  }

  async create(
    input: CreateInstanceInput,
    ownerUserId?: string,
    creationIdempotencyKey?: string,
  ): Promise<Agent> {
    const requestKey = creationIdempotencyKey?.trim();
    if (
      requestKey
      && (!/^[A-Za-z0-9._:-]+$/.test(requestKey) || requestKey.length > 200)
    ) {
      throw new Error(
        "The Instance idempotency key must use 1-200 letters, numbers, dots, colons, underscores, or hyphens.",
      );
    }
    if (ownerUserId && requestKey) {
      const replay = await this.store.getByCreationIdempotencyKey(
        ownerUserId,
        requestKey,
      );
      if (replay) return replay;
    }
    await this.quotas.assertCanCreate("instances");
    const catalog = await this.catalog.catalog();
    const embeddingModelAvailable = hasValidatedEmbeddingModel(
      await this.store.listModelDeployments(),
    );
    if (input.knowledgeSourceIds?.length && !embeddingModelAvailable) {
      throw new VectorDatabaseEmbeddingRequiredError();
    }
    if (
      input.specializationId &&
      !catalog.specializations.some(
        (item) => item.id === input.specializationId,
      )
    )
      throw new Error(
        "Select an available Agent Role before creating an Instance.",
      );
    assertCatalogResourceIds(input.skillIds, catalog.skills, (missing) =>
      `Skill configuration is unavailable: ${missing.join(", ")}.`,
    );
    assertCatalogResourceIds(input.mcpServerIds, catalog.mcpServers, (missing) =>
      `MCP server configuration is unavailable: ${missing.join(", ")}.`,
    );
    assertCatalogResourceIds(input.knowledgeSourceIds, catalog.vectorDatabases, (missing) =>
      `Vector Database configuration is unavailable: ${missing.join(", ")}.`,
    );
    const policy = await this.runtimePolicies.resolve(input.policyId);
    const id = generateKubernetesResourceId("instance");
    const effectiveRequestKey = requestKey ?? `instance:${id}`;
    const now = new Date().toISOString();
    const sandboxName = agentSandboxName(id);
    await this.accessPolicies.assertActivePolicyIds(input.accessPolicyIds);
    const routing = await this.modelRoutings.resolver.resolve(input.modelRoutingId);
    const gateway = await this.store.getInferenceGateway(routing.gatewayId);
    if (!gateway)
      throw new Error(
        "The selected Routing LiteLLM Gateway is unavailable.",
      );
    const durableRuntime = input.agentPlatform;
    const durableMemoryEnabled = durableMemoryEnabledForProject(
      this.store.projectId,
    );
    if (input.durableMemoryId && !durableMemoryEnabled) {
      throw new DurableMemoryFeatureDisabledError();
    }
    if (input.durableMemoryId && !durableRuntime) {
      throw new Error(
        "Durable Memory is currently available only for Hermes and Pi Instances.",
      );
    }
    if (input.durableMemoryId && input.memory) {
      throw new Error(
        "Choose either Project Durable Memory or an Instance-native Memory mode.",
      );
    }
    if (input.durableMemoryId && !embeddingModelAvailable) {
      throw new DurableMemoryEmbeddingRequiredError();
    }
    const durableMemoryAvailable = durableMemoryEnabled
      && embeddingModelAvailable;
    if (input.skillIds?.includes(hindsightCodingSkillId) && (
      input.agentPlatform === "hermes"
      || input.memory?.mode === "native" || !durableMemoryAvailable
    )) throw new Error("The bundled Hindsight Skill requires Durable Memory on a coding Harness Instance.");
    const memoryConfiguration = input.memory
      ?? ((!durableRuntime || !durableMemoryAvailable)
        && getAgentPlatformDefinition(input.agentPlatform).capabilities.memory !== "none"
        ? defaultNativeAgentMemoryConfiguration
        : undefined);
    await this.resolveMemory(
      input.agentPlatform,
      memoryConfiguration,
    );
    const actorId = ownerUserId ?? "memory-service";
    let resolvedMemory: ResolvedAgentMemory | undefined;
    if (durableRuntime && durableMemoryAvailable && !memoryConfiguration) {
      resolvedMemory = await this.memories.resolveForAgent({
        actorId,
        displayName: input.name,
        ...(input.durableMemoryId
          ? { existingMemoryId: input.durableMemoryId }
          : {}),
        instanceId: id,
        requestIdempotencyKey: effectiveRequestKey,
      });
    }
    const costKeyAlias = `tali-instance-${id}`;
    const serviceAccountId = `tali-instance-${id}`;
    const modelKeyRouting = await this.modelKeyRouting(routing);
    const servingMode = resolveHarnessServingMode(
      input.agentPlatform,
      input.servingMode,
    );
    let agent: Agent = {
      schemaVersion: 2,
      id,
      ...input,
      servingMode,
      ...(resolvedMemory ? { durableMemoryId: resolvedMemory.memory.id } : {}),
      ...(input.agentPlatform !== "hermes" ? {
        skillIds: normalizeInstanceSkillIds(
          input.skillIds,
          input.agentPlatform,
          Boolean(resolvedMemory),
        ),
      } : {}),
      ...(memoryConfiguration ? { memory: memoryConfiguration } : {}),
      policyId: policy.id,
      modelDeploymentId: `model-routing:${routing.id}`,
      providerAccountId: gateway.id,
      providerName: "LiteLLM managed",
      model: modelKeyRouting.runtimeModel,
      modelType: "llm",
      inferenceMode: "PLATFORM_MANAGED",
      modelRoutingId: routing.id,
      modelRoutingBindingId: `instance-selected:${routing.id}`,
      modelRoutingStatus: routing.status,
      modelRoutingComplianceDomain: routing.complianceDomain,
      modelRoutingCapabilities: routing.capabilities,
      ...(input.budget ? { budget: input.budget } : {}),
      modelRoutingKeyFingerprint: `pending:${id.slice(-12)}`,
      costKeyAlias,
      serviceAccountId,
      sandboxName,
      status: "PROVISIONING",
      provisioningStage: "QUEUED",
      createdAt: now,
      updatedAt: now,
      logs: ["Agent request accepted. Waiting for the Control Worker."],
    };
    let preparedMemory: PreparedAgentMemory | undefined;
    try {
      try {
        await this.store.save(agent, ownerUserId, requestKey);
      } catch (error) {
        if (ownerUserId && requestKey) {
          const replay = await this.store.getByCreationIdempotencyKey(
            ownerUserId,
            requestKey,
          );
          if (replay) return replay;
        }
        throw error;
      }
      if (resolvedMemory && durableRuntime) {
        const binding = await this.memories.bindToAgent({
          actorId,
          instanceId: id,
          memoryId: resolvedMemory.memory.id,
          requestIdempotencyKey: effectiveRequestKey,
          runtimeType: durableRuntime,
        });
        preparedMemory = { ...resolvedMemory, binding };
      }
      await this.store.replaceAgentAccessPolicies(id, input.accessPolicyIds);
      if (!this.jobs.enqueueInstanceLifecycle) {
        throw new Error(
          "The Control Worker queue does not support Instance lifecycle jobs.",
        );
      }
      const operation = await this.lifecycle.create(id, "provision");
      const queueJobId = await this.jobs.enqueueInstanceLifecycle({
        projectId: this.store.projectId,
        instanceId: id,
        operationId: operation.id,
        action: "provision",
      });
      let effectiveOperationId = operation.id;
      if (queueJobId) {
        await this.lifecycle.attachQueueJob(operation.id, queueJobId);
      } else {
        const attached = await this.lifecycle.latestAttachedForInstance?.(
          id,
          "provision",
        );
        if (!attached) {
          throw new Error("Unable to enqueue Instance provisioning.");
        }
        effectiveOperationId = attached.id;
      }
      agent = await this.store.save({
        ...agent,
        operationId: effectiveOperationId,
        logs: [...agent.logs, "Instance provisioning queued in the Control Worker."],
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      if (preparedMemory) {
        await this.memories.rollbackAgentPreparation(
          preparedMemory,
          actorId,
        ).catch(() => undefined);
      } else if (resolvedMemory) {
        await this.memories.rollbackAgentResolution(
          resolvedMemory,
          actorId,
        ).catch(() => undefined);
      }
      await this.store.hardDelete(id).catch(() => undefined);
      throw error;
    }
    return agent;
  }

  async provision(id: string, operationId?: string): Promise<Agent | undefined> {
    if (operationId) await this.lifecycle.start(operationId);
    let agent = await this.store.get(id);
    if (!agent || agent.status === "DESTROYING") return agent;
    if (agent.status === "READY" && agent.liteLLMTokenId) return agent;

    const provisionStartedAt = Date.now();
    const traceFields = {
      projectId: this.store.projectId,
      instanceId: id,
      ...(operationId ? { operationId } : {}),
      sandboxName: agent.sandboxName,
      agentPlatform: agent.agentPlatform,
    };
    const logStep = (
      step: string,
      status: "started" | "completed" | "skipped" | "failed",
      extra: Record<string, unknown> = {},
    ) => {
      lifecycleLogger.log(
        status === "failed" ? "error" : "info",
        "instance.provision.step",
        { ...traceFields, step, status, ...extra },
      );
    };
    logStep("start", "started", {
      stage: "QUEUED",
      ...(agent.servingMode ? { servingMode: agent.servingMode } : {}),
    });

    const {
      error: _previousError,
      httpEndpoint: _previousHttpEndpoint,
      ...pendingAgent
    } = agent;
    agent = await this.store.save({
      ...pendingAgent,
      status: "PROVISIONING",
      logs: [
        ...pendingAgent.logs.filter(
          (line) => !line.startsWith("Provisioning retry pending:"),
        ),
        "Control Worker started Instance provisioning.",
      ].slice(-100),
      updatedAt: new Date().toISOString(),
    });

    const observeStartedAt = Date.now();
    let observed = await this.getRunnerSandbox(agent, true);
    logStep("observe_existing", "completed", {
      stage: "QUEUED",
      observedPhase: observed.phase,
      durationMs: Date.now() - observeStartedAt,
    });
    if (agent.liteLLMTokenId && observed.phase === "READY") {
      if (operationId) {
        await this.lifecycle.recordStage(
          operationId,
          "READY",
          "Agent runtime is ready.",
          observed.logs,
        );
      }
      logStep("completed", "completed", {
        stage: "READY",
        reusedExistingSandbox: true,
        durationMs: Date.now() - provisionStartedAt,
      });
      return this.store.save(applyObservedState(agent, observed));
    }
    if (agent.liteLLMTokenId && observed.phase === "PROVISIONING") {
      observed = await this.waitForRunnerProvisioning(agent, operationId);
      agent = await this.store.save(applyObservedState(agent, observed));
      if (observed.phase === "READY") {
        if (operationId) {
          await this.lifecycle.recordStage(
            operationId,
            "READY",
            "Agent runtime is ready.",
            observed.logs,
          );
        }
        logStep("completed", "completed", {
          stage: "READY",
          reusedExistingSandbox: true,
          durationMs: Date.now() - provisionStartedAt,
        });
        return agent;
      }
    }
    if (observed.phase !== "NOT_FOUND") {
      const cleanupStartedAt = Date.now();
      logStep("cleanup_previous_sandbox", "started", {
        stage: "QUEUED",
        previousPhase: observed.phase,
      });
      const removed = await this.destroyRunnerSandbox(agent, operationId);
      logStep("cleanup_previous_sandbox", "completed", {
        stage: "QUEUED",
        resultPhase: removed.phase,
        durationMs: Date.now() - cleanupStartedAt,
      });
      if (removed.phase !== "NOT_FOUND") {
        throw new Error("Waiting for the previous Instance runtime to be removed.");
      }
    }
    if (agent.liteLLMTokenId) {
      const revokeStartedAt = Date.now();
      await this.litellm.revokeKey(agent.liteLLMTokenId);
      await this.closeInstanceAttributions(id);
      logStep("revoke_previous_litellm_key", "completed", {
        stage: "PROVIDER",
        durationMs: Date.now() - revokeStartedAt,
      });
      const {
        liteLLMTokenId: _tokenId,
        liteLLMTeamId: _teamId,
        ...withoutPreviousKey
      } = agent;
      agent = await this.store.save({
        ...withoutPreviousKey,
        modelRoutingKeyFingerprint: `pending:${id.slice(-12)}`,
        updatedAt: new Date().toISOString(),
      });
    }

    const resolveStartedAt = Date.now();
    const policy = await this.runtimePolicies.resolve(agent.policyId);
    const routing = await this.modelRoutings.resolver.resolve(
      agent.modelRoutingId,
    );
    const gateway = await this.store.getInferenceGateway(routing.gatewayId);
    if (!gateway) {
      throw new Error("The selected Routing LiteLLM Gateway is unavailable.");
    }
    const memory = await this.resolveMemory(
      agent.agentPlatform,
      agent.memory,
    );
    const modelKeyRouting = await this.modelKeyRouting(routing);
    const objectPermissions = await this.accessPolicies.permissionsForAgent(
      agent,
    );
    logStep("resolve_dependencies", "completed", {
      stage: "PROVIDER",
      model: modelKeyRouting.runtimeModel,
      durationMs: Date.now() - resolveStartedAt,
    });
    let instanceKey: LiteLLMVirtualKey | undefined;
    let sandboxCreated = false;
    try {
      const keyStartedAt = Date.now();
      logStep("litellm_key", "started", { stage: "PROVIDER" });
      await this.litellm.revokeUnboundInstanceKey?.({
        alias: agent.costKeyAlias,
        projectId: this.store.projectId,
        instanceId: id,
      });
      const budget = agent.budget;
      const keyMaxBudget =
        budget && budget.preset !== "inherit"
          ? (budget.windowBudgetUsd ?? budget.totalBudgetUsd ?? null)
          : null;
      const keyBudgetDuration =
        budget && budget.preset !== "inherit" && budget.windowBudgetUsd
          ? (budget.windowDuration ?? null)
          : null;
      const created = await this.quotas.createInstanceKey({
        alias: agent.costKeyAlias,
        models: modelKeyRouting.models,
        ...modelKeyRouting.keyConfiguration,
        ...(keyMaxBudget !== null ? { maxBudget: keyMaxBudget } : {}),
        ...(keyBudgetDuration ? { budgetDuration: keyBudgetDuration } : {}),
        ...(budget && budget.preset !== "inherit" && budget.rpmLimit
          ? { rpmLimit: budget.rpmLimit }
          : {}),
        ...(budget && budget.preset !== "inherit" && budget.tpmLimit
          ? { tpmLimit: budget.tpmLimit }
          : {}),
        metadata: {
          managed_by: "tali",
          tali_project_id: this.store.projectId,
          tali_instance_id: id,
          service_account_id: agent.serviceAccountId ?? `tali-instance-${id}`,
          ...(budget ? { tali_budget_preset: budget.preset } : {}),
          ...(budget?.totalBudgetUsd
            ? { tali_total_budget_usd: String(budget.totalBudgetUsd) }
            : {}),
        },
        objectPermissions: {
          mcpServers: [],
          ...(objectPermissions.vectorStores ? { vectorStores: objectPermissions.vectorStores } : {}),
        },
      });
      instanceKey = created.key;
      const keyedAt = new Date().toISOString();
      agent = await this.store.save({
        ...agent,
        model: modelKeyRouting.runtimeModel,
        modelRoutingKeyFingerprint: `token:${instanceKey.tokenId.slice(-12)}`,
        liteLLMTokenId: instanceKey.tokenId,
        liteLLMTeamId: created.teamId,
        updatedAt: keyedAt,
      });
      await this.store.costAnalytics().saveAttribution({
        id: `instance-key:${id}:${instanceKey.tokenId.slice(-12)}`,
        projectId: this.store.projectId,
        instanceId: id,
        instanceName: agent.name,
        liteLLMVirtualKeyId: costKeyIdentifier(instanceKey.tokenId),
        hashedToken: costKeyIdentifier(instanceKey.tokenId),
        virtualKeyAlias: agent.costKeyAlias,
        liteLLMTeamId: created.teamId,
        providerAccountId: gateway.id,
        validFrom: keyedAt,
        createdAt: keyedAt,
        updatedAt: keyedAt,
      });
      logStep("litellm_key", "completed", {
        stage: "PROVIDER",
        durationMs: Date.now() - keyStartedAt,
      });
      const runtimeConfiguration = await loadPlatformRuntimeConfiguration(
        this.store.database(),
      );
      const controlOrigin = runtimeConfiguration.controlInternalUrl;
      if (!controlOrigin) {
        throw new Error(
          "Control server URL is required for Instance Run telemetry.",
        );
      }
      const platformSettings = new PlatformSettingsService(this.store.database());
      const [sandboxImage, sandboxResources] = await Promise.all([
        platformSettings.runtimeImageOverride(agent.agentPlatform),
        platformSettings.sandboxProvisioningOverrides(),
      ]);
      const litellmBaseUrl = this.litellm.connectionBaseUrl
        ? await this.litellm.connectionBaseUrl()
        : this.litellm.baseUrl;
      const sandboxCreateStartedAt = Date.now();
      logStep("create_sandbox", "started", {
        stage: "SANDBOX",
        ...(sandboxImage ? { sandboxImage } : {}),
      });
      let runnerState = await this.createRunnerSandbox({
        name: agent.sandboxName,
        agentPlatform: agent.agentPlatform,
        ...(agent.servingMode ? { servingMode: agent.servingMode } : {}),
        instanceName: agent.name,
        providerName: "LiteLLM",
        model: modelKeyRouting.runtimeModel,
        inferenceEndpoint: `${litellmBaseUrl}/v1`,
        policyYaml: policy.policyYaml,
        systemPrompt: agent.systemPrompt,
        apiKey: instanceKey.secret,
        instanceId: id,
        ...(operationId ? { operationId } : {}),
        ...(sandboxImage ? { sandboxImage } : {}),
        ...(sandboxResources ? { sandboxResources } : {}),
        runTelemetry: {
          endpoint: `${controlOrigin.replace(/\/$/, "")}/api/internal/run-events`,
          token: await signRunTelemetryToken({
            projectId: this.store.projectId,
            instanceId: id,
            agentPlatform: agent.agentPlatform,
          }),
        },
        ...(memory.runtime ? { memory: memory.runtime } : {}),
        mcpGatewayEnabled: false,
      }, agent.durableMemoryId, (agent.skillIds?.length ?? 0) > 0);
      sandboxCreated = true;
      logStep("create_sandbox", "completed", {
        stage: runnerState.provisioningStage ?? "SANDBOX",
        runnerPhase: runnerState.phase,
        durationMs: Date.now() - sandboxCreateStartedAt,
      });
      agent = await this.store.save(applyObservedState(agent, runnerState));
      if (operationId) {
        await this.recordObservedLifecycle(operationId, runnerState);
      }
      if (runnerState.phase === "PROVISIONING") {
        const waitStartedAt = Date.now();
        logStep("wait_ready", "started", { stage: "POD" });
        runnerState = await this.waitForRunnerProvisioning(agent, operationId);
        logStep("wait_ready", "completed", {
          stage: runnerState.provisioningStage ?? "READY",
          runnerPhase: runnerState.phase,
          durationMs: Date.now() - waitStartedAt,
        });
        agent = await this.store.save(applyObservedState(agent, runnerState));
        if (operationId) {
          await this.recordObservedLifecycle(operationId, runnerState);
        }
      }
      if (runnerState.phase !== "READY") {
        throw new Error(
          runnerState.error
            ?? `Instance provisioning ended in ${runnerState.phase}.`,
        );
      }
      logStep("completed", "completed", {
        stage: "READY",
        durationMs: Date.now() - provisionStartedAt,
      });
    } catch (error) {
      logStep("failed", "failed", {
        durationMs: Date.now() - provisionStartedAt,
        ...serializeError(error),
      });
      if (sandboxCreated) {
        logStep("rollback_sandbox", "started", { stage: "SANDBOX" });
        try {
          const runtimeTarget = await this.runnerRuntimeTarget();
          await this.runner.destroySandbox(
            agent.sandboxName,
            agent.agentPlatform,
            runtimeTarget,
            { instanceId: id, ...(operationId ? { operationId } : {}) },
          );
          logStep("rollback_sandbox", "completed", { stage: "SANDBOX" });
        } catch (cleanupError) {
          logStep("rollback_sandbox", "failed", {
            stage: "SANDBOX",
            ...serializeError(cleanupError),
          });
        }
      }
      if (instanceKey) {
        logStep("rollback_litellm_key", "started", { stage: "PROVIDER" });
        await this.litellm.revokeKey(instanceKey.tokenId).catch(() => undefined);
        await this.closeInstanceAttributions(id).catch(() => undefined);
        logStep("rollback_litellm_key", "completed", { stage: "PROVIDER" });
      }
      const {
        liteLLMTokenId: _tokenId,
        liteLLMTeamId: _teamId,
        ...withoutFailedKey
      } = agent;
      await this.store.save({
        ...withoutFailedKey,
        modelRoutingKeyFingerprint: `pending:${id.slice(-12)}`,
        updatedAt: new Date().toISOString(),
      }).catch(() => undefined);
      throw error;
    }
    return agent;
  }

  async recordProvisioningFailure(
    id: string,
    error: unknown,
    terminal: boolean,
    operationId?: string,
  ): Promise<void> {
    const current = await this.store.get(id);
    if (!current || current.status === "DESTROYING") return;
    const message = error instanceof Error ? error.message : String(error);
    const logs = current.logs.filter(
      (line) => !line.startsWith("Provisioning retry pending:"),
    );
    await this.store.save({
      ...current,
      status: terminal ? "FAILED" : "PROVISIONING",
      error: terminal ? message : `Provisioning retry pending: ${message}`,
      logs: [
        ...logs,
        terminal
          ? `Instance provisioning failed: ${message}`
          : `Provisioning retry pending: ${message}`,
      ].slice(-100),
      updatedAt: new Date().toISOString(),
    });
    if (operationId) {
      await this.lifecycle.recordFailure(operationId, error, terminal);
    }
  }

  async destroy(id: string): Promise<boolean> {
    const agent = await this.store.get(id);
    if (!agent) return false;
    if (!this.jobs.enqueueInstanceLifecycle) {
      throw new Error(
        "The Control Worker queue does not support Instance lifecycle jobs.",
      );
    }
    const existingOperation = await this.lifecycle.latestForInstance(
      id,
      "delete",
    );
    const operation = existingOperation?.status === "queued"
      || existingOperation?.status === "running"
      ? existingOperation
      : await this.lifecycle.create(id, "delete");
    if (agent.status !== "DESTROYING") {
      const { error: _previousError, ...current } = agent;
      await this.store.save({
        ...current,
        status: "DESTROYING",
        operationId: operation.id,
        logs: [
          ...current.logs,
          "Instance deletion accepted. Runtime cleanup is continuing in the background.",
        ],
        updatedAt: new Date().toISOString(),
      });
    }
    try {
      await this.store.softDelete(id);
      if (agent.name === K8S_READONLY_CARD_ID || agent.name === LEGACY_K8S_READONLY_CARD_ID) {
        await dismissProjectBootstrapMarker(
          this.store.database(),
          this.store.projectId,
          BOOTSTRAP_MARKER_DEFAULT_CODEX_OPS,
        );
      }
      const queueJobId = await this.jobs.enqueueInstanceLifecycle({
        projectId: this.store.projectId,
        instanceId: id,
        operationId: operation.id,
        action: "delete",
      });
      let effectiveOperationId = operation.id;
      if (queueJobId) {
        await this.lifecycle.attachQueueJob(operation.id, queueJobId);
      } else {
        const attached = await this.lifecycle.latestAttachedForInstance?.(
          id,
          "delete",
        );
        if (!attached) {
          throw new Error("Unable to enqueue Instance deletion.");
        }
        effectiveOperationId = attached.id;
      }
      const queued = await this.store.getIncludingDeleted(id);
      if (queued && !queued.deletionCompletedAt) {
        await this.store.save({
          ...queued,
          operationId: effectiveOperationId,
          updatedAt: new Date().toISOString(),
        });
      }
      return true;
    } catch (error) {
      await this.store.restore(id).catch(() => undefined);
      await this.store.save(agent).catch(() => undefined);
      throw error;
    }
  }

  async deleteRuntime(id: string, operationId?: string): Promise<void> {
    if (operationId) await this.lifecycle.start(operationId);
    const agent = await this.store.getIncludingDeleted(id);
    if (!agent) {
      lifecycleLogger.log("info", "instance.delete.step", {
        projectId: this.store.projectId,
        instanceId: id,
        ...(operationId ? { operationId } : {}),
        step: "lookup_instance",
        status: "skipped_not_found",
      });
      return;
    }
    const deleteStartedAt = Date.now();
    const traceFields = {
      projectId: this.store.projectId,
      instanceId: id,
      ...(operationId ? { operationId } : {}),
      sandboxName: agent.sandboxName,
      agentPlatform: agent.agentPlatform,
    };
    const logStep = (
      step: string,
      status: "started" | "completed" | "skipped_not_found" | "failed",
      extra: Record<string, unknown> = {},
    ) => {
      lifecycleLogger.log(
        status === "failed" ? "error" : "info",
        "instance.delete.step",
        { ...traceFields, step, status, ...extra },
      );
    };
    logStep("start", "started");
    if (agent.deletionCompletedAt && agent.modelRoutingBindingRevokedAt) {
      logStep("completed", "skipped_not_found", {
        reason: "already_deleted",
        durationMs: Date.now() - deleteStartedAt,
      });
      if (operationId) {
        await this.lifecycle.recordStage(
          operationId,
          "READY",
          "Instance deletion completed.",
        );
      }
      return;
    }
    if (!agent.deletionCompletedAt) {
      const targetResult = await this.runnerRuntimeTargetForDeletion();
      if (targetResult.kind === "absent") {
        logStep("destroy_sandbox", "skipped_not_found", {
          reason: "runtime_target_absent",
        });
      } else {
        const destroyStartedAt = Date.now();
        logStep("destroy_sandbox", "started", {
          ...(targetResult.kind === "target"
            ? { namespace: targetResult.target.namespace }
            : {}),
        });
        try {
          await this.destroyRunnerSandbox(
            agent,
            operationId,
            targetResult.kind === "target" ? targetResult.target : undefined,
          );
          logStep("destroy_sandbox", "completed", {
            durationMs: Date.now() - destroyStartedAt,
          });
        } catch (error) {
          if (isResourceNotFoundError(error)) {
            logStep("destroy_sandbox", "skipped_not_found", {
              durationMs: Date.now() - destroyStartedAt,
              ...serializeError(error),
            });
          } else {
            logStep("destroy_sandbox", "failed", {
              durationMs: Date.now() - destroyStartedAt,
              ...serializeError(error),
            });
            throw error;
          }
        }
      }
    } else {
      logStep("destroy_sandbox", "skipped_not_found", {
        reason: "already_destroyed",
      });
    }
    const binding = await this.store.getModelRoutingBindingForAgent(id);
    const tokensToBlock = new Set<string>();
    if (binding?.status === "ACTIVE") {
      tokensToBlock.add(binding.liteLLMTokenId);
    }
    if (
      agent.liteLLMTokenId
      && (!binding || binding.liteLLMTokenId !== agent.liteLLMTokenId)
    ) {
      tokensToBlock.add(agent.liteLLMTokenId);
    }
    if (tokensToBlock.size === 0) {
      logStep("block_litellm_key", "skipped_not_found");
    } else {
      const keyStartedAt = Date.now();
      await Promise.all(
        [...tokensToBlock].map(async (tokenId) => {
          try {
            await this.litellm.blockKey(tokenId);
          } catch (error) {
            if (isResourceNotFoundError(error)) {
              logStep("block_litellm_key", "skipped_not_found", {
                ...serializeError(error),
              });
              return;
            }
            throw error;
          }
        }),
      );
      logStep("block_litellm_key", "completed", {
        keyCount: tokensToBlock.size,
        durationMs: Date.now() - keyStartedAt,
      });
    }
    const finalizedAt = new Date().toISOString();
    if (binding?.status === "ACTIVE") {
      await this.store.saveModelRoutingBinding({
        ...binding,
        status: "REVOKED",
        revokedAt: finalizedAt,
      });
      logStep("revoke_routing_binding", "completed");
    } else {
      logStep("revoke_routing_binding", "skipped_not_found");
    }
    const detachedMemory = await this.memories.detachFromAgent(id, "control-worker");
    logStep("detach_memory", detachedMemory ? "completed" : "skipped_not_found");
    await this.closeInstanceAttributions(id);
    logStep("close_attributions", "completed");
    const completedAt = agent.deletionCompletedAt ?? finalizedAt;
    const { error: _previousError, ...completed } = agent;
    await this.store.save({
      ...completed,
      ...(agent.liteLLMTokenId
        ? { liteLLMKeyBlockedAt: agent.liteLLMKeyBlockedAt ?? finalizedAt }
        : {}),
      modelRoutingBindingRevokedAt: finalizedAt,
      deletionCompletedAt: completedAt,
      logs: [
        ...completed.logs,
        ...(agent.liteLLMTokenId
          ? ["LiteLLM Virtual Key blocked and retained for billing reconciliation."]
          : []),
        "Instance deletion completed.",
      ].slice(-100),
      updatedAt: finalizedAt,
    });
    if (operationId) {
      await this.lifecycle.recordStage(
        operationId,
        "READY",
        "Instance deletion completed.",
      );
    }
    logStep("completed", "completed", {
      durationMs: Date.now() - deleteStartedAt,
    });
  }

  async recordDeletionFailure(
    id: string,
    error: unknown,
    operationId?: string,
  ): Promise<void> {
    const current = await this.store.getIncludingDeleted(id);
    if (!current) return;
    const message = error instanceof Error ? error.message : String(error);
    const logs = current.logs.filter(
      (line) => !line.startsWith("Deletion retry pending:"),
    );
    await this.store.save({
      ...current,
      status: "DESTROYING",
      error: `Runtime cleanup is retrying: ${message}`,
      logs: [...logs, `Deletion retry pending: ${message}`].slice(-100),
      updatedAt: new Date().toISOString(),
    });
    if (operationId) {
      await this.lifecycle.recordFailure(operationId, error, false);
    }
  }

  private scheduleSandboxReload(
    instanceId: string,
    sandboxName: string,
    actor: string,
  ): void {
    const reloadFn = this.runner.reloadSandboxSkills;
    if (!reloadFn) return;
    void (async () => {
      try {
        const runtimeTarget = await this.runnerRuntimeTarget();
        const reload = await reloadFn(sandboxName, runtimeTarget);
        const latest = await this.store.get(instanceId);
        if (!latest) return;
        await this.store.save({
          ...latest,
          updatedAt: new Date().toISOString(),
          logs: [
            ...latest.logs,
            `Runtime synced in Sandbox by ${actor} (${reload.skills.length} Skills${reload.restarted ? ", Fabric reloaded in-place" : ""}).`,
          ],
        });
      } catch (reloadErr) {
        const latest = await this.store.get(instanceId).catch(() => undefined);
        if (!latest) return;
        await this.store
          .save({
            ...latest,
            updatedAt: new Date().toISOString(),
            logs: [
              ...latest.logs,
              `Background Sandbox reload skipped: ${reloadErr instanceof Error ? reloadErr.message : String(reloadErr)}`,
            ],
          })
          .catch(() => undefined);
      }
    })();
  }

  async updateCapabilities(
    id: string,
    input: {
      skillIds?: string[];
      mcpServerIds?: string[];
      knowledgeSourceIds?: string[];
      durableMemoryId?: string | null;
    },
    actor: string,
  ): Promise<{
    instance: Agent;
    reloadScheduled?: boolean;
    reload?: { status: string; platform?: string; skills: string[]; restarted: boolean };
  }> {
    const current = await this.store.get(id);
    if (!current) throw new Error("Agent Instance not found.");
    const catalog = await this.catalog.catalog();

    assertCatalogResourceIds(
      input.skillIds,
      catalog.skills,
      ([missing]) => `Skill "${missing}" is not available in this Project catalog.`,
    );
    assertCatalogResourceIds(
      input.mcpServerIds,
      catalog.mcpServers,
      ([missing]) => `MCP Server "${missing}" is not registered in this Project.`,
    );
    assertCatalogResourceIds(
      input.knowledgeSourceIds,
      catalog.vectorDatabases,
      ([missing]) => `Vector Database "${missing}" is not registered in this Project.`,
    );

    let nextDurableMemoryId = current.durableMemoryId;
    let nextMemory = current.memory;
    const memoryChanged =
      input.durableMemoryId !== undefined &&
      (input.durableMemoryId ?? undefined) !== current.durableMemoryId;

    if (memoryChanged) {
      if (current.durableMemoryId) {
        await this.memories.detachFromAgent(id, actor);
      }
      if (input.durableMemoryId) {
        const durableRuntime = current.agentPlatform;
        const rebindKey = `rebind:${id}:${input.durableMemoryId}:${Date.now()}`;
        const resolved = await this.memories.resolveForAgent({
          actorId: actor,
          displayName: current.name,
          existingMemoryId: input.durableMemoryId,
          instanceId: id,
          requestIdempotencyKey: rebindKey,
        });
        await this.memories.bindToAgent({
          actorId: actor,
          instanceId: id,
          memoryId: resolved.memory.id,
          requestIdempotencyKey: rebindKey,
          runtimeType: durableRuntime,
        });
        nextDurableMemoryId = resolved.memory.id;
        nextMemory = undefined;
      } else {
        nextDurableMemoryId = undefined;
        nextMemory = { mode: "native", citations: "auto" };
      }
    }

    const normalizedSkillIds = normalizeInstanceSkillIds(
      input.skillIds ?? current.skillIds,
      current.agentPlatform,
      Boolean(nextDurableMemoryId),
    );

    const nextMcpServerIds = input.mcpServerIds
      ? [...new Set(input.mcpServerIds)]
      : (current.mcpServerIds ?? []);
    const nextKnowledgeSourceIds = input.knowledgeSourceIds
      ? [...new Set(input.knowledgeSourceIds)]
      : (current.knowledgeSourceIds ?? []);

    const { durableMemoryId: _oldMemId, memory: _oldMem, ...baseCurrent } = current;
    const candidate: Agent = {
      ...baseCurrent,
      skillIds: normalizedSkillIds,
      mcpServerIds: nextMcpServerIds,
      knowledgeSourceIds: nextKnowledgeSourceIds,
      ...(nextDurableMemoryId ? { durableMemoryId: nextDurableMemoryId } : {}),
      ...(nextMemory ? { memory: nextMemory } : {}),
      updatedAt: new Date().toISOString(),
      logs: [
        ...current.logs,
        `Capabilities updated by ${actor} (${normalizedSkillIds.length} Skills, ${nextMcpServerIds.length} MCP Servers, ${nextKnowledgeSourceIds.length} Vector DBs, ${nextDurableMemoryId ? "Durable Memory" : "Native Memory"}).`,
      ],
    };

    const mcpChanged =
      input.mcpServerIds !== undefined &&
      (nextMcpServerIds.length !== (current.mcpServerIds?.length ?? 0) ||
        nextMcpServerIds.some((mid) => !(current.mcpServerIds ?? []).includes(mid)));

    const saved = await this.store.save(candidate);
    const needsRuntimeReload =
      input.skillIds !== undefined || memoryChanged || mcpChanged;
    const reloadScheduled = Boolean(
      saved.status === "READY" &&
        needsRuntimeReload &&
        this.runner.reloadSandboxSkills,
    );
    if (reloadScheduled) {
      this.scheduleSandboxReload(saved.id, saved.sandboxName, actor);
    }

    return { instance: saved, reloadScheduled };
  }

  async updateSkills(
    id: string,
    skillIds: string[],
    actor: string,
  ): Promise<{
    instance: Agent;
    reload?: { status: string; platform?: string; skills: string[]; restarted: boolean };
  }> {
    const current = await this.store.get(id);
    if (!current) throw new Error("Agent Instance not found.");
    const catalog = await this.catalog.catalog();
    assertCatalogResourceIds(
      skillIds,
      catalog.skills,
      ([missing]) => `Skill "${missing}" is not available in this Project catalog.`,
    );
    const normalizedSkillIds = normalizeInstanceSkillIds(
      skillIds,
      current.agentPlatform,
      Boolean(current.durableMemoryId),
    );
    const updatedAt = new Date().toISOString();
    let saved = await this.store.save({
      ...current,
      skillIds: normalizedSkillIds,
      updatedAt,
      logs: [
        ...current.logs,
        `Skills updated (${normalizedSkillIds.length}) by ${actor}.`,
      ],
    });
    let reload:
      | { status: string; platform?: string; skills: string[]; restarted: boolean }
      | undefined;
    if (saved.status === "READY" && this.runner.reloadSandboxSkills) {
      const runtimeTarget = await this.runnerRuntimeTarget();
      reload = await this.runner.reloadSandboxSkills(saved.sandboxName, runtimeTarget);
      saved = await this.store.save({
        ...saved,
        updatedAt: new Date().toISOString(),
        logs: [
          ...saved.logs,
          `Skills reloaded in Sandbox (${reload.skills.length} installed${reload.restarted ? ", Fabric reloaded" : ""}).`,
        ],
      });
    }
    return { instance: saved, ...(reload ? { reload } : {}) };
  }

  async reloadSkills(
    id: string,
    actor: string,
  ): Promise<{
    instance: Agent;
    reloadScheduled: boolean;
  }> {
    const current = await this.store.get(id);
    if (!current) throw new Error("Agent Instance not found.");
    if (current.status !== "READY") {
      throw new Error("Agent must be READY to sync capabilities dynamically.");
    }
    if (!this.runner.reloadSandboxSkills) {
      throw new Error("Dynamic runtime sync is not available for this runner.");
    }
    this.scheduleSandboxReload(current.id, current.sandboxName, actor);
    return { instance: current, reloadScheduled: true };
  }

  async getResources(id: string): Promise<InstanceResourcesSnapshot> {
    const current = await this.store.get(id);
    if (!current) throw new Error("Agent Instance not found.");
    const runtimeTarget = await this.runnerRuntimeTarget();
    const openShellTarget = runtimeTarget ? resolveOpenShellTarget(runtimeTarget) : undefined;
    const namespace = runtimeTarget?.namespace || this.store.projectId;
    return collectInstanceResources(current, namespace, openShellTarget);
  }

  async getWorkloadIdentity(id: string): Promise<InstanceWorkloadIdentitySnapshot> {
    const current = await this.store.get(id);
    if (!current) throw new Error("Agent Instance not found.");
    const runtimeTarget = await this.runnerRuntimeTarget();
    const openShellTarget = runtimeTarget ? resolveOpenShellTarget(runtimeTarget) : undefined;
    const namespace = runtimeTarget?.namespace || this.store.projectId;
    return collectInstanceWorkloadIdentity(current, namespace, openShellTarget);
  }

  async getProjectWorkloadIdentity(): Promise<ProjectWorkloadIdentitySnapshot> {
    const [instances, runtimeTarget] = await Promise.all([
      this.store.list(),
      this.runnerRuntimeTarget(),
    ]);
    const namespace = runtimeTarget?.namespace || this.store.projectId;
    return collectProjectWorkloadIdentity(namespace, instances);
  }

  async updateAccessPolicies(
    id: string,
    accessPolicyIds: string[],
    actor: string,
  ): Promise<Agent> {
    const current = await this.store.get(id);
    if (!current) throw new Error("Agent Instance not found.");
    await this.accessPolicies.assertActivePolicyIds(accessPolicyIds);
    const next = {
      ...current,
      accessPolicyIds,
      updatedAt: new Date().toISOString(),
      logs: [...current.logs, `Access Policies updated by ${actor}.`],
    };
    await this.store.replaceAgentAccessPolicies(id, accessPolicyIds, actor);
    return this.store.save(next);
  }

  private async modelKeyRouting(routing: ModelRouting): Promise<{
    models: string[];
    runtimeModel: string;
    keyConfiguration: Pick<
      LiteLLMInstanceServiceAccountInput,
      "aliases" | "routerSettings"
    >;
  }> {
    if (routing.routingPolicy.mode !== "SINGLE") {
      return {
        models: [routing.publicModelAlias],
        runtimeModel: routing.publicModelAlias,
        keyConfiguration: {},
      };
    }
    const deployments = await Promise.all([
      this.store.getModelDeployment(routing.routingPolicy.modelDeploymentId),
      ...routing.routingPolicy.fallbackModelDeploymentIds.map((id) =>
        this.store.getModelDeployment(id),
      ),
    ]);
    const missingIndex = deployments.findIndex((deployment) => !deployment);
    if (missingIndex >= 0) {
      const role = missingIndex === 0 ? "primary" : `fallback ${missingIndex}`;
      throw new Error(`The ${role} Routing deployment is unavailable.`);
    }
    const primary = deployments[0]!;
    const fallbacks = deployments.slice(1).map((deployment) => deployment!);
    const fallbackModels = fallbacks.map(
      (deployment) => deployment.litellmModelName,
    );
    return {
      // LiteLLM authorizes the resolved target of a key-scoped alias. Keep the
      // runtime on the stable Routing identity, granting only its primary model.
      models: [primary.litellmModelName],
      runtimeModel: routing.publicModelAlias,
      keyConfiguration: {
        aliases: {
          [routing.publicModelAlias]: primary.litellmModelName,
        },
        routerSettings: {
          num_retries: routing.routingPolicy.retries,
          ...(fallbackModels.length
            ? { fallbacks: [{ [primary.litellmModelName]: fallbackModels }] }
            : {}),
        },
      },
    };
  }

  private async resolveMemory(
    agentPlatform: CreateInstanceInput["agentPlatform"],
    memory: AgentMemoryConfiguration | undefined,
  ): Promise<{
    runtime?: NonNullable<CreateSandboxInput["memory"]>;
  }> {
    if (!memory) return {};
    if (
      getAgentPlatformDefinition(agentPlatform).capabilities.memory === "none"
    ) {
      throw new Error("This Agent does not support Instance-native Memory.");
    }
    return { runtime: { mode: "native", citations: memory.citations } };
  }

  private async refresh(
    agent: Agent,
    preObserved?: { name: string; phase: string } | null,
    targetOverride?: RunnerRuntimeTarget,
  ): Promise<Agent> {
    if (agent.status === "DESTROYING") return agent;
    // Runtime readiness alone must not complete a provisioning retry whose
    // failed attempt already revoked the Instance's inference credential.
    if (!agent.liteLLMTokenId && agent.modelRoutingKeyFingerprint.startsWith("pending:")) {
      return agent.status === "READY"
        ? this.store.save({ ...agent, status: "PROVISIONING" })
        : agent;
    }
    if (agent.status === "FAILED" && agent.runtimePhase !== "NOT_FOUND" && !agent.liteLLMTokenId) {
      return agent;
    }
    try {
      const observed = await this.getRunnerSandbox(agent, false, preObserved, targetOverride);
      const next = applyObservedState(agent, observed);
      return next === agent ? agent : await this.store.save(next);
    } catch (error) {
      return {
        ...agent,
        logs: [
          ...agent.logs,
          `Runtime observation unavailable: ${error instanceof Error ? error.message : "unknown error"}`,
        ],
      };
    }
  }

  private async recordObservedLifecycle(
    operationId: string,
    observed: RunnerSandbox,
  ): Promise<void> {
    const stage = observed.provisioningStage
      ?? (observed.phase === "READY" ? "READY" : "RUNTIME");
    const message = observed.phase === "READY"
      ? "Agent runtime is ready."
      : observed.phase === "FAILED"
        ? "Agent runtime reported a provisioning failure."
        : `Agent provisioning reached ${stage.toLowerCase()}.`;
    await this.lifecycle.recordStage(
      operationId,
      stage,
      message,
      observed.logs,
    );
  }

  private async closeInstanceAttributions(instanceId: string): Promise<void> {
    const now = new Date();
    await this.store.database().costAttributionMappingRecord.updateMany({
      where: {
        projectId: this.store.projectId,
        instanceId,
        validTo: null,
      },
      data: { validTo: now, updatedAt: now },
    });
  }

  private async createRunnerSandbox(
    input: CreateSandboxInput,
    durableMemoryId?: string,
    hasSkills = false,
  ): Promise<RunnerSandbox> {
    const target = await this.runnerRuntimeTarget();
    const projectRuntimeBridgeToken =
      target
      && (
        getAgentPlatformDefinition(input.agentPlatform).capabilities.canDelegate
        || Boolean(durableMemoryId)
        || hasSkills
      )
      && getWorkerConfig().project_runtime_bridge.enabled
        ? signProjectRuntimeCoordinatorToken(
            {
              coordinatorInstanceId: input.instanceId,
              ...(durableMemoryId ? { memoryId: durableMemoryId } : {}),
              namespace: target.namespace,
              projectId: this.store.projectId,
            },
            getControlConfig().auth.secret,
          )
        : undefined;
    if (durableMemoryId && !projectRuntimeBridgeToken) {
      const instance = await this.store.database().agentRecord.findUnique({
        where: { projectId_id: { projectId: this.store.projectId, id: input.instanceId } },
        select: { creationIdempotencyKey: true },
      });
      if (instance?.creationIdempotencyKey?.startsWith(personalHermesKeyPrefix)) {
        throw new Error("The personal Hermes Instance requires the Project runtime bridge for Durable Memory.");
      }
    }
    const runtimeInput: CreateSandboxInput = {
      ...input,
      durableMemoryEnabled: Boolean(durableMemoryId),
      ...(projectRuntimeBridgeToken ? { projectRuntimeBridgeToken } : {}),
    };
    return target
      ? this.runner.createSandbox(runtimeInput, target)
      : this.runner.createSandbox(runtimeInput);
  }

  private async getRunnerSandbox(
    agent: Agent,
    reconcileOwnership = false,
    preObserved?: { name: string; phase: string } | null,
    targetOverride?: RunnerRuntimeTarget,
  ): Promise<RunnerSandbox> {
    const target = targetOverride ?? (await this.runnerRuntimeTarget());
    const observed = await (preObserved !== undefined
      ? this.runner.getSandbox(
          agent.sandboxName,
          agent.agentPlatform,
          target,
          agent.servingMode,
          preObserved,
        )
      : target
        ? this.runner.getSandbox(agent.sandboxName, agent.agentPlatform, target, agent.servingMode)
        : this.runner.getSandbox(agent.sandboxName, agent.agentPlatform, undefined, agent.servingMode));
    if (reconcileOwnership && target && (observed.phase === "PROVISIONING" || observed.phase === "READY")) {
      await reconcileSandboxOwnership(target.namespace, this.store.projectId, agent.sandboxName);
    }
    return observed;
  }

  private async destroyRunnerSandbox(
    agent: Agent,
    operationId?: string,
    targetOverride?: RunnerRuntimeTarget,
  ): Promise<RunnerSandbox> {
    const target = targetOverride ?? (await this.runnerRuntimeTarget());
    const context = operationId
      ? { instanceId: agent.id, operationId }
      : undefined;
    if (target) {
      return context
        ? this.runner.destroySandbox(
            agent.sandboxName,
            agent.agentPlatform,
            target,
            context,
          )
        : this.runner.destroySandbox(
            agent.sandboxName,
            agent.agentPlatform,
            target,
          );
    }
    return context
      ? this.runner.destroySandbox(
          agent.sandboxName,
          agent.agentPlatform,
          undefined,
          context,
        )
      : this.runner.destroySandbox(agent.sandboxName, agent.agentPlatform);
  }

  private async waitForRunnerProvisioning(
    agent: Agent,
    operationId?: string,
  ): Promise<RunnerSandbox> {
    const timeoutMs = getWorkerConfig().provisioning.timeoutMs;
    const deadline = Date.now() + timeoutMs;
    let lastStage: string | undefined;
    let observed: RunnerSandbox = {
      name: agent.sandboxName,
      agentPlatform: agent.agentPlatform,
      phase: "PROVISIONING",
      logs: [],
    };
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      observed = await this.getRunnerSandbox(agent, true);
      if (observed.provisioningStage && observed.provisioningStage !== lastStage) {
        lastStage = observed.provisioningStage;
        if (operationId) {
          await this.recordObservedLifecycle(operationId, observed).catch(() => undefined);
        }
      }
      if (observed.phase === "READY" || observed.phase === "FAILED") {
        return observed;
      }
    }
    throw new Error(
      `Instance provisioning did not become ready within ${Math.round(timeoutMs / 1_000)} seconds.`,
    );
  }
}
