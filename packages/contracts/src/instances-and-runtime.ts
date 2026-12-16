import { z } from "zod";
import {
  agentPlatformIds,
  defaultAgentPlatformId,
  getAgentPlatformDefinition,
  harnessServingModes,
  supportsHarnessServingMode,
  type AgentPlatformId,
} from "./agent-platforms.js";
import type {
  AgentCollaborationRole,
  AgentExecutionStrategy,
  AgentProductForm,
} from "./agent-domain.js";
import {
  K8S_DNS_LABEL_MAX_LENGTH,
  createK8sResourceNameSchema,
} from "./k8s-name.js";
import {
  agentMemoryConfigurationSchema,
  sandboxPolicyIdSchema,
  type SandboxPolicyId,
} from "./catalog-resources.js";
import type {
  ComplianceDomain,
  ModelRoutingCapabilities,
  ModelRoutingStatus,
} from "./providers-and-models.js";
import type {
  A2aAgentInstance,
  AgentGardenEntry,
  AgentGardenSkill,
  ProjectAgentRuntimeInstance,
} from "./agent-garden.js";
import type {
  InstanceStatus,
  ProvisioningStage,
  WebSocketSessionResponse,
} from "./shared-schemas.js";

const agentAccessPolicyIdsSchema = z
  .array(z.string().uuid())
  .min(1)
  .max(64)
  .refine(
    (ids) => new Set(ids).size === ids.length,
    "Access Policy bindings must be unique.",
  );

export const agentBudgetPresetIds = ["inherit", "light", "standard", "custom"] as const;
export const agentBudgetWindowDurations = ["5h", "1d", "7d", "30d"] as const;

export const agentBudgetConfigurationSchema = z
  .object({
    preset: z.enum(agentBudgetPresetIds).default("inherit"),
    windowBudgetUsd: z.number().positive().max(100_000).nullable().optional(),
    windowDuration: z.enum(agentBudgetWindowDurations).nullable().optional(),
    totalBudgetUsd: z.number().positive().max(1_000_000).nullable().optional(),
    rpmLimit: z.number().int().positive().max(100_000).nullable().optional(),
    tpmLimit: z.number().int().positive().max(100_000_000).nullable().optional(),
    alertThresholdPercent: z.number().int().min(50).max(99).nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.windowBudgetUsd !== undefined
      && value.windowBudgetUsd !== null
      && !value.windowDuration
    ) {
      context.addIssue({
        code: "custom",
        path: ["windowDuration"],
        message: "Select a window duration when a window budget is configured.",
      });
    }
    if (
      value.windowBudgetUsd !== undefined
      && value.windowBudgetUsd !== null
      && value.totalBudgetUsd !== undefined
      && value.totalBudgetUsd !== null
      && value.totalBudgetUsd < value.windowBudgetUsd
    ) {
      context.addIssue({
        code: "custom",
        path: ["totalBudgetUsd"],
        message: "Total quota must be greater than or equal to the window quota.",
      });
    }
  });

export type AgentBudgetPresetId = (typeof agentBudgetPresetIds)[number];
export type AgentBudgetWindowDuration = (typeof agentBudgetWindowDurations)[number];
export type AgentBudgetConfiguration = z.infer<typeof agentBudgetConfigurationSchema>;

export const createInstanceSchema = z.object({
  name: createK8sResourceNameSchema(3, K8S_DNS_LABEL_MAX_LENGTH),
  description: z.string().trim().max(300).default(""),
  runtime: z.literal("openshell"),
  agentPlatform: z.enum(agentPlatformIds).default(defaultAgentPlatformId),
  servingMode: z.enum(harnessServingModes).optional(),
  accessPolicyIds: agentAccessPolicyIdsSchema,
  policyId: sandboxPolicyIdSchema.optional(),
  modelRoutingId: z.string().trim().min(1).max(160),
  systemPrompt: z.string().trim().min(10).max(8000),
  specializationId: z.string().trim().min(1).max(64).optional(),
  skillIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  mcpServerIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  knowledgeSourceIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  memory: agentMemoryConfigurationSchema.optional(),
  durableMemoryId: z.string().uuid().optional(),
  budget: agentBudgetConfigurationSchema.optional(),
}).strict().superRefine((value, context) => {
  if (value.memory && value.durableMemoryId) {
    context.addIssue({
      code: "custom",
      path: ["memory"],
      message: "Choose either Project Durable Memory or an Instance-native Memory mode.",
    });
  }
  if (
    value.memory
    && getAgentPlatformDefinition(value.agentPlatform).capabilities.memory === "none"
  ) {
    context.addIssue({
      code: "custom",
      path: ["memory"],
      message: "This Agent does not support Instance-native Memory.",
    });
  }
  if (
    value.servingMode
    && !supportsHarnessServingMode(value.agentPlatform, value.servingMode)
  ) {
    context.addIssue({
      code: "custom",
      path: ["servingMode"],
      message: `${getAgentPlatformDefinition(value.agentPlatform).name} does not support "${value.servingMode}" serving mode.`,
    });
  }
}).meta({ id: "CreateInstanceInput" });

export const updateInstanceAccessPoliciesSchema = z.object({
  accessPolicyIds: agentAccessPolicyIdsSchema,
}).strict();

export const createInstanceLogSessionSchema = z.object({
  container: z.string().trim().min(1).max(63).optional(),
  tailLines: z.number().int().min(1).max(2_000).default(200),
  timestamps: z.boolean().default(true),
  previous: z.boolean().default(false),
}).strict();

const nullableQuotaInteger = z.number().int().min(0).max(1_000_000_000).nullable();

export const updateProjectQuotaSchema = z.object({
  hardBudgetUsd: z.number().min(0).max(10_000_000).nullable(),
  budgetDuration: z.enum(["1d", "7d", "30d"]).nullable(),
  tpmLimit: nullableQuotaInteger,
  maxInstances: nullableQuotaInteger,
  maxMcpIntegrations: nullableQuotaInteger,
  maxKnowledgeBaseIntegrations: nullableQuotaInteger,
}).strict().superRefine((value, context) => {
  if (value.hardBudgetUsd !== null && value.budgetDuration === null) {
    context.addIssue({
      code: "custom",
      path: ["budgetDuration"],
      message: "Select a reset period when a spend budget is configured.",
    });
  }
});

export type CreateInstanceInput = z.infer<typeof createInstanceSchema>;
export type UpdateInstanceAccessPoliciesInput = z.infer<typeof updateInstanceAccessPoliciesSchema>;
export type CreateInstanceLogSessionInput = z.infer<typeof createInstanceLogSessionSchema>;
export type UpdateProjectQuotaInput = z.infer<typeof updateProjectQuotaSchema>;

export interface InstanceCreator {
  id: string;
  displayName: string;
  username: string;
}

export interface Instance extends Omit<CreateInstanceInput, "policyId"> {
  schemaVersion: 2;
  id: string;
  policyId: SandboxPolicyId;
  providerAccountId: string;
  providerName: string;
  modelDeploymentId: string;
  model: string;
  modelType: "llm";
  inferenceMode: "PLATFORM_MANAGED";
  modelRoutingId: string;
  modelRoutingBindingId: string;
  modelRoutingStatus: ModelRoutingStatus;
  modelRoutingComplianceDomain: ComplianceDomain;
  modelRoutingCapabilities: ModelRoutingCapabilities;
  modelRoutingKeyFingerprint: string;
  modelRoutingLastSynchronizedAt?: string;
  budget?: AgentBudgetConfiguration | undefined;
  costKeyAlias: string;
  liteLLMTokenId?: string;
  liteLLMKeyBlockedAt?: string;
  liteLLMTeamId?: string;
  modelRoutingBindingRevokedAt?: string;
  serviceAccountId?: string;
  sandboxName: string;
  status: InstanceStatus;
  createdBy?: InstanceCreator;
  createdAt: string;
  updatedAt: string;
  deletionCompletedAt?: string;
  operationId?: string;
  runtimePhase?: string;
  provisioningStage?: ProvisioningStage;
  logs: string[];
  httpEndpoint?: HttpEndpoint;
  error?: string;
}

export type AgentInstanceRole = AgentCollaborationRole;
export type AgentInstanceRuntimeType = "OPENSHELL" | "KUBERNETES" | "EXTERNAL";

export interface AgentInstanceRuntimeView {
  type: AgentInstanceRuntimeType;
  managed: boolean;
  namespace?: string;
  workloadName?: string;
  serviceName?: string;
  podName?: string;
  imageReference?: string;
  imageDigest?: string;
}

export interface A2aAgentProtocolView {
  type: "A2A";
  version: "1.0";
  direction: Array<"CLIENT" | "SERVER">;
  binding?: "JSONRPC" | "HTTP+JSON";
  endpoint?: string;
  agentCardUrl?: string;
  agentCardStatus: "VALID" | "INVALID" | "UNCHECKED";
  lastDiscoveredAt?: string;
  lastDiscoveryError?: string;
  capabilities: {
    streaming: boolean;
    pushNotifications: boolean;
    extendedAgentCard: boolean;
    defaultInputModes: string[];
    defaultOutputModes: string[];
  };
  skills: AgentGardenSkill[];
}

export type AgentProtocolView = A2aAgentProtocolView;

export interface AgentInstanceCapabilityView {
  interactive: boolean;
  canPlan: boolean;
  canDelegate: boolean;
  acceptsDelegation: boolean;
  terminal: boolean;
  liveLogs: boolean;
}

export interface AgentInstanceObservabilityView {
  logSources: Array<"RUNTIME" | "LIFECYCLE" | "PROTOCOL" | "AUDIT">;
  terminal: {
    supported: boolean;
    reason?: string;
  };
}

interface AgentInstanceDetailBase {
  resourceType: "AGENT_INSTANCE";
  id: string;
  name: string;
  description: string;
  form: AgentProductForm;
  role: AgentInstanceRole;
  executionStrategy: AgentExecutionStrategy | null;
  status: InstanceStatus;
  platform: { id: string; name: string };
  runtimeView: AgentInstanceRuntimeView;
  protocols: AgentProtocolView[];
  capabilities: AgentInstanceCapabilityView;
  observability: AgentInstanceObservabilityView;
  createdBy?: InstanceCreator;
  createdAt: string;
  updatedAt: string;
}

export interface SupervisorAgentInstanceDetail extends AgentInstanceDetailBase {
  kind: "SUPERVISOR";
  instance: Instance;
  definition: null;
}

export interface A2aStandardAgentInstanceDetail extends AgentInstanceDetailBase {
  kind: "A2A";
  instance: A2aAgentInstance;
  definition: AgentGardenEntry;
}

export interface ProjectAgentInstanceDetail extends AgentInstanceDetailBase {
  kind: "PROJECT_AGENT";
  instance: ProjectAgentRuntimeInstance;
  definition: {
    id: string;
    slug: string;
    source: "AGENT_DEVELOPER";
    executionStrategy: AgentExecutionStrategy;
    activeVersion: {
      id: string;
      versionNumber: number;
      contentDigest: string;
    } | null;
  };
}

export type AgentInstanceDetail =
  | SupervisorAgentInstanceDetail
  | A2aStandardAgentInstanceDetail
  | ProjectAgentInstanceDetail;

export interface AgentInstanceActivityEvent {
  id: string;
  kind: "LIFECYCLE" | "CONNECTION" | "INVOCATION";
  status: "INFO" | "SUCCESS" | "WARNING" | "ERROR";
  title: string;
  description: string;
  occurredAt: string;
  coordinatorInstanceId?: string;
  requestId?: string;
  durationMs?: number;
}

export type AgentInstanceLogSessionResponse = WebSocketSessionResponse;

/**
 * Sensitive interaction material returned only after
 * CAP_AGENT_INSTANCE_INTERACT admission. It is deliberately separate from
 * the Instance configuration representation.
 */
export interface InstanceInteractionAccess {
  instanceId: string;
  status: InstanceStatus;
  httpEndpoint?: HttpEndpoint;
}

/** Runtime diagnostics disclosed only by CAP_AGENT_INSTANCE_LOG_VIEW. */
export interface InstanceRuntimeLogView {
  instanceId: string;
  logs: string[];
  error?: string;
}

export type InstanceLifecycleAction = "provision" | "delete";
export type InstanceLifecycleStatus = "queued" | "running" | "succeeded" | "failed";
export type InstanceLifecycleEventLevel = "debug" | "info" | "warning" | "error";

export interface InstanceLifecycleEvent {
  operationId: string;
  sequence: number;
  type: string;
  level: InstanceLifecycleEventLevel;
  stage?: ProvisioningStage;
  message: string;
  payload?: Record<string, unknown>;
  occurredAt: string;
}

export interface InstanceLifecycleOperation {
  id: string;
  instanceId: string;
  action: InstanceLifecycleAction;
  status: InstanceLifecycleStatus;
  stage?: ProvisioningStage;
  progress: number;
  currentMessage: string;
  errorCode?: string;
  errorSummary?: string;
  revision: number;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  updatedAt: string;
  events: InstanceLifecycleEvent[];
}

export interface InstanceCreationAccepted {
  instanceId: string;
  operation: InstanceLifecycleOperation;
}

export interface ProjectQuotaUsage {
  spendUsd: number;
  totalTokens: number;
  instances: number;
  mcpIntegrations: number;
  knowledgeBaseIntegrations: number;
}

export interface ProjectQuota {
  projectId: string;
  hardBudgetUsd: number | null;
  budgetDuration: "1d" | "7d" | "30d" | null;
  budgetPeriodStartedAt: string | null;
  budgetResetsAt: string | null;
  tpmLimit: number | null;
  maxInstances: number | null;
  maxMcpIntegrations: number | null;
  maxKnowledgeBaseIntegrations: number | null;
  litellmTeamId: string | null;
  syncStatus: "pending" | "synced" | "failed";
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  revision: number;
  usage: ProjectQuotaUsage;
}

export interface HttpEndpoint {
  kind: "openclaw-webui" | "hermes-dashboard" | "codex-app-server";
  status: "READY" | "UNAVAILABLE";
  url?: string;
  reason?: string;
}

export interface RunnerSandbox {
  name: string;
  agentPlatform: AgentPlatformId;
  phase: "PROVISIONING" | "READY" | "FAILED" | "NOT_FOUND" | "DESTROYING";
  operationId?: string;
  provisioningStage?: ProvisioningStage;
  logs: string[];
  httpEndpoint?: HttpEndpoint;
  error?: string;
}

export interface SandboxAuditEvent {
  id: string;
  timestamp: string;
  source: "gateway" | "sandbox" | "unknown";
  category: string;
  severity: "INFO" | "LOW" | "MED" | "HIGH" | "CRIT" | "UNKNOWN";
  decision: "ALLOWED" | "DENIED" | "BLOCKED" | "APPROVED" | "REJECTED" | "OBSERVED";
  summary: string;
  policy?: string;
  raw: string;
}

export interface RunnerHealth {
  ok: boolean;
  mode: string;
  runtimeImages?: Record<AgentPlatformId, string>;
  sandbox?: {
    provider: "openshell";
    cpu: string;
    memory: string;
    gatewayEndpoint: string;
    workspace: string;
    serviceBaseUrl: string;
    kubernetesServiceCidrs: string[];
    gatewayImage?: string;
    supervisorImage?: string;
    defaultImage?: string;
    defaultImagePullPolicy?: string;
    tlsDisabled?: boolean;
  };
}

export interface RuntimeStatus {
  mode: string;
  terminal: {
    available: boolean;
    kind: "nemoclaw-tui";
    transport: "openshell" | "none";
    reason?: string;
  };
}

export function supportsNemoClawTui(mode: string): boolean {
  return mode === "openshell-kubernetes";
}

export type TerminalSessionResponse = WebSocketSessionResponse;

export interface TerminalTarget {
  id: string;
  containerName: string;
  displayName?: string;
  primary: boolean;
  available: boolean;
  reason?: string;
  shells: string[];
}

export const createTerminalSessionInputSchema = z.object({
  targetId: z.string().trim().min(1).max(128),
});

export type CreateTerminalSessionInput = z.infer<typeof createTerminalSessionInputSchema>;

const terminalResizePrefix = "\u0000TALI_RESIZE:";

export interface TerminalResize {
  cols: number;
  rows: number;
}

export type TerminalClientMessage =
  | { type: "input"; data: string }
  | { type: "resize"; cols: number; rows: number }
  | { type: "invalid-control" };

export function encodeTerminalResize({ cols, rows }: TerminalResize): string {
  return `${terminalResizePrefix}${cols}:${rows}`;
}

export function parseTerminalClientMessage(input: string): TerminalClientMessage {
  if (!input.startsWith(terminalResizePrefix)) return { type: "input", data: input };
  const parts = input.slice(terminalResizePrefix.length).split(":");
  if (parts.length !== 2) return { type: "invalid-control" };
  const [colsText, rowsText] = parts;
  if (colsText === undefined || rowsText === undefined) return { type: "invalid-control" };
  const cols = Number(colsText);
  const rows = Number(rowsText);
  if (
    !Number.isInteger(cols)
    || !Number.isInteger(rows)
    || cols < 2
    || cols > 500
    || rows < 1
    || rows > 300
  ) {
    return { type: "invalid-control" };
  }
  return { type: "resize", cols, rows };
}
