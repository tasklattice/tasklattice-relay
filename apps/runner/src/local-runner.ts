import { randomUUID } from "node:crypto";
import {
  agentPlatformIds,
  defaultAgentPlatformId,
  harnessServingModes,
  instanceIdSchema,
  mapAgentPlatforms,
  type AgentPlatformId,
  type HarnessServingMode,
  type HttpEndpoint,
  type ProvisioningStage,
  type RunnerHealth,
  type RunnerRuntimeTarget,
  type RunnerSandbox,
  type SandboxAuditEvent,
} from "@tali/contracts";
import * as pty from "node-pty";
import { z } from "zod";
import { endpointKindForPlatform, getAgentPlatformRuntime } from "./agent-platform.js";
import type { ProvisionInput } from "./nemoclaw.js";
import {
  deleteOpenShellProvider,
  deleteOpenShellSandbox,
  deleteOpenShellWebUiEndpoint,
  ensureOpenShellWebUiEndpoint,
  getOpenShellAuditEvents,
  isOpenShellAgentRuntimeReady,
  issueOpenShellWebUiEndpoint,
  listOpenShellSandboxes,
  observeOpenShellSandbox,
  openShellBinary,
  openShellGatewayEndpoint,
  openShellKubernetesServiceCidrs,
  openShellServiceBaseUrl,
  openShellTerminalArguments,
  openShellWebUiOrigin,
  openShellWorkspace,
  provisionOpenShellSandbox,
  reloadOpenShellSandboxSkills,
  startOpenShellSandbox,
  type OpenShellSandbox,
  type ReloadSandboxSkillsResult,
} from "./openshell.js";
import { getRunnerConfig } from "./runner-config.js";
import {
  logRunnerEvent,
  serializeRunnerError,
  type RunnerLogContext,
} from "./runner-log.js";
import {
  projectTargetRoutingEnabled,
  resolveOpenShellTarget,
  runnerRuntimeTargetSchema,
  sandboxStateKey,
} from "./runtime-target.js";
import { observedOpenShellPhase } from "./sandbox-state.js";

const RESTART_COOLDOWN_MS = 5 * 60_000;
const agentPlatformSchema = z.enum(agentPlatformIds);
const sandboxNameSchema = z.string().regex(/^[a-z][a-z0-9-]{0,61}[a-z0-9]$/);
const runtimeMemorySchema = z
  .object({
    mode: z.literal("native"),
    citations: z.enum(["auto", "on", "off"]),
  })
  .strict();

const createSandboxInputSchema = z.object({
  name: sandboxNameSchema,
  agentPlatform: agentPlatformSchema.default(defaultAgentPlatformId),
  servingMode: z.enum(harnessServingModes).optional(),
  instanceName: z.string().trim().min(1).max(120).optional(),
  providerName: z.string().min(1).max(80),
  model: z.string().min(1).max(200),
  inferenceEndpoint: z.string().url(),
  systemPrompt: z.string().min(10).max(8000),
  policyYaml: z.string().min(10).max(64_000),
  apiKey: z.string().min(16).max(512).optional(),
  instanceId: instanceIdSchema,
  operationId: z.string().uuid().optional(),
  projectRuntimeBridgeToken: z
    .string()
    .regex(/^tali_prc_v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/)
    .max(2_048)
    .optional(),
  durableMemoryEnabled: z.boolean().optional(),
  mcpGatewayEnabled: z.boolean().optional(),
  sandboxImage: z.string().trim().min(3).max(500).regex(/^\S+$/).optional(),
  sandboxResources: z
    .object({
      cpu: z
        .string()
        .trim()
        .min(1)
        .max(32)
        .regex(/^(?:[1-9]\d*m|[1-9]\d*(?:\.\d+)?|0\.\d+)$/)
        .optional(),
      memory: z
        .string()
        .trim()
        .min(1)
        .max(32)
        .regex(/^[1-9]\d*(?:\.\d+)?(?:Ki|Mi|Gi|Ti|K|M|G|T)?$/)
        .optional(),
    })
    .strict()
    .optional(),
  runTelemetry: z
    .object({
      endpoint: z.string().url(),
      token: z.string().min(32).max(2_048),
    })
    .strict(),
  memory: runtimeMemorySchema.optional(),
});

export type LocalCreateSandboxInput = z.input<typeof createSandboxInputSchema>;

export interface OpenShellWebUiGatewayTarget {
  gatewayEndpoint: string;
  hostHeader: string;
}

export function resolveWebUiGatewayTarget(
  sandboxName: string,
  namespace: string,
): OpenShellWebUiGatewayTarget {
  const validName = sandboxNameSchema.parse(sandboxName);
  const target = resolveOpenShellTarget({ namespace });
  if (!target) {
    throw new Error("Project runtime target is required for Web UI routing.");
  }
  return {
    gatewayEndpoint: target.gatewayEndpoint,
    hostHeader: new URL(openShellWebUiOrigin(validName, target)).host,
  };
}

function normalizeRuntimeTarget(
  runtimeTarget?: RunnerRuntimeTarget,
): RunnerRuntimeTarget | undefined {
  if (!runtimeTarget) {
    if (projectTargetRoutingEnabled()) {
      throw new Error(
        "A Project Runtime Target is required for this operation.",
      );
    }
    return undefined;
  }
  return runnerRuntimeTargetSchema.parse(runtimeTarget);
}

const LIST_OBSERVE_CACHE_TTL_MS = 2_000;
const LIST_OBSERVE_CACHE_MAX_TARGETS = 64;

function listCacheKey(target?: { gatewayEndpoint: string; workspace: string }): string {
  return target
    ? `${target.gatewayEndpoint}|${target.workspace}`
    : `${openShellGatewayEndpoint()}|${openShellWorkspace()}`;
}

export class LocalOpenShellRunner {
  private readonly states = new Map<string, RunnerSandbox>();
  private readonly servingModes = new Map<string, HarnessServingMode>();
  private readonly activeProvisions = new Set<string>();
  private readonly provisionTasks = new Map<string, Promise<void>>();
  private readonly activeRestarts = new Set<string>();
  private readonly restartAttempts = new Map<string, number>();
  private readonly listCache = new Map<
    string,
    { expiresAt: number; sandboxes: Map<string, OpenShellSandbox> }
  >();
  private readonly listInFlight = new Map<
    string,
    Promise<Map<string, OpenShellSandbox>>
  >();
  private shuttingDown = false;

  private invalidateObservedListCache(
    target?: { gatewayEndpoint: string; workspace: string },
  ): void {
    const key = listCacheKey(target);
    this.listCache.delete(key);
    this.listInFlight.delete(key);
  }

  private mode() {
    return getRunnerConfig().server.mode;
  }

  private isOpenShell() {
    return this.mode() === "openshell-kubernetes";
  }

  private updateProvisioningStage(
    state: RunnerSandbox,
    stage: ProvisioningStage,
    message?: string,
  ): void {
    state.provisioningStage = stage;
    if (message && state.logs.at(-1) !== message) state.logs.push(message);
  }

  private async readySandboxState(
    name: string,
    agentPlatform: AgentPlatformId,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<RunnerSandbox | undefined> {
    if (agentPlatform === "codex" && this.isOpenShell()) {
      const current = await this.getSandbox(name, agentPlatform, runtimeTarget);
      return current.phase === "READY" ? current : undefined;
    }
    const key = sandboxStateKey(name, runtimeTarget);
    const local = this.states.get(key);
    if (local?.phase === "READY") return local;
    if (!this.isOpenShell()) return undefined;

    const observed = await observeOpenShellSandbox(
      name,
      resolveOpenShellTarget(runtimeTarget),
    );
    if (observed?.phase.toLowerCase() !== "ready") return undefined;
    const recovered: RunnerSandbox = {
      name,
      agentPlatform,
      phase: "READY",
      provisioningStage: "READY",
      logs: local?.logs ?? [],
    };
    this.states.set(key, recovered);
    return recovered;
  }

  private async runProvision(
    input: ProvisionInput,
    operationId: string,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<void> {
    const key = sandboxStateKey(input.name, runtimeTarget);
    const isOpenShell = this.isOpenShell();
    const openShellTarget = isOpenShell
      ? resolveOpenShellTarget(runtimeTarget)
      : undefined;
    const startedAt = Date.now();
    const logContext: RunnerLogContext = {
      instanceId: input.instanceId,
      operationId,
      sandboxName: input.name,
      agentPlatform: input.agentPlatform,
      ...(openShellTarget?.workspace
        ? { namespace: openShellTarget.workspace }
        : runtimeTarget?.namespace
          ? { namespace: runtimeTarget.namespace }
          : {}),
    };
    this.activeProvisions.add(key);
    const state = this.states.get(key);
    if (!state) {
      this.activeProvisions.delete(key);
      return;
    }
    logRunnerEvent("info", "sandbox.provision.started", {
      ...logContext,
      mode: this.mode(),
      ...(input.servingMode ? { servingMode: input.servingMode } : {}),
    });
    try {
      let httpEndpoint: RunnerSandbox["httpEndpoint"];
      const platformRuntime = getAgentPlatformRuntime(input.agentPlatform);
      const endpointKind = endpointKindForPlatform(
        input.agentPlatform,
        input.servingMode,
      );
      if (input.servingMode) {
        this.servingModes.set(key, input.servingMode);
      }
      if (this.mode() === "fixture") {
        const fixtureStages: ReadonlyArray<[ProvisioningStage, string]> = [
          ["PROVIDER", "Fixture provider configuration accepted."],
          ["SANDBOX", "Fixture Sandbox policy applied."],
          ["POD", "Fixture Kubernetes Pod created and initializing."],
          ["RUNTIME", "Fixture agent services starting inside the Pod."],
          [
            "ENDPOINT",
            endpointKind
              ? "Fixture HTTP endpoint publishing."
              : "Fixture terminal-only interaction surface confirmed.",
          ],
        ];
        const fixtureDelayMs = Number(
          process.env.NEMOCLAW_FIXTURE_PROVISION_DELAY_MS ?? "350",
        );
        for (const [stage, message] of fixtureStages) {
          this.updateProvisioningStage(state, stage, message);
          await new Promise((resolve) =>
            setTimeout(resolve, fixtureDelayMs / fixtureStages.length),
          );
        }
        if (endpointKind === "codex-app-server") {
          httpEndpoint = {
            kind: endpointKind,
            status: "READY",
            url: `http://fixture.local/${input.name}`,
          };
        }
        state.logs.push(
          "Fixture runtime accepted the provisioning request.",
          "Sandbox phase: Ready",
        );
      } else if (isOpenShell) {
        await provisionOpenShellSandbox(input, openShellTarget, {
          onStage: (stage, message) =>
            this.updateProvisioningStage(state, stage, message),
          onLog: (lines) => state.logs.push(...lines),
        });
        this.updateProvisioningStage(
          state,
          "RUNTIME",
          "Initializing agent runtime services inside the Pod.",
        );
        state.logs.push(...platformRuntime.startupLogs);
        if (endpointKind) {
          try {
            this.updateProvisioningStage(
              state,
              "ENDPOINT",
              `Publishing the ${input.agentPlatform} HTTP endpoint.`,
            );
            httpEndpoint = {
              kind: endpointKind,
              status: "READY",
              url: await ensureOpenShellWebUiEndpoint(
                input.name,
                input.agentPlatform,
                openShellTarget,
                input.servingMode,
              ),
            };
            state.logs.push(
              `${input.agentPlatform} HTTP endpoint exposed through OpenShell service routing.`,
            );
          } catch (error) {
            httpEndpoint = {
              kind: endpointKind,
              status: "UNAVAILABLE",
              reason:
                error instanceof Error
                  ? error.message
                  : `Unable to expose the ${input.agentPlatform} HTTP endpoint.`,
            };
            state.logs.push(
              `${input.agentPlatform} endpoint unavailable: ${httpEndpoint.reason}`,
            );
          }
        } else {
          this.updateProvisioningStage(
            state,
            "ENDPOINT",
            `${input.agentPlatform} is terminal-only; no browser endpoint is published.`,
          );
        }
      }

      this.states.set(key, {
        ...state,
        phase: "READY",
        provisioningStage: "READY",
        operationId,
        ...(httpEndpoint ? { httpEndpoint } : {}),
      });
      logRunnerEvent("info", "sandbox.provision.completed", {
        ...logContext,
        durationMs: Date.now() - startedAt,
        ...(httpEndpoint ? { endpointStatus: httpEndpoint.status } : {}),
      });
    } catch (error) {
      this.states.set(key, {
        ...state,
        phase: "FAILED",
        operationId,
        error: error instanceof Error ? error.message : "Provisioning failed.",
      });
      logRunnerEvent("error", "sandbox.provision.failed", {
        ...logContext,
        durationMs: Date.now() - startedAt,
        ...serializeRunnerError(error),
      });
    } finally {
      this.activeProvisions.delete(key);
    }
  }

  async createSandbox(
    rawInput: LocalCreateSandboxInput,
    rawTarget?: RunnerRuntimeTarget,
  ): Promise<RunnerSandbox> {
    if (this.shuttingDown) {
      throw new Error("Embedded OpenShell runner is draining for shutdown.");
    }
    const parsedInput = createSandboxInputSchema.parse(rawInput);
    const runtimeTarget = normalizeRuntimeTarget(rawTarget);
    if (this.isOpenShell()) resolveOpenShellTarget(runtimeTarget);

    const input: ProvisionInput = {
      name: parsedInput.name,
      agentPlatform: parsedInput.agentPlatform,
      ...(parsedInput.servingMode ? { servingMode: parsedInput.servingMode } : {}),
      ...(parsedInput.instanceName ? { instanceName: parsedInput.instanceName } : {}),
      providerName: parsedInput.providerName,
      model: parsedInput.model,
      inferenceEndpoint: parsedInput.inferenceEndpoint,
      systemPrompt: parsedInput.systemPrompt,
      policyYaml: parsedInput.policyYaml,
      ...(parsedInput.apiKey ? { apiKey: parsedInput.apiKey } : {}),
      ...(parsedInput.projectRuntimeBridgeToken
        ? { projectRuntimeBridgeToken: parsedInput.projectRuntimeBridgeToken }
        : {}),
      ...(parsedInput.durableMemoryEnabled !== undefined
        ? { durableMemoryEnabled: parsedInput.durableMemoryEnabled }
        : {}),
      ...(parsedInput.mcpGatewayEnabled !== undefined
        ? { mcpGatewayEnabled: parsedInput.mcpGatewayEnabled }
        : {}),
      ...(parsedInput.sandboxImage
        ? { sandboxImage: parsedInput.sandboxImage }
        : {}),
      ...(parsedInput.sandboxResources
        ? { sandboxResources: parsedInput.sandboxResources }
        : {}),
      ...(parsedInput.memory ? { memory: parsedInput.memory } : {}),
      ...(parsedInput.operationId ? { operationId: parsedInput.operationId } : {}),
      instanceId: parsedInput.instanceId,
      runTelemetry: parsedInput.runTelemetry,
    };

    const key = sandboxStateKey(input.name, runtimeTarget);
    if (this.states.has(key)) {
      throw new Error("Sandbox already exists.");
    }

    const operationId = parsedInput.operationId ?? randomUUID();
    const state: RunnerSandbox = {
      name: input.name,
      agentPlatform: input.agentPlatform,
      phase: "PROVISIONING",
      provisioningStage: "QUEUED",
      operationId,
      logs: ["OpenShell sandbox provisioning queued."],
    };
    const openShellTarget = resolveOpenShellTarget(runtimeTarget);
    this.invalidateObservedListCache(openShellTarget);
    this.states.set(key, state);
    const task = this.runProvision(input, operationId, runtimeTarget).finally(
      () => {
        this.provisionTasks.delete(key);
        this.invalidateObservedListCache(openShellTarget);
      },
    );
    this.provisionTasks.set(key, task);
    return state;
  }

  async listObservedSandboxes(
    rawTarget?: RunnerRuntimeTarget,
  ): Promise<Map<string, OpenShellSandbox>> {
    const runtimeTarget = normalizeRuntimeTarget(rawTarget);
    if (!this.isOpenShell()) {
      return new Map();
    }
    const openShellTarget = resolveOpenShellTarget(runtimeTarget);
    const cacheKey = listCacheKey(openShellTarget);
    const now = Date.now();
    const cached = this.listCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return new Map(cached.sandboxes);
    }
    const pending = this.listInFlight.get(cacheKey);
    if (pending) {
      return new Map(await pending);
    }
    const fetchPromise = listOpenShellSandboxes(openShellTarget).then((sandboxes) => {
      const map = new Map(sandboxes.map((sandbox) => [sandbox.name, sandbox]));
      if (this.listCache.size >= LIST_OBSERVE_CACHE_MAX_TARGETS) {
        const oldestKey = this.listCache.keys().next().value;
        if (oldestKey) this.listCache.delete(oldestKey);
      }
      this.listCache.set(cacheKey, {
        expiresAt: Date.now() + LIST_OBSERVE_CACHE_TTL_MS,
        sandboxes: map,
      });
      return map;
    });
    this.listInFlight.set(cacheKey, fetchPromise);
    try {
      return new Map(await fetchPromise);
    } finally {
      if (this.listInFlight.get(cacheKey) === fetchPromise) {
        this.listInFlight.delete(cacheKey);
      }
    }
  }

  async getSandbox(
    name: string,
    agentPlatform: AgentPlatformId = defaultAgentPlatformId,
    rawTarget?: RunnerRuntimeTarget,
    servingMode?: HarnessServingMode,
    preObserved?: OpenShellSandbox | null,
  ): Promise<RunnerSandbox> {
    const runtimeTarget = normalizeRuntimeTarget(rawTarget);
    const key = sandboxStateKey(name, runtimeTarget);
    const effectiveServingMode = servingMode ?? this.servingModes.get(key);
    if (servingMode) this.servingModes.set(key, servingMode);
    const isOpenShell = this.isOpenShell();
    const openShellTarget = isOpenShell
      ? resolveOpenShellTarget(runtimeTarget)
      : undefined;
    const local = this.states.get(key);

    if (
      (!isOpenShell && local?.phase === "FAILED") ||
      this.mode() === "fixture" ||
      this.activeProvisions.has(key) ||
      this.activeRestarts.has(key)
    ) {
      return local ?? { name, agentPlatform, phase: "NOT_FOUND", logs: [] };
    }

    const observed =
      preObserved !== undefined
        ? (preObserved ?? undefined)
        : await observeOpenShellSandbox(name, openShellTarget);
    const observedPhase = observed?.phase?.toLowerCase();
    if (
      observedPhase === "stopped" &&
      !this.shuttingDown &&
      local?.phase !== "DESTROYING" &&
      Date.now() - (this.restartAttempts.get(key) ?? 0) >= RESTART_COOLDOWN_MS
    ) {
      this.restartAttempts.set(key, Date.now());
      this.activeRestarts.add(key);
      const restarting: RunnerSandbox = {
        name,
        agentPlatform,
        phase: "PROVISIONING",
        provisioningStage: "POD",
        ...(local?.operationId ? { operationId: local.operationId } : {}),
        logs: [
          ...(local?.logs ?? []),
          "OpenShell sandbox stopped; restarting...",
        ],
      };
      this.states.set(key, restarting);
      this.invalidateObservedListCache(openShellTarget);
      void startOpenShellSandbox(name, openShellTarget).then(
        () => {
          this.activeRestarts.delete(key);
          this.invalidateObservedListCache(openShellTarget);
        },
        (error) => {
          this.activeRestarts.delete(key);
          const current = this.states.get(key) ?? restarting;
          this.states.set(key, {
            name,
            agentPlatform,
            phase: "FAILED",
            ...(current.operationId
              ? { operationId: current.operationId }
              : {}),
            logs: [...current.logs, "OpenShell sandbox restart failed."],
            error:
              error instanceof Error
                ? error.message
                : "OpenShell sandbox restart failed.",
          });
        },
      );
      return restarting;
    }

    const sandboxPhase = observedOpenShellPhase(observed?.phase, local);
    // Control observes the Sandbox in a different process from the provisioning
    // Worker. OpenShell's Ready phase only describes the Sandbox boundary.
    // On direct single-sandbox checks / terminal attach (preObserved === undefined),
    // always run a live Fabric check. On batch list views, once observed READY,
    // avoid N SSH exec probes per page refresh until phase changes.
    const needsLiveFabricCheck =
      agentPlatform === "codex"
      && sandboxPhase === "READY"
      && !(preObserved !== undefined && local?.phase === "READY");
    const fabricStarting = needsLiveFabricCheck
      && !await isOpenShellAgentRuntimeReady(name, agentPlatform, openShellTarget);
    const phase = fabricStarting ? "PROVISIONING" : sandboxPhase;
    let httpEndpoint = fabricStarting ? undefined : local?.httpEndpoint;
    const endpointKind = endpointKindForPlatform(
      agentPlatform,
      effectiveServingMode,
    );
    if (
      phase === "READY" &&
      endpointKind &&
      httpEndpoint?.status !== "READY"
    ) {
      try {
        httpEndpoint = {
          kind: endpointKind,
          status: "READY",
          url: await ensureOpenShellWebUiEndpoint(
            name,
            agentPlatform,
            openShellTarget,
            effectiveServingMode,
          ),
        };
      } catch (error) {
        httpEndpoint = {
          kind: endpointKind,
          status: "UNAVAILABLE",
          reason:
            error instanceof Error
              ? error.message
              : `Unable to expose the ${agentPlatform} HTTP endpoint.`,
        };
      }
    }

    const failureMessage =
      phase === "FAILED"
        ? local?.error ??
          (observed?.phase
            ? `OpenShell sandbox entered ${observed.phase} state.`
            : undefined)
        : undefined;
    const provisioningStage = phase === "READY" ? "READY"
      : fabricStarting ? "RUNTIME"
      : local?.provisioningStage ?? (phase === "PROVISIONING" ? "POD" : undefined);
    const next: RunnerSandbox = {
      name,
      agentPlatform,
      phase,
      ...(provisioningStage ? { provisioningStage } : {}),
      ...(local?.operationId ? { operationId: local.operationId } : {}),
      logs: local?.logs ?? [],
      ...(failureMessage ? { error: failureMessage } : {}),
      ...(httpEndpoint ? { httpEndpoint } : {}),
    };
    if (phase === "NOT_FOUND") {
      this.states.delete(key);
      this.servingModes.delete(key);
    } else this.states.set(key, next);
    return next;
  }

  async getSandboxInteraction(
    name: string,
    agentPlatform: AgentPlatformId,
    subject: string,
    rawTarget?: RunnerRuntimeTarget,
  ): Promise<HttpEndpoint> {
    const validName = sandboxNameSchema.parse(name);
    const runtimeTarget = normalizeRuntimeTarget(rawTarget);
    const isOpenShell = this.isOpenShell();
    const openShellTarget = isOpenShell
      ? resolveOpenShellTarget(runtimeTarget)
      : undefined;
    const state = await this.readySandboxState(
      validName,
      agentPlatform,
      runtimeTarget,
    );
    if (!state) {
      throw new Error(
        "Web UI access is available only when the Sandbox is ready.",
      );
    }
    const platformRuntime = getAgentPlatformRuntime(agentPlatform);
    if (!platformRuntime.endpointKind) {
      throw new Error(
        `${agentPlatform} is a terminal-only Agent and does not publish a Web UI endpoint.`,
      );
    }
    if (!isOpenShell) {
      return (
        state.httpEndpoint ?? {
          kind: platformRuntime.endpointKind,
          status: "UNAVAILABLE",
          reason: "The active runtime does not publish a Web UI endpoint.",
        }
      );
    }
    try {
      return {
        kind: platformRuntime.endpointKind,
        status: "READY",
        url: await issueOpenShellWebUiEndpoint(
          validName,
          agentPlatform,
          subject,
          openShellTarget,
        ),
      };
    } catch (error) {
      return {
        kind: platformRuntime.endpointKind,
        status: "UNAVAILABLE",
        reason:
          error instanceof Error
            ? error.message
            : `Unable to issue ${agentPlatform} Web UI access.`,
      };
    }
  }

  async getSandboxAudit(
    name: string,
    rawTarget?: RunnerRuntimeTarget,
  ): Promise<SandboxAuditEvent[]> {
    const runtimeTarget = normalizeRuntimeTarget(rawTarget);
    if (!this.isOpenShell()) return [];
    return getOpenShellAuditEvents(name, resolveOpenShellTarget(runtimeTarget));
  }

  async reloadSandboxSkills(
    name: string,
    rawTarget?: RunnerRuntimeTarget,
  ): Promise<ReloadSandboxSkillsResult> {
    if (!this.isOpenShell()) {
      return { status: "reloaded", skills: [], restarted: false };
    }
    const runtimeTarget = normalizeRuntimeTarget(rawTarget);
    const openShellTarget = resolveOpenShellTarget(runtimeTarget);
    return reloadOpenShellSandboxSkills(name, openShellTarget);
  }

  async destroySandbox(
    name: string,
    agentPlatform: AgentPlatformId = defaultAgentPlatformId,
    rawTarget?: RunnerRuntimeTarget,
    context?: { instanceId?: string; operationId?: string },
  ): Promise<RunnerSandbox> {
    const startedAt = Date.now();
    const runtimeTarget = normalizeRuntimeTarget(rawTarget);
    const key = sandboxStateKey(name, runtimeTarget);
    const isOpenShell = this.isOpenShell();
    const openShellTarget = isOpenShell
      ? resolveOpenShellTarget(runtimeTarget)
      : undefined;
    const logContext: RunnerLogContext = {
      ...(context?.instanceId ? { instanceId: context.instanceId } : {}),
      ...(context?.operationId ? { operationId: context.operationId } : {}),
      sandboxName: name,
      agentPlatform,
      ...(openShellTarget?.workspace
        ? { namespace: openShellTarget.workspace }
        : runtimeTarget?.namespace
          ? { namespace: runtimeTarget.namespace }
          : {}),
    };
    const current = this.states.get(key) ?? {
      name,
      agentPlatform,
      phase: "DESTROYING" as const,
      logs: [],
    };
    this.states.set(key, { ...current, phase: "DESTROYING" });
    logRunnerEvent("info", "sandbox.delete.started", {
      ...logContext,
      mode: this.mode(),
    });
    try {
      if (isOpenShell) {
        const endpointKind = endpointKindForPlatform(
          agentPlatform,
          this.servingModes.get(key),
        );
        if (endpointKind || agentPlatform === "codex") {
          await deleteOpenShellWebUiEndpoint(name, openShellTarget, logContext);
        }
        await deleteOpenShellSandbox(name, openShellTarget, logContext);
        await deleteOpenShellProvider(name, openShellTarget, logContext);
      }
      this.states.delete(key);
      this.servingModes.delete(key);
      this.activeRestarts.delete(key);
      this.restartAttempts.delete(key);
      this.invalidateObservedListCache(openShellTarget);
      logRunnerEvent("info", "sandbox.delete.completed", {
        ...logContext,
        durationMs: Date.now() - startedAt,
      });
      return {
        name,
        agentPlatform,
        phase: "NOT_FOUND",
        logs: [...current.logs, "Sandbox destroyed."],
      };
    } catch (error) {
      logRunnerEvent("error", "sandbox.delete.failed", {
        ...logContext,
        durationMs: Date.now() - startedAt,
        ...serializeRunnerError(error),
      });
      throw error;
    }
  }

  async getHealth(): Promise<RunnerHealth> {
    const isOpenShell = this.isOpenShell();
    const config = getRunnerConfig();
    return {
      ok: true,
      mode: config.server.mode,
      runtimeImages: mapAgentPlatforms((platform) =>
        getAgentPlatformRuntime(platform.id).sandboxImage(),
      ),
      ...(isOpenShell
        ? {
            sandbox: {
              provider: "openshell" as const,
              cpu: config.openshell.sandbox.cpu ?? "1",
              memory: config.openshell.sandbox.memory ?? "2Gi",
              ...(projectTargetRoutingEnabled()
                ? {
                    gatewayEndpoint: "project-runtime-target",
                    workspace: "project-runtime-target",
                  }
                : {
                    gatewayEndpoint: openShellGatewayEndpoint(),
                    workspace: openShellWorkspace(),
                  }),
              serviceBaseUrl: openShellServiceBaseUrl(),
              kubernetesServiceCidrs: openShellKubernetesServiceCidrs(),
            },
          }
        : {}),
    };
  }

  async spawnTerminal(
    sandboxName: string,
    agentPlatform: AgentPlatformId,
    rawTarget?: RunnerRuntimeTarget,
  ): Promise<pty.IPty> {
    const validName = sandboxNameSchema.parse(sandboxName);
    const runtimeTarget = normalizeRuntimeTarget(rawTarget);
    const isOpenShell = this.isOpenShell();
    const openShellTarget = isOpenShell
      ? resolveOpenShellTarget(runtimeTarget)
      : undefined;
    const state = await this.readySandboxState(
      validName,
      agentPlatform,
      runtimeTarget,
    );
    if (!state) {
      throw new Error("OpenShell sandbox is not ready for terminal access.");
    }
    if (this.mode() === "fixture") {
      throw new Error(
        "Fixture mode cannot launch the Agent TUI and never exposes a host shell.",
      );
    }
    return pty.spawn(
      openShellBinary(),
      openShellTerminalArguments(state.name, agentPlatform, openShellTarget),
      {
        name: "xterm-256color",
        cols: 100,
        rows: 30,
        cwd: process.cwd(),
        env: Object.fromEntries(
          Object.entries(process.env).filter(
            (entry): entry is [string, string] =>
              typeof entry[1] === "string",
          ),
        ),
      },
    );
  }

  async drain(): Promise<void> {
    this.shuttingDown = true;
    await Promise.allSettled([...this.provisionTasks.values()]);
  }
}

declare global {
  var taliLocalOpenShellRunner: LocalOpenShellRunner | undefined;
}

export function getLocalOpenShellRunner(): LocalOpenShellRunner {
  globalThis.taliLocalOpenShellRunner ??= new LocalOpenShellRunner();
  return globalThis.taliLocalOpenShellRunner;
}
