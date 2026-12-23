import {
  defaultAgentPlatformId,
  isAgentPlatformId,
  type ProjectCapability,
  type ResourceRelation,
} from "@tali/contracts";
import { durableMemoryEnabledForProject } from "../../domains/memories/durable-memory-feature";
import {
  decodePathSegments,
  matchSegments,
  type MethodSpec,
} from "../http/route-pattern";

export type RelationResolver =
  | "PROJECT"
  | "NEW_OWNER"
  | "INSTANCE"
  | "INSTANCE_COLLECTION"
  | "REGISTERED_AGENT"
  | "EXPERT_AGENT"
  | "EXPERT_AGENT_COLLECTION"
  | "TRACE"
  | "TRACE_COLLECTION";

export interface RouteCapabilityRequirement {
  capability: ProjectCapability;
  resourceType: string;
}

export interface ProjectRouteAdmissionPolicy {
  /** Route semantics consumed by conditional admission without reparsing URLs. */
  kind?: "INSTANCE_CREATE" | "AUDIT_LOG_LIST";
  relation: RelationResolver;
  /** Some product surfaces are intentionally owned by one active Project role. */
  requiredActiveRole?: "developer";
  requirements: readonly RouteCapabilityRequirement[];
  resourceId?: string;
  skipBecauseCapabilityToken?: boolean;
}

type RequirementTuple = readonly [ProjectCapability, string];

interface ProjectRouteRule {
  methods: MethodSpec;
  pattern: string;
  relation: RelationResolver;
  requirements: readonly RouteCapabilityRequirement[];
  resourceParam?: string;
  requiredActiveRole?: "developer";
  kind?: ProjectRouteAdmissionPolicy["kind"];
  skipBecauseCapabilityToken?: boolean;
}

const req = (
  capability: ProjectCapability,
  resourceType: string,
): RouteCapabilityRequirement => ({ capability, resourceType });

const toReqs = (
  items: readonly RequirementTuple[],
): readonly RouteCapabilityRequirement[] => items.map(([c, r]) => req(c, r));

function rule(
  methods: MethodSpec,
  pattern: string,
  relation: RelationResolver,
  requirements: readonly RequirementTuple[],
  options?: {
    resourceParam?: string;
    requiredActiveRole?: "developer";
    kind?: ProjectRouteAdmissionPolicy["kind"];
    skipBecauseCapabilityToken?: boolean;
  },
): ProjectRouteRule {
  return {
    methods,
    pattern,
    relation,
    requirements: toReqs(requirements),
    ...options,
  };
}

const proj = (
  methods: MethodSpec,
  pattern: string,
  capability: ProjectCapability,
  resourceType: string,
  resourceParam?: string,
  kind?: ProjectRouteAdmissionPolicy["kind"],
): ProjectRouteRule =>
  rule(methods, pattern, "PROJECT", [[capability, resourceType]], {
    ...(resourceParam ? { resourceParam } : {}),
    ...(kind ? { kind } : {}),
  });

const inst = (
  methods: MethodSpec,
  pattern: string,
  capability: ProjectCapability,
  resourceType = "AgentInstance",
): ProjectRouteRule =>
  rule(methods, pattern, "INSTANCE", [[capability, resourceType]], {
    resourceParam: "id",
  });

const dev = (
  methods: MethodSpec,
  pattern: string,
  relation: RelationResolver,
  capability: ProjectCapability,
  resourceParam?: string,
): ProjectRouteRule =>
  rule(methods, pattern, relation, [[capability, "ExpertAgent"]], {
    requiredActiveRole: "developer",
    ...(resourceParam ? { resourceParam } : {}),
  });

const mem = (
  methods: MethodSpec,
  pattern: string,
  capability: ProjectCapability,
): ProjectRouteRule => proj(methods, `memories/:id/${pattern}`, capability, "DurableMemory", "id");

const PROJECT_ROUTE_RULES: readonly ProjectRouteRule[] = [
  // Capability-token WebSocket upgrades
  rule("GET", "terminal-sessions|agent-log-sessions/:id/ws", "PROJECT", [], {
    skipBecauseCapabilityToken: true,
  }),

  // Works & personal workspaces
  proj(["GET", "POST"], "works", "CAP_PROJECT_VIEW", "Work"),
  proj("GET", "works/:id", "CAP_PROJECT_VIEW", "Work"),
  proj("POST", "works/:id/commands", "CAP_PROJECT_VIEW", "Work"),
  proj("GET", "works/:id/events", "CAP_PROJECT_VIEW", "Work"),
  proj("GET", "personal-onboarding", "CAP_PROJECT_VIEW", "PersonalOnboarding"),
  proj("POST", "personal-onboarding/connect|prepare", "CAP_PROJECT_VIEW", "PersonalOnboarding"),

  // Personal Hermes
  proj(["GET", "POST"], "personal-hermes", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj("GET", "personal-hermes/directory|memory|tools|overview", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj(["GET", "PUT"], "personal-hermes/settings", "CAP_PROJECT_SETTINGS_UPDATE", "PersonalHermesTemplate"),
  proj(["GET", "POST"], "personal-hermes/conversations", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj(["PATCH", "DELETE"], "personal-hermes/conversations/:id", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj("GET", "personal-hermes/conversations/:id/messages|timeline|feedback", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj("POST", "personal-hermes/conversations/:id/turn|feedback", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj(["GET", "POST"], "personal-hermes/schedules", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj("DELETE", "personal-hermes/schedules/:id", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj("POST", "personal-hermes/schedules/:id/action", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj("GET", "personal-hermes/schedules/:id/runs", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj(["GET", "POST"], "personal-hermes/tasks", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj(["GET", "PATCH", "DELETE"], "personal-hermes/tasks/:id", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj("GET", "personal-hermes/files", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj("GET", "personal-hermes/files/read|download", "CAP_PROJECT_VIEW", "PersonalHermes"),
  proj("POST", "personal-hermes/files/upload", "CAP_PROJECT_VIEW", "PersonalHermes"),

  // Evaluations
  proj("GET", "evaluations/datasets", "CAP_PROJECT_VIEW", "EvaluationDataset"),
  rule("POST", "evaluations/datasets", "NEW_OWNER", [["CAP_AGENT_INSTANCE_CREATE", "EvaluationDataset"]]),
  rule(["PATCH", "DELETE"], "evaluations/datasets/:id", "NEW_OWNER", [["CAP_AGENT_INSTANCE_CREATE", "EvaluationDataset"]]),
  proj("GET", "evaluations/runs", "CAP_PROJECT_VIEW", "EvaluationRun"),
  rule("POST", "evaluations/runs", "NEW_OWNER", [["CAP_AGENT_INSTANCE_CREATE", "EvaluationRun"]]),
  proj("GET", "evaluations/runs/:id/export", "CAP_PROJECT_VIEW", "EvaluationRun"),

  // Project root, members, roles, quota, initialization, overview
  proj("PATCH", "", "CAP_PROJECT_SETTINGS_UPDATE", "Project"),
  proj("DELETE", "", "CAP_PROJECT_DELETE", "Project"),
  proj("GET", "deletion-impact", "CAP_PROJECT_DELETE", "Project"),
  proj("GET", "members", "CAP_PROJECT_MEMBER_VIEW", "ProjectMember"),
  rule("POST", "members/invitations", "PROJECT", [
    ["CAP_PROJECT_MEMBER_INVITE", "ProjectMember"],
    ["CAP_PROJECT_MEMBER_ROLE_ASSIGN", "ProjectRole"],
  ]),
  proj("DELETE", "members/:id", "CAP_PROJECT_MEMBER_REMOVE", "ProjectMember", "id"),
  proj("PUT", "role", "CAP_PROJECT_VIEW", "ProjectRole"),
  proj("GET", "quota", "CAP_PROJECT_QUOTA_VIEW", "ProjectQuota"),
  proj("PUT", "quota", "CAP_PROJECT_QUOTA_UPDATE", "ProjectQuota"),
  proj("GET", "resource-operations/:id", "CAP_PROJECT_VIEW", "Project"),
  proj("GET", "initialization/check", "CAP_PROJECT_SETTINGS_UPDATE", "Project"),
  proj("POST", "initialization/reconcile|retry", "CAP_RUNTIME_OPERATION_RECONCILE", "Project"),
  proj("GET", "initialization", "CAP_PROJECT_VIEW", "Project"),
  proj("GET", "runtime", "CAP_RUNTIME_OPERATION_VIEW", "Runtime"),
  rule("GET", "overview", "PROJECT", [
    ["CAP_USAGE_VIEW", "Usage"],
    ["CAP_COST_VIEW", "Cost"],
    ["CAP_PROJECT_QUOTA_VIEW", "ProjectQuota"],
    ["CAP_AGENT_INSTANCE_CONFIG_VIEW", "AgentInstance"],
    ["CAP_AGENT_MEMORY_CONFIG_VIEW", "AgentMemory"],
    ["CAP_SKILL_VIEW", "Skill"],
    ["CAP_ACCESS_POLICY_VIEW", "AccessPolicy"],
  ]),
  rule("GET", "runtime-inventory", "INSTANCE_COLLECTION", [
    ["CAP_AGENT_INSTANCE_CONFIG_VIEW", "RuntimeInventory"],
  ]),
  proj("GET", "authorization/roles|capabilities", "CAP_PROJECT_ROLE_VIEW", "ProjectRole"),

  // Instances
  rule("GET", "instances", "INSTANCE_COLLECTION", [["CAP_AGENT_INSTANCE_CONFIG_VIEW", "AgentInstance"]]),
  rule("POST", "instances", "NEW_OWNER", [["CAP_AGENT_INSTANCE_CREATE", "AgentInstance"]], {
    kind: "INSTANCE_CREATE",
  }),
  inst("GET", "instances/:id", "CAP_AGENT_INSTANCE_CONFIG_VIEW"),
  inst("DELETE", "instances/:id", "CAP_AGENT_INSTANCE_DELETE"),
  inst("GET", "instances/:id/interaction", "CAP_AGENT_INSTANCE_INTERACT"),
  inst(["POST", "PATCH"], "instances/:id/web-ui-sessions", "CAP_AGENT_INSTANCE_INTERACT"),
  inst(["GET", "POST"], "instances/:id/service/+", "CAP_AGENT_INSTANCE_INTERACT"),
  inst("GET", "instances/:id/logs", "CAP_AGENT_INSTANCE_LOG_VIEW"),
  inst("GET", "instances/:id/operations/:opId", "CAP_AGENT_INSTANCE_LOG_VIEW"),
  inst("GET", "instances/:id/operations/:opId/events", "CAP_AGENT_INSTANCE_LOG_VIEW"),
  inst("POST", "instances/:id/log-sessions", "CAP_AGENT_INSTANCE_LOG_VIEW"),
  inst("GET", "instances/:id/resources|identity", "CAP_AGENT_INSTANCE_VIEW"),
  inst("PUT", "instances/:id/access-policies", "CAP_AGENT_INSTANCE_ACCESS_POLICY_ASSIGN"),
  inst("PUT", "instances/:id/skills|capabilities", "CAP_AGENT_INSTANCE_CREATE"),
  inst("POST", "instances/:id/reload-skills", "CAP_AGENT_INSTANCE_CREATE"),
  rule("GET", "instances/:id/audit", "INSTANCE", [
    ["CAP_AUDIT_DETAIL_VIEW", "AgentInstance"],
    ["CAP_AUDIT_SENSITIVE_CONTENT_VIEW", "AgentInstanceAudit"],
  ], { resourceParam: "id" }),
  inst("GET", "instances/:id/terminal-targets", "CAP_AGENT_INSTANCE_TERMINAL_EXEC"),
  inst("POST", "instances/:id/terminal-sessions", "CAP_AGENT_INSTANCE_TERMINAL_EXEC"),

  // Expert Agents (Developer-only)
  dev("GET", "agents", "EXPERT_AGENT_COLLECTION", "CAP_AGENT_REGISTRATION_VIEW"),
  dev("POST", "agents", "NEW_OWNER", "CAP_AGENT_REGISTRATION_CREATE"),
  dev("POST", "agents/contract-drafts|draft-tries", "NEW_OWNER", "CAP_AGENT_REGISTRATION_CREATE"),
  dev("GET", "agents/:id", "EXPERT_AGENT", "CAP_AGENT_REGISTRATION_VIEW", "id"),
  dev("PATCH", "agents/:id", "EXPERT_AGENT", "CAP_AGENT_REGISTRATION_UPDATE", "id"),
  dev("DELETE", "agents/:id", "EXPERT_AGENT", "CAP_AGENT_REGISTRATION_DELETE", "id"),
  dev("GET", "agents/:id/versions|resource-revisions|available-resources", "EXPERT_AGENT", "CAP_AGENT_REGISTRATION_VIEW", "id"),
  dev("POST", "agents/:id/test-runs|tries|publications", "EXPERT_AGENT", "CAP_AGENT_REGISTRATION_UPDATE", "id"),

  // Agent Garden
  rule("GET", "agent-garden", "INSTANCE_COLLECTION", [["CAP_AGENT_REGISTRATION_VIEW", "AgentRegistration"]]),
  rule("POST", "agent-garden/onboard", "NEW_OWNER", [
    ["CAP_AGENT_REGISTRATION_CREATE", "AgentRegistration"],
    ["CAP_AGENT_REGISTRATION_DISCOVER", "AgentRegistration"],
  ]),
  rule("POST", "agent-garden/publish-instance|cards", "NEW_OWNER", [
    ["CAP_AGENT_INSTANCE_CREATE", "AgentRegistration"],
  ]),
  rule("GET", "agent-garden/dify/:id/agent-card.json", "REGISTERED_AGENT", [
    ["CAP_AGENT_REGISTRATION_VIEW", "AgentRegistration"],
  ], { resourceParam: "id" }),
  rule("POST", "agent-garden/dify/:id/a2a", "REGISTERED_AGENT", [
    ["CAP_AGENT_REGISTRATION_VIEW", "AgentRegistration"],
  ], { resourceParam: "id" }),
  rule("POST", "agent-garden/agents/:id/discover", "REGISTERED_AGENT", [
    ["CAP_AGENT_REGISTRATION_DISCOVER", "AgentRegistration"],
  ], { resourceParam: "id" }),
  rule("POST", "agent-garden/agents/:id/instances", "NEW_OWNER", [
    ["CAP_AGENT_INSTANCE_CREATE", "AgentInstance"],
  ]),
  rule("DELETE", "agent-garden/agents/:id", "REGISTERED_AGENT", [
    ["CAP_AGENT_REGISTRATION_DELETE", "AgentRegistration"],
  ], { resourceParam: "id" }),
  inst("DELETE", "agent-garden/instances/:id", "CAP_AGENT_INSTANCE_DELETE"),

  // Durable Memories
  proj("GET", "memories", "CAP_AGENT_MEMORY_ITEM_VIEW", "DurableMemory"),
  proj("POST", "memories", "CAP_AGENT_MEMORY_CONFIG_UPDATE", "DurableMemory"),
  proj("GET", "memories/:id", "CAP_AGENT_MEMORY_ITEM_VIEW", "DurableMemory", "id"),
  proj("PATCH", "memories/:id", "CAP_AGENT_MEMORY_CONFIG_UPDATE", "DurableMemory", "id"),
  proj("DELETE", "memories/:id", "CAP_AGENT_MEMORY_CONTENT_PURGE", "DurableMemory", "id"),
  rule("GET", "memories/:id/overview", "PROJECT", [
    ["CAP_AGENT_MEMORY_ITEM_VIEW", "DurableMemory"],
    ["CAP_AGENT_MEMORY_CONTENT_VIEW", "DurableMemory"],
  ], { resourceParam: "id" }),
  mem("GET", "activity", "CAP_AGENT_MEMORY_ITEM_VIEW"),
  mem("GET", "conversations|facts|experiences|insights|mental-models|entities|trajectories", "CAP_AGENT_MEMORY_CONTENT_VIEW"),
  mem("POST", "recall|reflect", "CAP_AGENT_MEMORY_CONTENT_VIEW"),
  mem("POST", "retain|consolidate|mental-models", "CAP_AGENT_MEMORY_CONTENT_WRITE"),
  mem("DELETE", "mental-models/:itemId", "CAP_AGENT_MEMORY_CONTENT_WRITE"),
  mem("POST", "mental-models/:itemId/refresh", "CAP_AGENT_MEMORY_CONTENT_WRITE"),
  mem("GET", "entities|items|conversations/:itemId", "CAP_AGENT_MEMORY_CONTENT_VIEW"),
  mem("POST", "entities/:itemId/regenerate", "CAP_AGENT_MEMORY_CONTENT_WRITE"),
  mem("GET", "profile|settings|bindings", "CAP_AGENT_MEMORY_CONFIG_VIEW"),
  mem("PUT", "profile", "CAP_AGENT_MEMORY_CONFIG_UPDATE"),
  mem("POST", "directives|retry|bindings", "CAP_AGENT_MEMORY_CONFIG_UPDATE"),
  mem("DELETE", "directives|bindings/:itemId", "CAP_AGENT_MEMORY_CONFIG_UPDATE"),
  mem("POST", "trajectories/export", "CAP_AGENT_MEMORY_EXPORT"),
  mem("PATCH", "trajectories|facts|experiences/:itemId", "CAP_AGENT_MEMORY_CONTENT_WRITE"),
  mem("DELETE", "trajectories/:itemId", "CAP_AGENT_MEMORY_CONTENT_PURGE"),
  mem("GET", "outbox", "CAP_AGENT_MEMORY_INDEX_STATUS_VIEW"),
  mem("POST", "exports", "CAP_AGENT_MEMORY_EXPORT"),
  mem("GET", "exports/:itemId", "CAP_AGENT_MEMORY_EXPORT"),
  mem("POST", "items/:itemId/invalidate|restore", "CAP_AGENT_MEMORY_CONTENT_WRITE"),
  mem("DELETE", "conversations/:itemId", "CAP_AGENT_MEMORY_CONTENT_DELETE"),
  mem("POST", "conversations/:itemId/reextract", "CAP_AGENT_MEMORY_SESSION_INDEX_MANAGE"),
  mem("POST", "conversations/:itemId/redact", "CAP_AGENT_MEMORY_CONTENT_WRITE"),
  mem("POST", "outbox/:itemId/replay", "CAP_AGENT_MEMORY_INDEX_REBUILD"),

  // Access Policies
  proj("GET", "access-policies", "CAP_ACCESS_POLICY_VIEW", "AccessPolicy"),
  proj("POST", "access-policies", "CAP_ACCESS_POLICY_CREATE", "AccessPolicy"),
  proj("GET", "access-policies/:id/versions", "CAP_ACCESS_POLICY_VERSION_VIEW", "AccessPolicy", "id"),
  proj("GET", "access-policies/:id", "CAP_ACCESS_POLICY_VIEW", "AccessPolicy", "id"),
  proj("PUT", "access-policies/:id", "CAP_ACCESS_POLICY_UPDATE", "AccessPolicy", "id"),
  proj("DELETE", "access-policies/:id", "CAP_ACCESS_POLICY_DELETE", "AccessPolicy", "id"),

  // Skills & Profiles
  proj("GET", "skills/:id/versions/:version/artifact", "CAP_SKILL_ARTIFACT_DOWNLOAD", "SkillArtifact", "id"),
  proj("GET", "skills/:id/*", "CAP_SKILL_VIEW", "Skill", "id"),
  proj("POST", "skills/upload|import", "CAP_SKILL_CREATE", "Skill"),
  proj("GET", "profiles", "CAP_AGENT_SPECIALIZATION_VIEW", "AgentSpecialization"),
  proj("POST", "profiles", "CAP_AGENT_SPECIALIZATION_CREATE", "AgentSpecialization"),
  proj("PUT", "profiles/:id", "CAP_AGENT_SPECIALIZATION_UPDATE", "AgentSpecialization", "id"),
  proj("DELETE", "profiles/:id", "CAP_AGENT_SPECIALIZATION_DELETE", "AgentSpecialization", "id"),

  // MCP Registry
  proj("GET", "mcp-registry/v0.1/servers", "CAP_MCP_SERVER_VIEW", "McpServer"),
  proj("GET", "mcp-registry/v0.1/servers/:id/versions/:version", "CAP_MCP_SERVER_VIEW", "McpServer", "id"),
  proj("POST", "mcp-registry/v0.1/publish", "CAP_MCP_SERVER_CREATE", "McpServer"),
  proj("POST", "mcp-registry/discover", "CAP_MCP_SERVER_DISCOVER", "McpServer"),

  // Catalog (specific routes before dynamic :kind fallback)
  rule("GET", "catalog", "PROJECT", [
    ["CAP_SKILL_VIEW", "Skill"],
    ["CAP_MCP_SERVER_VIEW", "McpServer"],
    ["CAP_VECTOR_DATABASE_VIEW", "VectorDatabase"],
    ["CAP_AGENT_SPECIALIZATION_VIEW", "AgentSpecialization"],
  ]),
  proj("POST", "catalog/mcp-servers/:id/discover", "CAP_MCP_SERVER_DISCOVER", "McpServer", "id"),
  proj("GET", "catalog/mcp-servers/:id/runtime", "CAP_MCP_SERVER_VIEW", "McpServer", "id"),
  proj("GET", "catalog/mcp-servers/:id/logs", "CAP_MCP_SERVER_VIEW", "McpServer", "id"),
  proj("POST", "catalog/mcp-servers/:id/restart", "CAP_MCP_SERVER_UPDATE", "McpServer", "id"),
  proj("POST", "catalog/mcp-servers/:id/redeploy", "CAP_MCP_SERVER_UPDATE", "McpServer", "id"),
  proj("GET", "catalog/skills/:id/archive", "CAP_SKILL_ARTIFACT_DOWNLOAD", "SkillArtifact", "id"),
  proj("POST", "catalog/skills/:id/verify", "CAP_SKILL_VERIFY", "Skill", "id"),
  proj("PUT", "catalog/vector-databases/:id/chunks", "CAP_VECTOR_DATABASE_UPDATE", "VectorChunk", "id"),
  proj("DELETE", "catalog/vector-databases/:id/chunks/:chunkId", "CAP_VECTOR_DATABASE_UPDATE", "VectorChunk", "id"),
  proj("POST", "catalog/vector-databases/:id/documents", "CAP_VECTOR_DATABASE_UPDATE", "VectorDocument", "id"),
  proj("GET", "catalog/vector-databases/:id/documents/:docId", "CAP_VECTOR_DATABASE_CONTENT_VIEW", "VectorDocument", "id"),
  proj(["PATCH", "DELETE"], "catalog/vector-databases/:id/documents/:docId", "CAP_VECTOR_DATABASE_UPDATE", "VectorDocument", "id"),
  proj("GET", "catalog/vector-databases/:id/documents/:docId/chunks", "CAP_VECTOR_DATABASE_CONTENT_VIEW", "VectorDocument", "id"),
  proj("POST", "catalog/vector-databases/:id/folders", "CAP_VECTOR_DATABASE_UPDATE", "VectorFolder", "id"),
  proj(["PATCH", "DELETE"], "catalog/vector-databases/:id/folders/:folderId", "CAP_VECTOR_DATABASE_UPDATE", "VectorFolder", "id"),
  proj("GET", "catalog/vector-databases/:id", "CAP_VECTOR_DATABASE_VIEW", "VectorDatabase", "id"),
  proj("POST", "catalog/vector-databases/:id/search", "CAP_VECTOR_DATABASE_CONTENT_VIEW", "VectorDatabase", "id"),

  // Runtime policies & workload identity
  proj("GET", "runtime-policies", "CAP_RUNTIME_POLICY_VIEW", "RuntimePolicy"),
  proj("POST", "runtime-policies", "CAP_RUNTIME_POLICY_CREATE", "RuntimePolicy"),
  proj("PUT", "runtime-policies/:id", "CAP_RUNTIME_POLICY_UPDATE", "RuntimePolicy", "id"),
  proj("DELETE", "runtime-policies/:id", "CAP_RUNTIME_POLICY_DELETE", "RuntimePolicy", "id"),
  proj("GET", "workload-identity", "CAP_RUNTIME_POLICY_VIEW", "WorkloadIdentity"),

  // Providers, Models, Inference Gateways, Model Routings
  proj("GET", "providers", "CAP_PROVIDER_VIEW", "Provider"),
  proj("POST", "providers", "CAP_PROVIDER_CREATE", "Provider"),
  proj("POST", "providers/discover", "CAP_PROVIDER_DISCOVER", "Provider"),
  proj("POST", "providers/:id/discover", "CAP_PROVIDER_DISCOVER", "Provider", "id"),
  proj("POST", "providers/:id/validate", "CAP_PROVIDER_VALIDATE", "Provider", "id"),
  proj("DELETE", "providers/:id", "CAP_PROVIDER_DELETE", "Provider", "id"),
  proj("GET", "models", "CAP_MODEL_VIEW", "Model"),
  proj("POST", "models", "CAP_MODEL_CREATE", "Model"),
  proj("GET", "models/inheritable", "CAP_MODEL_VIEW", "Model"),
  proj("POST", "models/:id/inherit", "CAP_MODEL_CREATE", "Model", "id"),
  proj("DELETE", "models/:id/inherit", "CAP_MODEL_DELETE", "Model", "id"),
  proj("GET", "models/:id/removal-impact", "CAP_MODEL_DELETE", "Model", "id"),
  proj("DELETE", "models/:id", "CAP_MODEL_DELETE", "Model", "id"),
  proj("GET", "inference-gateways", "CAP_INFERENCE_GATEWAY_VIEW", "InferenceGateway"),
  proj("GET", "model-routings", "CAP_MODEL_ROUTING_VIEW", "ModelRouting"),
  proj("POST", "model-routings", "CAP_MODEL_ROUTING_CREATE", "ModelRouting"),
  proj("GET", "model-routings/inheritable", "CAP_MODEL_ROUTING_VIEW", "ModelRouting"),
  proj("POST", "model-routings/:id/inherit", "CAP_MODEL_ROUTING_CREATE", "ModelRouting", "id"),
  proj("DELETE", "model-routings/:id/inherit", "CAP_MODEL_ROUTING_DELETE", "ModelRouting", "id"),
  proj("GET", "model-routings/:id", "CAP_MODEL_ROUTING_VIEW", "ModelRouting", "id"),
  proj("GET", "model-routings/:id/consumers", "CAP_MODEL_ROUTING_VIEW", "ModelRouting", "id"),
  proj("GET", "model-routings/:id/audit", "CAP_AUDIT_VIEW", "ModelRouting", "id"),
  proj("POST", "model-routings/:id/refresh", "CAP_MODEL_ROUTING_RECONCILE", "ModelRouting", "id"),
  proj("PUT", "model-routings/:id", "CAP_MODEL_ROUTING_UPDATE", "ModelRouting", "id"),
  proj("DELETE", "model-routings/:id", "CAP_MODEL_ROUTING_DELETE", "ModelRouting", "id"),

  // Audit logs, Traces, Costs
  proj("GET", "audit-logs/export", "CAP_AUDIT_EXPORT", "AuditLog"),
  proj("GET", "audit-logs/sandbox", "CAP_AUDIT_DETAIL_VIEW", "AuditLog", undefined, "AUDIT_LOG_LIST"),
  proj("GET", "audit-logs", "CAP_AUDIT_DETAIL_VIEW", "AuditLog", undefined, "AUDIT_LOG_LIST"),
  rule("GET", "traces", "TRACE_COLLECTION", [["CAP_TRACE_VIEW", "Trace"]]),
  rule("GET", "traces/:id", "TRACE", [["CAP_TRACE_VIEW", "Trace"]], { resourceParam: "id" }),
  rule("GET", "costs/data-quality", "PROJECT", [
    ["CAP_COST_VIEW", "Cost"],
    ["CAP_USAGE_DATA_QUALITY_VIEW", "Usage"],
  ]),
  proj("GET", "costs/:metric", "CAP_COST_VIEW", "Cost"),
];

const CATALOG_CAPABILITIES: Record<string, Record<"CREATE" | "UPDATE" | "DELETE", ProjectCapability>> = {
  skills: {
    CREATE: "CAP_SKILL_CREATE",
    UPDATE: "CAP_SKILL_UPDATE",
    DELETE: "CAP_SKILL_DELETE",
  },
  "mcp-servers": {
    CREATE: "CAP_MCP_SERVER_CREATE",
    UPDATE: "CAP_MCP_SERVER_UPDATE",
    DELETE: "CAP_MCP_SERVER_DELETE",
  },
  "vector-databases": {
    CREATE: "CAP_VECTOR_DATABASE_CREATE",
    UPDATE: "CAP_VECTOR_DATABASE_UPDATE",
    DELETE: "CAP_VECTOR_DATABASE_DELETE",
  },
};

/** Maps every Project-scoped HTTP route to its primary admission contract. */
export function projectRouteAdmissionPolicy(
  methodInput: string,
  pathname: string,
): ProjectRouteAdmissionPolicy | undefined {
  const match = pathname.match(/^\/api\/v1\/projects\/([^/]+)(?:\/(.*))?$/);
  if (!match) return undefined;
  const tail = decodePathSegments(match[2] ?? "");
  if (!tail) return undefined;
  const method = methodInput.toUpperCase();

  for (const entry of PROJECT_ROUTE_RULES) {
    const params = matchSegments(method, tail, entry.methods, entry.pattern);
    if (!params) continue;
    const resourceId = entry.resourceParam ? params[entry.resourceParam] : undefined;
    return {
      relation: entry.relation,
      requirements: entry.requirements,
      ...(resourceId ? { resourceId } : {}),
      ...(entry.requiredActiveRole ? { requiredActiveRole: entry.requiredActiveRole } : {}),
      ...(entry.kind ? { kind: entry.kind } : {}),
      ...(entry.skipBecauseCapabilityToken ? { skipBecauseCapabilityToken: true } : {}),
    };
  }

  // Dynamic catalog CRUD fallback (`POST catalog/:kind`, `PUT|DELETE catalog/:kind/:id`)
  if (tail[0] === "catalog") {
    const action = method === "POST" && tail.length === 2
      ? "CREATE"
      : method === "PUT" && tail.length === 3
        ? "UPDATE"
        : method === "DELETE" && tail.length === 3
          ? "DELETE"
          : undefined;
    const kind = tail[1] ?? "";
    const capability = action ? CATALOG_CAPABILITIES[kind]?.[action] : undefined;
    if (capability) {
      return {
        relation: "PROJECT",
        requirements: [req(capability, kind || "CatalogResource")],
        ...(tail[2] ? { resourceId: tail[2] } : {}),
      };
    }
  }

  return undefined;
}

export function conditionalInstanceCreateRequirements(
  input: Record<string, unknown>,
  durableMemoryEnabled = true,
): readonly RouteCapabilityRequirement[] {
  const requirements: RouteCapabilityRequirement[] = [
    req("CAP_AGENT_INSTANCE_ACCESS_POLICY_ASSIGN", "AgentInstance"),
    req("CAP_AGENT_INSTANCE_MODEL_ROUTING_ASSIGN", "AgentInstance"),
  ];
  if (typeof input.policyId === "string") {
    requirements.push(req("CAP_AGENT_INSTANCE_RUNTIME_POLICY_ASSIGN", "AgentInstance"));
  }
  if (Array.isArray(input.skillIds) && input.skillIds.length) {
    requirements.push(req("CAP_AGENT_INSTANCE_SKILL_ASSIGN", "AgentInstance"));
  }
  if (Array.isArray(input.mcpServerIds) && input.mcpServerIds.length) {
    requirements.push(req("CAP_AGENT_INSTANCE_MCP_SERVER_ASSIGN", "AgentInstance"));
  }
  if (Array.isArray(input.knowledgeSourceIds) && input.knowledgeSourceIds.length) {
    requirements.push(req("CAP_AGENT_INSTANCE_KNOWLEDGE_SOURCE_ASSIGN", "AgentInstance"));
  }
  const requestedPlatform = typeof input.agentPlatform === "string"
    && isAgentPlatformId(input.agentPlatform)
    ? input.agentPlatform
    : defaultAgentPlatformId;
  if (durableMemoryEnabled && requestedPlatform === "hermes") {
    requirements.push(req("CAP_AGENT_MEMORY_CONFIG_UPDATE", "AgentMemory"));
  }
  return requirements;
}

/** Additional requirements derived from request content after route matching. */
export function conditionalRequestRequirements(
  admission: ProjectRouteAdmissionPolicy,
  url: URL,
  input: Record<string, unknown> = {},
): readonly RouteCapabilityRequirement[] {
  if (admission.kind === "INSTANCE_CREATE") {
    const match = url.pathname.match(/^\/api\/v1\/projects\/([^/]+)(?:\/|$)/);
    const projectId = match ? decodeURIComponent(match[1]!) : "";
    return conditionalInstanceCreateRequirements(
      input,
      durableMemoryEnabledForProject(projectId),
    );
  }
  if (
    admission.kind === "AUDIT_LOG_LIST"
    && url.searchParams.get("include_sensitive") === "true"
  ) {
    return [req("CAP_AUDIT_SENSITIVE_CONTENT_VIEW", "AuditLog")];
  }
  return [];
}

export function concreteRelation(
  resolver: RelationResolver,
  ownedByActor: boolean,
  _collectionRole?: "admin" | "auditor" | "developer" | "user" | "reviewer",
  resolvedRelation?: ResourceRelation,
): ResourceRelation {
  if (resolver === "NEW_OWNER") return "OWNER";
  if (resolver === "TRACE") return resolvedRelation ?? "PROJECT_ANY";
  if (resolver === "EXPERT_AGENT" || resolver === "INSTANCE") {
    return resolvedRelation ?? (ownedByActor ? "OWNER" : "PROJECT_ANY");
  }
  if (resolver === "REGISTERED_AGENT") {
    return ownedByActor ? "OWNER" : "PROJECT_ANY";
  }
  return "PROJECT_ANY";
}
