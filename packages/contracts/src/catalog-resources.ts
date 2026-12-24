import { z } from "zod";
import {
  K8S_DNS_LABEL_MAX_LENGTH,
  createK8sResourceNameSchema,
} from "./k8s-name.js";
import {
  mcpSecretReferenceSchema,
  optionalMcpSecretReferenceSchema,
  sha256DigestPattern,
} from "./shared-schemas.js";
import type { VectorDatabaseDefinition } from "./knowledge-vectors.js";
import type { AgentSpecializationDefinition } from "./agent-garden.js";

export { mcpSecretReferenceSchema } from "./shared-schemas.js";

export const agentMemoryCitations = ["auto", "on", "off"] as const;

export const agentMemoryConfigurationSchema = z.object({
  mode: z.literal("native"),
  citations: z.enum(agentMemoryCitations).default("auto"),
}).strict();

export const defaultNativeAgentMemoryConfiguration =
  agentMemoryConfigurationSchema.parse({ mode: "native" });

export type AgentMemoryConfiguration = z.infer<typeof agentMemoryConfigurationSchema>;

export const sandboxPolicyIdSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens.");

export const sandboxPolicyInputSchema = z.object({
  name: createK8sResourceNameSchema(3, K8S_DNS_LABEL_MAX_LENGTH),
  description: z.string().trim().min(10).max(320),
  networkAccess: z.string().trim().min(3).max(160),
  policyYaml: z.string().trim().min(10).max(64_000),
});

export const createSandboxPolicySchema = sandboxPolicyInputSchema;
export const updateSandboxPolicySchema = sandboxPolicyInputSchema;

export type SandboxPolicyId = z.infer<typeof sandboxPolicyIdSchema>;
export type SandboxPolicyInput = z.infer<typeof sandboxPolicyInputSchema>;
export type CreateSandboxPolicyInput = z.infer<typeof createSandboxPolicySchema>;
export type UpdateSandboxPolicyInput = z.infer<typeof updateSandboxPolicySchema>;

export const skillCategories = [
  "Customer Support",
  "Data",
  "Developer Tools",
  "HR",
  "Knowledge",
  "Operations",
  "Research",
] as const;

// Historical source markers: UNSAFE means unverified in the UI. These values
// contain no source-verification evidence or risk-assessment result.
export const skillTrustLevels = [
  "BUILT_IN",
  "TRUSTED_SOURCE",
  "UNSAFE",
] as const;

export const hindsightCodingSkillId = "hindsight-coding-agent";

export const skillCompatibilityTargets = [
  "hermes",
  "openclaw",
  "codex",
  "claude-code",
] as const;

export const agentSkillsDiscoverySchemaUrl =
  "https://schemas.agentskills.io/discovery/0.2.0/schema.json" as const;

export const skillSlugSchema = z.string()
  .trim()
  .min(1)
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Skill name must be lowercase letters, numbers, and single hyphens.");

export const skillDigestSchema = z.string()
  .trim()
  .regex(sha256DigestPattern, "Skill digest must be a sha256:<64-hex> checksum.");

const uniqueCompatibleAgentsSchema = z.array(z.enum(skillCompatibilityTargets))
  .min(1)
  .max(skillCompatibilityTargets.length)
  .refine((targets) => new Set(targets).size === targets.length, {
    message: "Compatible Agent targets must be unique.",
  });

export const agentSkillDiscoveryEntrySchema = z.object({
  name: skillSlugSchema,
  type: z.enum(["archive", "skill-md"]),
  description: z.string().trim().min(1).max(1_000),
  url: z.string().trim().min(1).max(2_000),
  digest: skillDigestSchema,
  version: z.string().trim().min(1).max(40).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const agentSkillsDiscoveryIndexSchema = z.object({
  $schema: z.string().trim().url().optional(),
  skills: z.array(agentSkillDiscoveryEntrySchema).max(500),
});

export const uploadSkillBundleSchema = z.object({
  fileName: z.string().trim().min(1).max(240),
  contentBase64: z.string().min(1).max(16 * 1024 * 1024),
  version: z.string().trim().min(1).max(40).optional(),
  category: z.enum(skillCategories).optional(),
  trustLevel: z.enum(["TRUSTED_SOURCE", "UNSAFE"]).default("TRUSTED_SOURCE"),
  compatibleAgents: uniqueCompatibleAgentsSchema.optional(),
  author: z.string().trim().min(1).max(120).optional(),
});

export const importSkillsFromRegistrySchema = z.object({
  registryUrl: z.string().trim().url(),
  skillNames: z.array(skillSlugSchema).max(100).optional(),
  trustLevel: z.enum(["TRUSTED_SOURCE", "UNSAFE"]).default("TRUSTED_SOURCE"),
  compatibleAgents: uniqueCompatibleAgentsSchema.optional(),
});

export const skillDefinitionSchema = z.object({
  id: z.string().trim().min(1).max(160),
  name: z.string().trim().min(3).max(120),
  description: z.string().trim().min(10).max(500),
  problemStatement: z.string().trim().min(10).max(1_000),
  useCases: z.array(z.string().trim().min(3).max(240)).min(1).max(8),
  usageGuide: z.string().trim().min(10).max(4_000),
  author: z.string().trim().min(1).max(120),
  category: z.enum(skillCategories),
  trustLevel: z.enum(skillTrustLevels),
  compatibleAgents: uniqueCompatibleAgentsSchema,
  version: z.string().trim().min(1).max(40),
  endpoint: z.string().trim().url(),
  digest: z.string().trim().min(1).max(200),
  owner: z.string().trim().min(1).max(120),
  permissions: z.number().int().min(0).max(1_000),
  status: z.enum(["PUBLISHED", "DRAFT"]),
  updatedAt: z.string().datetime(),
});

export const createSkillDefinitionSchema = skillDefinitionSchema.omit({
  id: true,
  updatedAt: true,
});
export const updateSkillDefinitionSchema = createSkillDefinitionSchema;

export type SkillDefinition = z.infer<typeof skillDefinitionSchema>;
export type SkillTrustLevel = (typeof skillTrustLevels)[number];
export type SkillCompatibilityTarget = (typeof skillCompatibilityTargets)[number];
export type CreateSkillDefinitionInput = z.infer<typeof createSkillDefinitionSchema>;
export type UpdateSkillDefinitionInput = z.infer<typeof updateSkillDefinitionSchema>;
export type AgentSkillDiscoveryEntry = z.infer<typeof agentSkillDiscoveryEntrySchema>;
export type AgentSkillsDiscoveryIndex = z.infer<typeof agentSkillsDiscoveryIndexSchema>;
export type UploadSkillBundleInput = z.infer<typeof uploadSkillBundleSchema>;
export type ImportSkillsFromRegistryInput = z.infer<typeof importSkillsFromRegistrySchema>;

export const mcpToolAnnotationsSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  readOnlyHint: z.boolean().optional(),
  destructiveHint: z.boolean().optional(),
  idempotentHint: z.boolean().optional(),
  openWorldHint: z.boolean().optional(),
}).strict();

export const mcpToolDefinitionSchema = z.object({
  name: z.string().trim().min(1).max(200),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(4_000).optional(),
  inputSchema: z.record(z.string(), z.unknown()),
  outputSchema: z.record(z.string(), z.unknown()).optional(),
  annotations: mcpToolAnnotationsSchema.optional(),
  discoveredAt: z.string().datetime(),
});

export const mcpTransportSchema = z.enum(["http", "sse", "stdio", "openapi"]);
export const mcpAuthTypeSchema = z.enum([
  "none",
  "bearer_token",
  "api_key",
  "basic",
  "authorization",
  "oauth2",
  "aws_sigv4",
]);

export const mcpStaticHeaderSchema = z.object({
  name: z.string().trim().min(1).max(120),
  valueReference: mcpSecretReferenceSchema,
}).strict();

export const mcpEnvironmentVariableSchema = z.object({
  name: z.string().trim().regex(/^[A-Z_][A-Z0-9_]*$/).max(120),
  valueReference: mcpSecretReferenceSchema,
}).strict();

export const mcpOauthConfigurationSchema = z.object({
  flow: z.enum(["client_credentials", "authorization_code"]),
  authorizationUrl: z.string().trim().url().optional(),
  tokenUrl: z.string().trim().url().optional(),
  registrationUrl: z.string().trim().url().optional(),
}).strict();

export const mcpHostingModeSchema = z.enum(["external", "self_hosted"]);
export type McpHostingMode = z.infer<typeof mcpHostingModeSchema>;

export const selfHostedMcpPresetIdSchema = z.enum([
  "kubernetes",
  "argocd",
  "argo-workflows",
  "jupyter",
  "custom",
]);
export type SelfHostedMcpPresetId = z.infer<typeof selfHostedMcpPresetIdSchema>;

export const selfHostedMcpRuntimePhaseSchema = z.enum([
  "PROVISIONING",
  "RUNNING",
  "DEGRADED",
  "DELETING",
  "FAILED",
]);
export type SelfHostedMcpRuntimePhase = z.infer<typeof selfHostedMcpRuntimePhaseSchema>;

export const selfHostedMcpDeploymentSchema = z.object({
  presetId: selfHostedMcpPresetIdSchema,
  image: z.string().trim().min(1).max(500),
  port: z.number().int().min(1).max(65_535).default(8080),
  mcpPath: z.string().trim().regex(/^\/[a-zA-Z0-9._/-]*$/).default("/mcp"),
  readOnly: z.boolean().default(true),
  config: z.record(z.string(), z.string().max(2_000)).default({}),
  secretRefs: z.record(z.string(), mcpSecretReferenceSchema).default({}),
  /** Write-only raw secret values accepted on create/update, stored into SecretStore and stripped before persistence. */
  secretValues: z.record(z.string().regex(/^[A-Z_][A-Z0-9_]*$/), z.string().min(1).max(8_000)).optional(),
  namespace: z.string().trim().max(120).optional(),
  deploymentName: z.string().trim().max(120).optional(),
  serviceName: z.string().trim().max(120).optional(),
  phase: selfHostedMcpRuntimePhaseSchema.default("PROVISIONING"),
  desiredReplicas: z.number().int().min(0).max(10).default(1),
  readyReplicas: z.number().int().min(0).max(10).default(0),
  podName: z.string().trim().max(253).optional(),
  lastDeployedAt: z.string().datetime().nullable().optional(),
  lastError: z.string().max(4_000).nullable().optional(),
}).strict();
export type SelfHostedMcpDeployment = z.infer<typeof selfHostedMcpDeploymentSchema>;

export const selfHostedMcpRuntimeStatusSchema = z.object({
  serverId: z.string(),
  namespace: z.string(),
  deploymentName: z.string(),
  serviceName: z.string(),
  endpoint: z.string(),
  image: z.string(),
  phase: selfHostedMcpRuntimePhaseSchema,
  desiredReplicas: z.number().int(),
  readyReplicas: z.number().int(),
  podName: z.string().nullable(),
  podPhase: z.string().nullable(),
  restarts: z.number().int(),
  startedAt: z.string().nullable(),
  message: z.string().nullable(),
});
export type SelfHostedMcpRuntimeStatus = z.infer<typeof selfHostedMcpRuntimeStatusSchema>;

export const selfHostedMcpLogsSchema = z.object({
  serverId: z.string(),
  namespace: z.string(),
  podName: z.string().nullable(),
  lines: z.array(z.string()),
  truncated: z.boolean(),
});
export type SelfHostedMcpLogs = z.infer<typeof selfHostedMcpLogsSchema>;

export interface SelfHostedMcpPresetDefinition {
  id: SelfHostedMcpPresetId;
  name: string;
  defaultAlias: string;
  defaultServerName: string;
  description: string;
  brand: string;
  repositoryUrl?: string;
  defaultImage: string;
  defaultPort: number;
  defaultMcpPath: string;
  defaultReadOnly: boolean;
  defaultAuthType: "none" | "bearer_token";
}

export const selfHostedMcpPresets: readonly SelfHostedMcpPresetDefinition[] = [
  {
    id: "kubernetes",
    name: "Kubernetes MCP",
    defaultAlias: "self_k8s",
    defaultServerName: "kubernetes-mcp",
    description:
      "Deploy containers/kubernetes-mcp-server inside this Project namespace with one-click in-cluster read-only RBAC for Kubernetes and OpenShift diagnostics.",
    brand: "kubernetes",
    repositoryUrl: "https://github.com/containers/kubernetes-mcp-server",
    defaultImage: "ghcr.io/containers/kubernetes-mcp-server:v0.2.0",
    defaultPort: 8080,
    defaultMcpPath: "/mcp",
    defaultReadOnly: true,
    defaultAuthType: "none",
  },
  {
    id: "argocd",
    name: "Argo CD MCP",
    defaultAlias: "argocd",
    defaultServerName: "argocd-mcp",
    description:
      "Deploy argoproj-labs/mcp-for-argocd inside this Project namespace to inspect Argo CD applications, resource trees, logs, and sync status.",
    brand: "argo",
    repositoryUrl: "https://github.com/argoproj-labs/mcp-for-argocd",
    defaultImage: "ghcr.io/argoproj-labs/mcp-for-argocd:v0.9.1",
    defaultPort: 3000,
    defaultMcpPath: "/mcp",
    defaultReadOnly: true,
    defaultAuthType: "bearer_token",
  },
  {
    id: "argo-workflows",
    name: "Argo Workflows MCP",
    defaultAlias: "argo_workflows",
    defaultServerName: "argo-workflows-mcp",
    description:
      "Deploy pipekit/mcp-for-argo-workflows inside this Project namespace (in-cluster read-only or Argo Server) to inspect workflows, templates, and logs.",
    brand: "argo",
    repositoryUrl: "https://github.com/pipekit/mcp-for-argo-workflows",
    defaultImage: "ghcr.io/pipekit/mcp-for-argo-workflows:0.6.0",
    defaultPort: 8080,
    defaultMcpPath: "/mcp",
    defaultReadOnly: true,
    defaultAuthType: "none",
  },
  {
    id: "jupyter",
    name: "Jupyter / JupyterHub MCP",
    defaultAlias: "jupyter",
    defaultServerName: "jupyter-mcp",
    description:
      "Deploy datalayer/jupyter-mcp-server inside this Project namespace to inspect, edit, and execute notebooks on a remote Jupyter Server or JupyterHub.",
    brand: "jupyter",
    repositoryUrl: "https://github.com/datalayer/jupyter-mcp-server",
    defaultImage: "docker.io/datalayer/jupyter-mcp-server:2.2.7",
    defaultPort: 4040,
    defaultMcpPath: "/mcp",
    defaultReadOnly: false,
    defaultAuthType: "bearer_token",
  },
  {
    id: "custom",
    name: "Custom MCP Container",
    defaultAlias: "custom_mcp",
    defaultServerName: "custom-mcp",
    description:
      "Deploy any Streamable HTTP MCP container image into this Project namespace and manage its Deployment, Service, and Pod logs directly in Relay.",
    brand: "tali",
    defaultImage: "",
    defaultPort: 8080,
    defaultMcpPath: "/mcp",
    defaultReadOnly: false,
    defaultAuthType: "none",
  },
] as const;

const mcpServerConnectionFields = {
  templateId: z.string().trim().min(1).max(120).optional(),
  hostingMode: mcpHostingModeSchema.optional(),
  selfHosted: selfHostedMcpDeploymentSchema.optional(),
  name: z.string().trim().min(3).max(120),
  alias: z.string().trim().regex(/^[a-zA-Z0-9_]+$/, "Alias may contain letters, numbers, and underscores only.").max(120),
  description: z.string().trim().min(10).max(1_000),
  category: z.string().trim().min(2).max(80),
  logoUrl: z.string().trim().url().optional(),
  sourceUrl: z.string().trim().url().optional(),
  transport: mcpTransportSchema,
  endpoint: z.string().trim().url().optional(),
  specPath: z.string().trim().min(1).max(1_000).optional(),
  command: z.string().trim().min(1).max(240).optional(),
  args: z.array(z.string().max(1_000)).max(64).default([]),
  environment: z.array(mcpEnvironmentVariableSchema).max(64).default([]),
  authType: mcpAuthTypeSchema.default("none"),
  authReference: optionalMcpSecretReferenceSchema.default(""),
  oauth: mcpOauthConfigurationSchema.optional(),
  accessGroups: z.array(z.string().trim().min(1).max(120)).max(64).default([]),
  allowedTools: z.array(z.string().trim().min(1).max(200)).max(10_000).default([]),
  readOnlyTools: z.array(z.string().trim().min(1).max(200)).max(10_000).optional(),
  extraHeaders: z.array(z.string().trim().min(1).max(120)).max(64).default([]),
  staticHeaders: z.array(mcpStaticHeaderSchema).max(64).default([]),
  internalNetworkOnly: z.boolean().default(false),
};

function validateMcpServerConnection(
  value: Record<string, unknown>,
  context: z.RefinementCtx,
): void {
  const isSelfHosted = value.hostingMode === "self_hosted";
  if (isSelfHosted) {
    if (!value.selfHosted) {
      context.addIssue({
        code: "custom",
        path: ["selfHosted"],
        message: "Self-hosted deployment settings are required when hostingMode is self_hosted.",
      });
    }
    if (value.transport !== "http") {
      context.addIssue({
        code: "custom",
        path: ["transport"],
        message: "Self-hosted MCP servers must use Streamable HTTP (http) transport.",
      });
    }
  } else if (["http", "sse"].includes(String(value.transport)) && !value.endpoint) {
    context.addIssue({ code: "custom", path: ["endpoint"], message: "Endpoint is required for HTTP and SSE transports." });
  }
  if (value.transport === "openapi" && !value.specPath) {
    context.addIssue({ code: "custom", path: ["specPath"], message: "OpenAPI spec path is required." });
  }
  if (value.transport === "stdio" && (!value.command || !Array.isArray(value.args) || value.args.length === 0)) {
    context.addIssue({ code: "custom", path: ["command"], message: "Command and arguments are required for stdio transport." });
  }
  if (!isSelfHosted && value.authType !== "none" && value.authType !== "oauth2" && !value.authReference) {
    context.addIssue({ code: "custom", path: ["authReference"], message: "A Secret reference is required for this authentication type." });
  }
  if (value.authType === "oauth2" && !value.oauth) {
    context.addIssue({ code: "custom", path: ["oauth"], message: "OAuth configuration is required." });
  }
  const allowedTools = Array.isArray(value.allowedTools) ? value.allowedTools : [];
  const readOnlyTools = Array.isArray(value.readOnlyTools) ? value.readOnlyTools : [];
  if (allowedTools.length) {
    readOnlyTools.forEach((tool, index) => {
      if (!allowedTools.includes(tool)) {
        context.addIssue({
          code: "custom",
          path: ["readOnlyTools", index],
          message: "A declared read-only tool must also be allowlisted.",
        });
      }
    });
  }
}

export const mcpServerConnectionSchema = z.object(mcpServerConnectionFields).strict().superRefine(validateMcpServerConnection);

export const mcpServerDefinitionSchema = z.object({
  ...mcpServerConnectionFields,
  id: z.string().trim().min(1).max(160),
  litellmServerId: z.string().trim().min(1).max(240),
  status: z.enum(["HEALTHY", "PERMISSION_REQUIRED", "UNCHECKED", "UNAVAILABLE"]),
  tools: z.array(mcpToolDefinitionSchema).max(10_000),
  lastDiscoveryAttemptAt: z.string().datetime().nullable(),
  lastDiscoveredAt: z.string().datetime().nullable(),
  lastDiscoveryError: z.string().max(4_000).nullable(),
}).strict().superRefine(validateMcpServerConnection);

export const createMcpServerDefinitionSchema = z
  .object({
    ...mcpServerConnectionFields,
    name: createK8sResourceNameSchema(3, K8S_DNS_LABEL_MAX_LENGTH),
  })
  .strict()
  .superRefine(validateMcpServerConnection);
export const updateMcpServerDefinitionSchema = createMcpServerDefinitionSchema;

export type McpServerDefinition = z.infer<typeof mcpServerDefinitionSchema>;
export type McpServerConnection = z.infer<typeof mcpServerConnectionSchema>;
export type McpToolDefinition = z.infer<typeof mcpToolDefinitionSchema>;
export type CreateMcpServerDefinitionInput = z.infer<typeof createMcpServerDefinitionSchema>;
export type UpdateMcpServerDefinitionInput = z.infer<typeof updateMcpServerDefinitionSchema>;

export const accessPolicyStatuses = ["DRAFT", "ACTIVE"] as const;
export const accessPolicyDecisions = ["INHERIT", "ALLOW", "DENY"] as const;
export const DEFAULT_ACCESS_POLICY_ID = "00000000-0000-4000-8000-00000000da12";

export const accessPolicyToolRuleSchema = z.object({
  toolName: z.string().trim().min(1).max(200),
  decision: z.enum(accessPolicyDecisions),
}).strict();

export const accessPolicyServerRuleSchema = z.object({
  mcpServerId: z.string().trim().min(1).max(160),
  defaultDecision: z.enum(["ALLOW", "DENY"]),
  tools: z.array(accessPolicyToolRuleSchema).max(10_000).default([]),
}).strict();

const accessPolicyFields = {
  name: createK8sResourceNameSchema(3, K8S_DNS_LABEL_MAX_LENGTH),
  status: z.enum(accessPolicyStatuses),
  serverRules: z.array(accessPolicyServerRuleSchema).max(1_000),
};

export const createAccessPolicySchema = z.object({
  ...accessPolicyFields,
  status: accessPolicyFields.status.default("DRAFT"),
}).strict();

export const updateAccessPolicySchema = z.object(accessPolicyFields).partial().strict();

export type AccessPolicyStatus = (typeof accessPolicyStatuses)[number];
export type AccessPolicyDecision = (typeof accessPolicyDecisions)[number];
export type AccessPolicyToolRule = z.infer<typeof accessPolicyToolRuleSchema>;
export type AccessPolicyServerRule = z.infer<typeof accessPolicyServerRuleSchema>;
export type CreateAccessPolicyInput = z.infer<typeof createAccessPolicySchema>;
export type UpdateAccessPolicyInput = z.infer<typeof updateAccessPolicySchema>;

export const MCP_REGISTRY_SERVER_SCHEMA_URL =
  "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json";

export const mcpRegistryKeyValueInputSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(500).optional(),
  value: z.string().max(1_000).optional(),
  isRequired: z.boolean().optional(),
  isSecret: z.boolean().optional(),
  format: z.enum(["string", "number", "boolean", "filepath"]).optional(),
  default: z.string().max(500).optional(),
  placeholder: z.string().max(500).optional(),
}).passthrough();

export const mcpRegistryRemoteSchema = z.object({
  type: z.enum(["streamable-http", "sse"]),
  url: z.string().trim().url().max(1_000),
  headers: z.array(mcpRegistryKeyValueInputSchema).max(64).optional(),
}).passthrough();

export const mcpRegistryPackageArgumentSchema = z.object({
  type: z.enum(["positional", "named"]),
  name: z.string().trim().max(200).optional(),
  value: z.string().max(1_000).optional(),
  valueHint: z.string().max(200).optional(),
  description: z.string().max(500).optional(),
  isRequired: z.boolean().optional(),
}).passthrough();

export const mcpRegistryPackageSchema = z.object({
  registryType: z.enum(["npm", "pypi", "oci", "nuget", "mcpb"]),
  identifier: z.string().trim().min(1).max(400),
  version: z.string().trim().max(120).optional(),
  registryBaseUrl: z.string().trim().url().max(500).optional(),
  runtimeHint: z.string().trim().max(120).optional(),
  transport: z.object({
    type: z.enum(["stdio", "streamable-http", "sse"]),
    url: z.string().trim().url().max(1_000).optional(),
  }).passthrough(),
  packageArguments: z.array(mcpRegistryPackageArgumentSchema).max(64).optional(),
  environmentVariables: z.array(mcpRegistryKeyValueInputSchema).max(64).optional(),
}).passthrough();

export const mcpRegistryRepositorySchema = z.object({
  url: z.string().trim().url().max(500),
  source: z.string().trim().max(120).optional(),
  id: z.string().trim().max(200).optional(),
  subfolder: z.string().trim().max(200).optional(),
}).passthrough();

export const mcpRegistryServerSchema = z.object({
  $schema: z.string().trim().url().max(500).optional(),
  name: z.string().trim().min(3).max(200).regex(
    /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/,
    "Server name must follow reverse-DNS format (e.g. io.tasklattice/my-server).",
  ),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().min(1).max(1_000),
  version: z.string().trim().min(1).max(120),
  websiteUrl: z.string().trim().url().max(500).optional(),
  repository: mcpRegistryRepositorySchema.optional(),
  remotes: z.array(mcpRegistryRemoteSchema).max(16).optional(),
  packages: z.array(mcpRegistryPackageSchema).max(16).optional(),
  _meta: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

export const mcpRegistryServerResponseSchema = z.object({
  server: mcpRegistryServerSchema,
  _meta: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

export const mcpRegistryListResponseSchema = z.object({
  servers: z.array(mcpRegistryServerResponseSchema),
  metadata: z.object({
    nextCursor: z.string().optional(),
    count: z.number().int().nonnegative(),
  }).passthrough(),
}).passthrough();

export const discoverMcpRegistryInputSchema = z.object({
  registryUrl: z.string().trim().url().max(1_000),
  search: z.string().trim().max(200).optional(),
  limit: z.number().int().min(1).max(100).default(50),
}).strict();

export type McpRegistryRemote = z.infer<typeof mcpRegistryRemoteSchema>;
export type McpRegistryPackage = z.infer<typeof mcpRegistryPackageSchema>;
export type McpRegistryServer = z.infer<typeof mcpRegistryServerSchema>;
export type McpRegistryServerResponse = z.infer<typeof mcpRegistryServerResponseSchema>;
export type McpRegistryListResponse = z.infer<typeof mcpRegistryListResponseSchema>;
export type DiscoverMcpRegistryInput = z.infer<typeof discoverMcpRegistryInputSchema>;

export const resourceKindSchema = z.enum([
  "skills",
  "mcp-servers",
  "vector-databases",
]);
export type ResourceKind = z.infer<typeof resourceKindSchema>;

export interface ResourceCatalog {
  skills: SkillDefinition[];
  mcpServers: McpServerDefinition[];
  mcpRegistryServers: McpRegistryServerResponse[];
  vectorDatabases: VectorDatabaseDefinition[];
  specializations: AgentSpecializationDefinition[];
}

export interface AccessPolicy extends CreateAccessPolicyInput {
  id: string;
  revision: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  lastReconciledAt?: string;
  lastReconciliationError?: string;
}

export interface AccessPolicyVersion {
  policyId: string;
  revision: number;
  actor: string;
  summary: string;
  snapshot: AccessPolicy;
  createdAt: string;
}

export interface SandboxPolicy extends SandboxPolicyInput {
  id: SandboxPolicyId;
  enforcement: "ENFORCE";
  source: "BUILT_IN" | "CUSTOM";
  immutable: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SandboxPolicyCatalog {
  defaultPolicyId: SandboxPolicyId;
  templatePolicyYaml: string;
  policies: SandboxPolicy[];
}
