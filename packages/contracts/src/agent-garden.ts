import { z } from "zod";
import { agentPlatformIds } from "./agent-platforms.js";
import {
  K8S_DNS_LABEL_MAX_LENGTH,
  createK8sResourceNameSchema,
} from "./k8s-name.js";
import {
  instanceIdSchema,
  instanceStatuses,
  optionalMcpSecretReferenceSchema,
  provisioningStages,
  requireHttpOrHttpsUrl,
  sha256DigestPattern,
} from "./shared-schemas.js";

export const agentProfileIconIds = [
  "briefcase",
  "headphones",
  "settings",
  "sparkles",
  "telescope",
  "users",
] as const;

const agentBindingIdsSchema = z.array(z.string().trim().min(1).max(160)).max(64);
const sha256StringSchema = z.string().regex(sha256DigestPattern);

const agentSpecializationCoreFields = {
  roleLabel: z.string().trim().min(2).max(120),
  description: z.string().trim().min(10).max(500),
  icon: z.enum(agentProfileIconIds),
  systemPrompt: z.string().max(8_000),
  defaultSkillIds: agentBindingIdsSchema,
  defaultMcpServerIds: agentBindingIdsSchema,
  defaultKnowledgeSourceIds: agentBindingIdsSchema,
  defaultMemoryId: z.string().uuid().nullable().optional(),
};

export const agentSpecializationDefinitionSchema = z.object({
  ...agentSpecializationCoreFields,
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(2).max(120),
  updatedAt: z.string().optional(),
});

export const agentProfileSchema = agentSpecializationDefinitionSchema.meta({
  id: "AgentProfile",
});

export const createAgentProfileSchema = z.object({
  ...agentSpecializationCoreFields,
  name: createK8sResourceNameSchema(2, K8S_DNS_LABEL_MAX_LENGTH),
  roleLabel: agentSpecializationCoreFields.roleLabel.default("Specialist"),
  icon: agentSpecializationCoreFields.icon.default("sparkles"),
  systemPrompt: agentSpecializationCoreFields.systemPrompt.default(""),
  defaultSkillIds: agentBindingIdsSchema.default([]),
  defaultMcpServerIds: agentBindingIdsSchema.default([]),
  defaultKnowledgeSourceIds: agentBindingIdsSchema.default([]),
}).strict().meta({ id: "CreateAgentProfileInput" });

export const updateAgentProfileSchema = createAgentProfileSchema.meta({
  id: "UpdateAgentProfileInput",
});

export type AgentSpecializationDefinition = z.infer<typeof agentSpecializationDefinitionSchema>;
export type AgentProfile = z.infer<typeof agentProfileSchema>;
export type CreateAgentProfileInput = z.infer<typeof createAgentProfileSchema>;
export type UpdateAgentProfileInput = z.infer<typeof updateAgentProfileSchema>;

export const agentGardenBuiltInTypeIds = [
  ...agentPlatformIds,
] as const;

export const agentGardenIntegrationTypeIds = [
  ...agentGardenBuiltInTypeIds,
  "a2a",
] as const;

export const agentGardenUsageModeIds = [
  "INTERACTIVE",
  "CALLABLE",
  "HYBRID",
] as const;

export const agentGardenUsageCapabilitiesSchema = z.object({
  interactive: z.boolean(),
  canDelegate: z.boolean(),
  acceptsDelegation: z.boolean(),
}).strict();

export const agentGardenSkillSchema = z.object({
  id: z.string().trim().min(1).max(200),
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2_000).default(""),
  tags: z.array(z.string().trim().min(1).max(80)).max(32).default([]),
}).strict();

export const agentGardenA2aProfileSchema = z.object({
  protocolBinding: z.enum(["JSONRPC", "HTTP+JSON"]),
  protocolVersion: z.literal("1.0"),
  tenant: z.string().trim().min(1).max(240).nullable(),
  streaming: z.boolean(),
  pushNotifications: z.boolean(),
  extendedAgentCard: z.boolean(),
  defaultInputModes: z.array(z.string().trim().min(1).max(200)).max(64),
  defaultOutputModes: z.array(z.string().trim().min(1).max(200)).max(64),
}).strict();

export const agentGardenVersionBundleSchema = z.object({
  type: z.literal("VERSION_BUNDLE"),
  agentId: z.string().uuid(),
  defaultVersionId: z.string().uuid(),
  versions: z.array(z.object({
    id: z.string().uuid(),
    versionNumber: z.number().int().positive(),
    contentDigest: sha256StringSchema,
    manifestDigest: sha256StringSchema,
    artifactSetDigest: sha256StringSchema,
    publishedAt: z.string().datetime(),
    instanceCount: z.number().int().nonnegative(),
  }).strict()).min(1),
}).strict();

export const agentGardenEntrySchema = z.object({
  id: z.string().trim().min(1).max(160),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().min(10).max(2_000),
  source: z.enum(["BUILT_IN", "PROJECT_DEVELOPED", "PROJECT_REGISTERED"]),
  integrationType: z.enum(agentGardenIntegrationTypeIds),
  platformLabel: z.string().trim().min(1).max(120),
  category: z.string().trim().min(2).max(80),
  owner: z.string().trim().min(1).max(120),
  tags: z.array(z.string().trim().min(1).max(80)).max(32),
  status: z.enum(["READY", "COMING_SOON", "UNCHECKED", "UNAVAILABLE"]),
  usageMode: z.enum(agentGardenUsageModeIds),
  usageCapabilities: agentGardenUsageCapabilitiesSchema,
  endpoint: z.string().trim().url().nullable(),
  agentCardUrl: z.string().trim().url().nullable(),
  a2a: agentGardenA2aProfileSchema.nullable(),
  authType: z.enum(["none", "bearer_token", "api_key"]),
  authReference: optionalMcpSecretReferenceSchema,
  internalNetworkOnly: z.boolean(),
  distribution: agentGardenVersionBundleSchema.nullable().default(null),
  configuration: z.record(z.string(), z.string()),
  skills: z.array(agentGardenSkillSchema).max(1_000),
  specializationId: z.string().trim().min(1).max(64).nullable(),
  createdAt: z.string().datetime().nullable(),
  updatedAt: z.string().datetime().nullable(),
  lastDiscoveredAt: z.string().datetime().nullable(),
  lastDiscoveryError: z.string().max(4_000).nullable(),
}).strict();

export const agentOnboardSourceTypeIds = [
  "container-image",
  "git-repository",
  "existing-agent",
  "dify-workflow",
] as const;

export const difyAppModes = ["workflow", "chatflow"] as const;
export type DifyAppMode = (typeof difyAppModes)[number];

const managedAgentIdentitySchema = z.object({
  name: z.string().trim().min(3).max(160),
  description: z.string().trim().min(10).max(2_000),
  category: z.string().trim().min(2).max(80),
  owner: z.string().trim().min(1).max(120),
  tags: z.array(z.string().trim().min(1).max(80)).max(32).default([]),
});

const containerImageReferenceSchema = z.string().trim().min(1).max(500).regex(
  /^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/,
  "Enter an OCI image reference without a URL scheme or whitespace.",
);

const containerCommandSchema = z.array(z.string().min(1).max(500)).max(64).default([]);

const agentCardPathSchema = z.string().trim().min(1).max(240).startsWith(
  "/",
  "Agent Card path must start with /.",
).refine(
  (path) => !path.includes("?") && !path.includes("#"),
  "Agent Card path cannot contain a query string or fragment.",
);

const imagePullSecretNameSchema = z.union([
  z.literal(""),
  z.string().trim().min(1).max(253).regex(
    /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/,
    "Image pull Secret name must be a lowercase Kubernetes resource name.",
  ),
]);

const callableContainerFields = {
  containerPort: z.number().int().min(1).max(65_535).default(8_080),
  agentCardPath: agentCardPathSchema.default("/.well-known/agent-card.json"),
  usageMode: z.literal("CALLABLE").default("CALLABLE"),
};

export const onboardContainerImageAgentSchema = managedAgentIdentitySchema
  .extend({
    sourceType: z.literal("container-image"),
    image: containerImageReferenceSchema,
    ...callableContainerFields,
    imagePullSecretName: imagePullSecretNameSchema.default(""),
    command: containerCommandSchema,
    args: containerCommandSchema,
  })
  .strict();

export const onboardGitRepositoryAgentSchema = managedAgentIdentitySchema
  .extend({
    sourceType: z.literal("git-repository"),
    repositoryUrl: z.string().trim().url(),
    revision: z.string().trim().min(1).max(200).default("main"),
    contextDir: z.string().trim().min(1).max(240).default("."),
    dockerfile: z.string().trim().min(1).max(240).default("Dockerfile"),
    ...callableContainerFields,
  })
  .strict()
  .superRefine((value, context) => {
    requireHttpOrHttpsUrl(value.repositoryUrl, "repositoryUrl", "Git repository URL", context);
  });

export const onboardExistingAgentSchema = managedAgentIdentitySchema
  .extend({
    sourceType: z.literal("existing-agent"),
    agentCardUrl: z.string().trim().url(),
    authType: z.enum(["none", "bearer_token", "api_key"]).default("none"),
    authReference: optionalMcpSecretReferenceSchema.default(""),
    internalNetworkOnly: z.boolean().default(false),
  })
  .strict()
  .superRefine((value, context) => {
    requireHttpOrHttpsUrl(value.agentCardUrl, "agentCardUrl", "Agent Card URL", context);
    if (value.authType !== "none" && !value.authReference) {
      context.addIssue({
        code: "custom",
        path: ["authReference"],
        message: "A Secret reference is required for this authentication type.",
      });
    }
  });

export const onboardDifyWorkflowAgentSchema = managedAgentIdentitySchema
  .extend({
    sourceType: z.literal("dify-workflow"),
    difyBaseUrl: z.string().trim().url(),
    appMode: z.enum(difyAppModes).default("workflow"),
    apiKey: z.string().trim().min(1).max(512).optional(),
    authReference: optionalMcpSecretReferenceSchema.default(""),
    inputKey: z.string().trim().min(1).max(120).default("query"),
    outputKey: z.string().trim().max(120).default(""),
    internalNetworkOnly: z.boolean().default(false),
  })
  .strict()
  .superRefine((value, context) => {
    requireHttpOrHttpsUrl(value.difyBaseUrl, "difyBaseUrl", "Dify API base URL", context);
    if (!value.apiKey && !value.authReference) {
      context.addIssue({
        code: "custom",
        path: ["apiKey"],
        message: "Provide a Dify App API Key or an existing Secret reference.",
      });
    }
  });

export const onboardAgentSchema = z.discriminatedUnion("sourceType", [
  onboardContainerImageAgentSchema,
  onboardGitRepositoryAgentSchema,
  onboardExistingAgentSchema,
  onboardDifyWorkflowAgentSchema,
]).meta({ id: "OnboardAgentInput" });

export const a2aAgentInstanceSchema = z.object({
  // External Instances are database-only UUIDs; managed Instances own a K8S workload.
  id: instanceIdSchema,
  agentId: z.string().trim().min(1).max(160),
  kind: z.literal("A2A"),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2_000),
  runtime: z.enum(["kubernetes", "external"]),
  status: z.enum(instanceStatuses),
  deletionCompletedAt: z.string().datetime().optional(),
  provisioningStage: z.enum(provisioningStages).optional(),
  runtimeNamespace: z.string().trim().min(1).max(253).nullable(),
  deploymentName: z.string().trim().min(1).max(253).nullable(),
  serviceName: z.string().trim().min(1).max(253).nullable(),
  podName: z.string().trim().min(1).max(253).nullable(),
  labelSelector: z.string().trim().min(1).max(500).nullable(),
  imageReference: z.string().trim().min(1).max(500).nullable(),
  imageDigest: z.string().trim().min(1).max(500).nullable(),
  endpoint: z.string().trim().url().nullable(),
  agentCardUrl: z.string().trim().url().nullable(),
  a2a: agentGardenA2aProfileSchema.nullable(),
  skills: z.array(agentGardenSkillSchema).max(1_000),
  createdBy: z.object({
    id: z.string().trim().min(1),
    displayName: z.string().trim().min(1),
    username: z.string().trim().min(1),
  }).strict().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  logs: z.array(z.string().max(4_000)).max(1_000),
  error: z.string().max(4_000).nullable(),
}).strict();

export const projectAgentRuntimeInstanceSchema = a2aAgentInstanceSchema
  .omit({ kind: true })
  .extend({
    kind: z.literal("PROJECT_AGENT"),
    developedAgentId: z.string().uuid(),
    versionId: z.string().uuid(),
    versionNumber: z.number().int().positive(),
    contentDigest: sha256StringSchema,
  })
  .strict();

export const agentGardenRuntimeInstanceSchema = z.union([
  a2aAgentInstanceSchema,
  projectAgentRuntimeInstanceSchema,
]);

export const agentGardenSnapshotSchema = z.object({
  agents: z.array(agentGardenEntrySchema),
  instances: z.array(agentGardenRuntimeInstanceSchema),
}).strict();

export type AgentGardenIntegrationType = (typeof agentGardenIntegrationTypeIds)[number];
export type AgentGardenUsageMode = (typeof agentGardenUsageModeIds)[number];
export type AgentGardenUsageCapabilities = z.infer<typeof agentGardenUsageCapabilitiesSchema>;
export type AgentGardenSkill = z.infer<typeof agentGardenSkillSchema>;
export type AgentGardenA2aProfile = z.infer<typeof agentGardenA2aProfileSchema>;
export type AgentGardenEntry = z.infer<typeof agentGardenEntrySchema>;
export type AgentOnboardSourceType = (typeof agentOnboardSourceTypeIds)[number];
export type OnboardContainerImageAgentInput = z.infer<typeof onboardContainerImageAgentSchema>;
export type OnboardGitRepositoryAgentInput = z.infer<typeof onboardGitRepositoryAgentSchema>;
export type OnboardExistingAgentInput = z.infer<typeof onboardExistingAgentSchema>;
export type OnboardDifyWorkflowAgentInput = z.infer<typeof onboardDifyWorkflowAgentSchema>;
export type OnboardAgentInput = z.infer<typeof onboardAgentSchema>;
export type AgentGardenSnapshot = z.infer<typeof agentGardenSnapshotSchema>;
export type AgentGardenRuntimeInstance = z.infer<typeof agentGardenRuntimeInstanceSchema>;
export type A2aAgentInstance = z.infer<typeof a2aAgentInstanceSchema>;
export type ProjectAgentRuntimeInstance = z.infer<typeof projectAgentRuntimeInstanceSchema>;

export interface AgentMarketplaceBrief {
  tagline: string;
  overview: string;
  useCases: string[];
  inputs: string[];
  outputs: string[];
  requirements: string[];
}
