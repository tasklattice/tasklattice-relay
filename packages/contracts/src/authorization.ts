/**
 * Project authorization primitives shared by the Control API and its clients.
 *
 * Capabilities answer only "what action may be attempted". Resource relation
 * and an approval policy are evaluated separately by the admission layer.
 */

export const projectCapabilities = [
  "CAP_PROJECT_VIEW",
  "CAP_PROJECT_CREATE",
  "CAP_PROJECT_SETTINGS_UPDATE",
  "CAP_PROJECT_DELETE",
  "CAP_PROJECT_MEMBER_VIEW",
  "CAP_PROJECT_MEMBER_INVITE",
  "CAP_PROJECT_MEMBER_ROLE_ASSIGN",
  "CAP_PROJECT_MEMBER_REMOVE",
  "CAP_PROJECT_ROLE_VIEW",
  "CAP_PROJECT_ROLE_CREATE",
  "CAP_PROJECT_ROLE_UPDATE",
  "CAP_PROJECT_ROLE_DELETE",
  "CAP_PROJECT_QUOTA_VIEW",
  "CAP_PROJECT_QUOTA_UPDATE",
  "CAP_PROJECT_QUOTA_RECONCILE",

  "CAP_AGENT_REGISTRATION_VIEW",
  "CAP_AGENT_REGISTRATION_CREATE",
  "CAP_AGENT_REGISTRATION_DISCOVER",
  "CAP_AGENT_REGISTRATION_UPDATE",
  "CAP_AGENT_REGISTRATION_DELETE",
  "CAP_AGENT_INSTANCE_VIEW",
  "CAP_AGENT_INSTANCE_CONFIG_VIEW",
  "CAP_AGENT_INSTANCE_CREATE",
  "CAP_AGENT_INSTANCE_UPDATE",
  "CAP_AGENT_INSTANCE_START",
  "CAP_AGENT_INSTANCE_STOP",
  "CAP_AGENT_INSTANCE_RESTART",
  "CAP_AGENT_INSTANCE_DELETE",
  "CAP_AGENT_INSTANCE_OWNER_TRANSFER",
  "CAP_AGENT_INSTANCE_LOG_VIEW",
  "CAP_AGENT_INSTANCE_INTERACT",
  "CAP_AGENT_INSTANCE_TERMINAL_EXEC",
  "CAP_AGENT_INSTANCE_SKILL_ASSIGN",
  "CAP_AGENT_INSTANCE_MCP_SERVER_ASSIGN",
  "CAP_AGENT_INSTANCE_KNOWLEDGE_SOURCE_ASSIGN",
  "CAP_AGENT_INSTANCE_ACCESS_POLICY_ASSIGN",
  "CAP_AGENT_INSTANCE_RUNTIME_POLICY_ASSIGN",
  "CAP_AGENT_INSTANCE_MODEL_ROUTING_ASSIGN",
  "CAP_AGENT_INSTANCE_SECRET_BIND",
  "CAP_AGENT_ASSIGNMENT_VIEW",
  "CAP_AGENT_ASSIGNMENT_ASSIGN",
  "CAP_AGENT_ASSIGNMENT_UNASSIGN",
  "CAP_AGENT_SESSION_CREATE",
  "CAP_AGENT_SESSION_VIEW",
  "CAP_AGENT_SESSION_CONTENT_VIEW",
  "CAP_AGENT_SESSION_MESSAGE_SEND",
  "CAP_AGENT_SESSION_DELETE",
  "CAP_AGENT_SESSION_EXPORT",
  "CAP_AGENT_SESSION_SHARE",

  "CAP_AGENT_MEMORY_CONFIG_VIEW",
  "CAP_AGENT_MEMORY_CONFIG_UPDATE",
  "CAP_AGENT_MEMORY_EMBEDDING_ASSIGN",
  "CAP_AGENT_MEMORY_ITEM_VIEW",
  "CAP_AGENT_MEMORY_CONTENT_VIEW",
  "CAP_AGENT_MEMORY_CONTENT_WRITE",
  "CAP_AGENT_MEMORY_CONTENT_DELETE",
  "CAP_AGENT_MEMORY_CONTENT_PURGE",
  "CAP_AGENT_MEMORY_RECALL_USE",
  "CAP_AGENT_MEMORY_SEARCH",
  "CAP_AGENT_MEMORY_SESSION_INDEX_MANAGE",
  "CAP_AGENT_MEMORY_INDEX_STATUS_VIEW",
  "CAP_AGENT_MEMORY_INDEX_VALIDATE",
  "CAP_AGENT_MEMORY_INDEX_REBUILD",
  "CAP_AGENT_MEMORY_INDEX_PURGE",
  "CAP_AGENT_MEMORY_IMPORT",
  "CAP_AGENT_MEMORY_EXPORT",
  "CAP_AGENT_MEMORY_RETENTION_VIEW",
  "CAP_AGENT_MEMORY_RETENTION_UPDATE",
  "CAP_AGENT_MEMORY_LEGAL_HOLD_MANAGE",

  "CAP_SKILL_VIEW",
  "CAP_SKILL_CREATE",
  "CAP_SKILL_UPDATE",
  "CAP_SKILL_VERIFY",
  "CAP_SKILL_PUBLISH",
  "CAP_SKILL_SUSPEND",
  "CAP_SKILL_DELETE",
  "CAP_SKILL_ARTIFACT_METADATA_VIEW",
  "CAP_SKILL_ARTIFACT_DOWNLOAD",
  "CAP_SKILL_ARTIFACT_PUBLISH",
  "CAP_MCP_SERVER_VIEW",
  "CAP_MCP_SERVER_CREATE",
  "CAP_MCP_SERVER_UPDATE",
  "CAP_MCP_SERVER_DELETE",
  "CAP_MCP_SERVER_DISCOVER",
  "CAP_MCP_SERVER_TEST",
  "CAP_MCP_TOOL_VIEW",
  "CAP_MCP_TOOL_TEST_INVOKE",
  "CAP_VECTOR_DATABASE_VIEW",
  "CAP_VECTOR_DATABASE_CONTENT_VIEW",
  "CAP_VECTOR_DATABASE_CREATE",
  "CAP_VECTOR_DATABASE_UPDATE",
  "CAP_VECTOR_DATABASE_DELETE",
  "CAP_VECTOR_DATABASE_SYNC",
  "CAP_VECTOR_DATABASE_REINDEX",
  "CAP_AGENT_SPECIALIZATION_VIEW",
  "CAP_AGENT_SPECIALIZATION_CREATE",
  "CAP_AGENT_SPECIALIZATION_UPDATE",
  "CAP_AGENT_SPECIALIZATION_DELETE",
  "CAP_ACCESS_POLICY_VIEW",
  "CAP_ACCESS_POLICY_VERSION_VIEW",
  "CAP_ACCESS_POLICY_CREATE",
  "CAP_ACCESS_POLICY_UPDATE",
  "CAP_ACCESS_POLICY_DELETE",
  "CAP_RUNTIME_POLICY_VIEW",
  "CAP_RUNTIME_POLICY_CREATE",
  "CAP_RUNTIME_POLICY_UPDATE",
  "CAP_RUNTIME_POLICY_DELETE",
  "CAP_RUNTIME_POLICY_VALIDATE",
  "CAP_PROVIDER_VIEW",
  "CAP_PROVIDER_CREATE",
  "CAP_PROVIDER_UPDATE",
  "CAP_PROVIDER_DELETE",
  "CAP_PROVIDER_DISCOVER",
  "CAP_PROVIDER_VALIDATE",
  "CAP_PROVIDER_CREDENTIAL_ROTATE",
  "CAP_MODEL_VIEW",
  "CAP_MODEL_CREATE",
  "CAP_MODEL_UPDATE",
  "CAP_MODEL_DELETE",
  "CAP_MODEL_VALIDATE",
  "CAP_INFERENCE_GATEWAY_VIEW",
  "CAP_INFERENCE_GATEWAY_CREATE",
  "CAP_INFERENCE_GATEWAY_UPDATE",
  "CAP_INFERENCE_GATEWAY_DELETE",
  "CAP_INFERENCE_GATEWAY_VALIDATE",
  "CAP_MODEL_ROUTING_VIEW",
  "CAP_MODEL_ROUTING_CREATE",
  "CAP_MODEL_ROUTING_UPDATE",
  "CAP_MODEL_ROUTING_DELETE",
  "CAP_MODEL_ROUTING_VALIDATE",
  "CAP_MODEL_ROUTING_RECONCILE",
  "CAP_SECRET_METADATA_VIEW",
  "CAP_SECRET_CREATE",
  "CAP_SECRET_ROTATE",
  "CAP_SECRET_BIND",
  "CAP_SECRET_UNBIND",
  "CAP_SECRET_DELETE",

  "CAP_APPROVAL_REQUEST_VIEW",
  "CAP_APPROVAL_REQUEST_DRAFT_CREATE",
  "CAP_APPROVAL_REQUEST_DRAFT_UPDATE",
  "CAP_APPROVAL_REQUEST_SUBMIT",
  "CAP_APPROVAL_REQUEST_COMMENT",
  "CAP_APPROVAL_REQUEST_CANCEL",
  "CAP_APPROVAL_REQUEST_DECIDE",
  "CAP_APPROVAL_REQUEST_ASSIGN",
  "CAP_APPROVAL_POLICY_VIEW",
  "CAP_APPROVAL_POLICY_UPDATE",
  "CAP_APPROVED_CHANGE_APPLY",
  "CAP_APPROVAL_OVERRIDE",
  "CAP_AUDIT_VIEW",
  "CAP_AUDIT_DETAIL_VIEW",
  "CAP_AUDIT_SENSITIVE_CONTENT_VIEW",
  "CAP_AUDIT_EXPORT",
  "CAP_AUDIT_INTEGRITY_VERIFY",
  "CAP_AUDIT_RETENTION_UPDATE",
  "CAP_AUDIT_LEGAL_HOLD_MANAGE",
  "CAP_TRACE_VIEW",
  "CAP_TRACE_CONTENT_VIEW",
  "CAP_TRACE_EXPORT",
  "CAP_RUNTIME_LOG_VIEW",
  "CAP_RUNTIME_LOG_DOWNLOAD",
  "CAP_RUNTIME_OPERATION_VIEW",
  "CAP_RUNTIME_OPERATION_RECONCILE",
  "CAP_RUNTIME_OPERATION_CANCEL",
  "CAP_RUNTIME_OPERATION_ROLLBACK",
  "CAP_COST_VIEW",
  "CAP_COST_EXPORT",
  "CAP_USAGE_VIEW",
  "CAP_USAGE_EXPORT",
  "CAP_USAGE_DATA_QUALITY_VIEW",
] as const;

export type ProjectCapability = (typeof projectCapabilities)[number];

export const platformCapabilities = [
  "CAP_PLATFORM_VIEW",
  "CAP_PLATFORM_SETTINGS_VIEW",
  "CAP_PLATFORM_SETTINGS_UPDATE",
  "CAP_PLATFORM_DEPARTMENT_VIEW",
  "CAP_PLATFORM_DEPARTMENT_CREATE",
  "CAP_PLATFORM_PROJECT_CREATE",
  "CAP_PLATFORM_PEOPLE_VIEW",
  "CAP_PLATFORM_ROLE_VIEW",
  "CAP_PLATFORM_PROVIDER_VIEW",
  "CAP_PLATFORM_PROVIDER_UPDATE",
  "CAP_PLATFORM_RUNTIME_VIEW",
  "CAP_PLATFORM_RUNTIME_UPDATE",
  "CAP_PLATFORM_SANDBOX_VIEW",
  "CAP_PLATFORM_SANDBOX_UPDATE",
  "CAP_PLATFORM_SECURITY_VIEW",
  "CAP_PLATFORM_SECURITY_UPDATE",
  "CAP_PLATFORM_EMAIL_VIEW",
  "CAP_PLATFORM_EMAIL_UPDATE",
] as const;

export type PlatformCapability = (typeof platformCapabilities)[number];

export const departmentCapabilities = [
  "CAP_DEPARTMENT_VIEW",
  "CAP_DEPARTMENT_SETTINGS_UPDATE",
  "CAP_DEPARTMENT_MEMBER_VIEW",
  "CAP_DEPARTMENT_MEMBER_INVITE",
  "CAP_DEPARTMENT_MEMBER_ROLE_ASSIGN",
  "CAP_DEPARTMENT_MEMBER_REMOVE",
  "CAP_DEPARTMENT_PROJECT_VIEW",
  "CAP_DEPARTMENT_PROJECT_CREATE",
  "CAP_DEPARTMENT_PROJECT_DELETE",
  "CAP_DEPARTMENT_QUOTA_VIEW",
  "CAP_DEPARTMENT_QUOTA_UPDATE",
] as const;

export type DepartmentCapability = (typeof departmentCapabilities)[number];

export const authorizationCapabilities = [
  ...platformCapabilities,
  ...departmentCapabilities,
  ...projectCapabilities,
] as const;

export type AuthorizationCapability =
  (typeof authorizationCapabilities)[number];

export const authorizationScopes = [
  "PLATFORM",
  "DEPARTMENT",
  "PROJECT",
] as const;

export type AuthorizationScope = (typeof authorizationScopes)[number];

export const builtinRoleIds = [
  "ROLE_PLATFORM_ADMIN",
  "ROLE_DEPARTMENT_ADMIN",
  "ROLE_PROJECT_ADMIN",
  "ROLE_AGENT_DEVELOPER",
  "ROLE_USER",
  "ROLE_AUDITOR",
  "ROLE_REVIEWER",
] as const;

export type BuiltinRoleId = (typeof builtinRoleIds)[number];

export const builtinProjectRoleIds = [
  "ROLE_PROJECT_ADMIN",
  "ROLE_AUDITOR",
  "ROLE_AGENT_DEVELOPER",
  "ROLE_USER",
  "ROLE_REVIEWER",
] as const;

export type BuiltinProjectRoleId = (typeof builtinProjectRoleIds)[number];

export const platformRoleIds = ["ROLE_PLATFORM_ADMIN"] as const;
export type PlatformRoleId = (typeof platformRoleIds)[number];

export const departmentRoleIds = [
  "ROLE_DEPARTMENT_ADMIN",
  "ROLE_DEPARTMENT_MEMBER",
] as const;
export type DepartmentRoleId = (typeof departmentRoleIds)[number];

export const externalRoleIds = [
  ...builtinRoleIds,
  "ROLE_DEPARTMENT_MEMBER",
] as const;
export type ExternalRoleId = (typeof externalRoleIds)[number];

export const DEFAULT_SSO_GROUP_PREFIX = "TALI_";

const flatScopeNamePattern = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

const departmentRoleShortById: Record<DepartmentRoleId, string> = {
  ROLE_DEPARTMENT_ADMIN: "ADMIN",
  ROLE_DEPARTMENT_MEMBER: "MEMBER",
};

const departmentRoleIdByShort: Record<string, DepartmentRoleId> = {
  ADMIN: "ROLE_DEPARTMENT_ADMIN",
  MEMBER: "ROLE_DEPARTMENT_MEMBER",
};

const projectRoleShortById: Record<BuiltinProjectRoleId, string> = {
  ROLE_PROJECT_ADMIN: "ADMIN",
  ROLE_AGENT_DEVELOPER: "DEVELOPER",
  ROLE_REVIEWER: "REVIEWER",
  ROLE_AUDITOR: "AUDITOR",
  ROLE_USER: "USER",
};

const projectRoleIdByShort: Record<string, BuiltinProjectRoleId> = {
  ADMIN: "ROLE_PROJECT_ADMIN",
  DEVELOPER: "ROLE_AGENT_DEVELOPER",
  REVIEWER: "ROLE_REVIEWER",
  AUDITOR: "ROLE_AUDITOR",
  USER: "ROLE_USER",
};

export function normalizeSsoGroupPrefix(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return trimmed.endsWith("_") ? trimmed : `${trimmed}_`;
}

export function resolveExternalRoleId(
  scope: AuthorizationScope,
  role: string,
): ExternalRoleId | null {
  const normalized = role.trim().toUpperCase();
  if (scope === "PLATFORM") {
    if (normalized === "ROLE_PLATFORM_ADMIN" || normalized === "PLATFORM_ADMIN" || normalized === "ADMIN") {
      return "ROLE_PLATFORM_ADMIN";
    }
    return null;
  }
  if (scope === "DEPARTMENT") {
    if (normalized === "ROLE_DEPARTMENT_ADMIN" || normalized === "ROLE_DEPARTMENT_MEMBER") {
      return normalized;
    }
    return departmentRoleIdByShort[normalized] ?? null;
  }
  if (scope === "PROJECT") {
    if ((builtinProjectRoleIds as readonly string[]).includes(normalized)) {
      return normalized as BuiltinProjectRoleId;
    }
    return projectRoleIdByShort[normalized] ?? null;
  }
  return null;
}

/**
 * Formats the canonical flat underscore-delimited SSO Group name:
 * - Platform:   <PREFIX>PLATFORM_ADMIN
 * - Department: <PREFIX>DEPT_<departmentName>_<ADMIN|MEMBER>
 * - Project:    <PREFIX>PROJ_<projectName>_<ADMIN|DEVELOPER|REVIEWER|AUDITOR|USER>
 */
export function formatFlatSsoGroupName(input: {
  prefix?: string;
  scope: AuthorizationScope;
  departmentName?: string | null;
  projectName?: string | null;
  roleId: ExternalRoleId;
}): string | null {
  const prefix = normalizeSsoGroupPrefix(input.prefix ?? DEFAULT_SSO_GROUP_PREFIX);
  if (!prefix) return null;
  if (input.scope === "PLATFORM") {
    return input.roleId === "ROLE_PLATFORM_ADMIN" ? `${prefix}PLATFORM_ADMIN` : null;
  }
  if (input.scope === "DEPARTMENT") {
    const dept = input.departmentName?.trim().toLowerCase() ?? "";
    const shortRole = departmentRoleShortById[input.roleId as DepartmentRoleId];
    if (!dept || !flatScopeNamePattern.test(dept) || !shortRole) return null;
    return `${prefix}DEPT_${dept}_${shortRole}`;
  }
  if (input.scope === "PROJECT") {
    const proj = input.projectName?.trim().toLowerCase() ?? "";
    const shortRole = projectRoleShortById[input.roleId as BuiltinProjectRoleId];
    if (!proj || !flatScopeNamePattern.test(proj) || !shortRole) return null;
    return `${prefix}PROJ_${proj}_${shortRole}`;
  }
  return null;
}

export type ParsedFlatSsoGroup =
  | { scope: "PLATFORM"; roleId: PlatformRoleId }
  | { scope: "DEPARTMENT"; departmentName: string; roleId: DepartmentRoleId }
  | { scope: "PROJECT"; projectName: string; roleId: BuiltinProjectRoleId };

/**
 * Parses an underscore-delimited SSO Group name matching the configured prefix.
 * Department and Project names are restricted to [a-z0-9-] (no underscores),
 * making underscore splitting unambiguous regardless of case.
 */
export function parseFlatSsoGroupName(
  group: string,
  rawPrefix: string = DEFAULT_SSO_GROUP_PREFIX,
): ParsedFlatSsoGroup | null {
  const prefix = normalizeSsoGroupPrefix(rawPrefix);
  if (!prefix) return null;
  const trimmed = group.trim();
  if (!trimmed.toUpperCase().startsWith(prefix.toUpperCase())) return null;
  const remainder = trimmed.slice(prefix.length);
  if (!remainder) return null;

  if (remainder.toUpperCase() === "PLATFORM_ADMIN") {
    return { scope: "PLATFORM", roleId: "ROLE_PLATFORM_ADMIN" };
  }

  const parts = remainder.split("_");
  if (parts.length !== 3) return null;
  const kind = parts[0]!.toUpperCase();
  const targetName = parts[1]!.toLowerCase();
  const roleShort = parts[2]!.toUpperCase();
  if (targetName.length < 2 || targetName.length > 48 || !flatScopeNamePattern.test(targetName)) {
    return null;
  }

  if (kind === "DEPT") {
    const roleId = departmentRoleIdByShort[roleShort];
    return roleId ? { scope: "DEPARTMENT", departmentName: targetName, roleId } : null;
  }
  if (kind === "PROJ") {
    const roleId = projectRoleIdByShort[roleShort];
    return roleId ? { scope: "PROJECT", projectName: targetName, roleId } : null;
  }
  return null;
}

export const projectMembershipRoles = [
  "admin",
  "auditor",
  "developer",
  "user",
  "reviewer",
] as const;

export type ProjectMembershipRole = (typeof projectMembershipRoles)[number];

export const assignableProjectMembershipRoles = [
  "admin",
  "auditor",
  "developer",
  "user",
  "reviewer",
] as const satisfies readonly ProjectMembershipRole[];

export type AssignableProjectMembershipRole =
  (typeof assignableProjectMembershipRoles)[number];

export const resourceRelations = [
  "OWNER",
  "MAINTAINER",
  "ASSIGNED",
  "SESSION_PARTICIPANT",
  "PROJECT_ANY",
] as const;

export type ResourceRelation = (typeof resourceRelations)[number];

export interface BuiltinProjectCapabilityGrantView {
  capability: ProjectCapability;
  relations: readonly ResourceRelation[];
}

export interface BuiltinProjectRoleView {
  id: BuiltinProjectRoleId;
  name: string;
  description: string;
  immutable: true;
  grants: readonly BuiltinProjectCapabilityGrantView[];
  capabilities: readonly ProjectCapability[];
  relations: readonly ResourceRelation[];
}

export const builtinRoleFamilies = [
  "ADMINISTRATION",
  "PROJECT_BUSINESS",
] as const;

export type BuiltinRoleFamily = (typeof builtinRoleFamilies)[number];

export interface AuthorizationCapabilityDefinitionView {
  id: AuthorizationCapability;
  scope: AuthorizationScope;
  sideEffect: boolean;
  sensitiveContent: boolean;
  systemManaged: true;
}

export interface BuiltinRoleCapabilityGrantView {
  capability: AuthorizationCapability;
  relations: readonly ResourceRelation[];
}

export interface BuiltinRoleView {
  id: BuiltinRoleId;
  scope: AuthorizationScope;
  family: BuiltinRoleFamily;
  name: string;
  description: string;
  builtin: true;
  assignable: true;
  systemManaged: true;
  immutable: true;
  revision: number;
  grants: readonly BuiltinRoleCapabilityGrantView[];
  capabilities: readonly AuthorizationCapability[];
  relations: readonly ResourceRelation[];
}

export interface BuiltinRoleCatalogView {
  revision: number;
  capabilities: readonly AuthorizationCapabilityDefinitionView[];
  roles: readonly BuiltinRoleView[];
}

export const authorizationDecisions = [
  "ALLOW",
  "DENY",
  "APPROVAL_REQUIRED",
] as const;

export type AuthorizationDecision = (typeof authorizationDecisions)[number];

export interface ProjectCapabilityDefinition {
  id: ProjectCapability;
  sideEffect: boolean;
  sensitiveContent: boolean;
}

const readOnlySuffixes = [
  "_VIEW",
  "_METADATA_VIEW",
  "_STATUS_VIEW",
  "_VERSION_VIEW",
  "_RETENTION_VIEW",
] as const;

const sensitiveCapabilities = new Set<ProjectCapability>([
  "CAP_AGENT_INSTANCE_TERMINAL_EXEC",
  "CAP_AGENT_SESSION_CONTENT_VIEW",
  "CAP_AGENT_SESSION_EXPORT",
  "CAP_AGENT_MEMORY_CONTENT_VIEW",
  "CAP_AGENT_MEMORY_CONTENT_WRITE",
  "CAP_AGENT_MEMORY_CONTENT_DELETE",
  "CAP_AGENT_MEMORY_CONTENT_PURGE",
  "CAP_AGENT_MEMORY_SEARCH",
  "CAP_AGENT_MEMORY_IMPORT",
  "CAP_AGENT_MEMORY_EXPORT",
  "CAP_VECTOR_DATABASE_CONTENT_VIEW",
  "CAP_AUDIT_SENSITIVE_CONTENT_VIEW",
  "CAP_AUDIT_EXPORT",
  "CAP_TRACE_CONTENT_VIEW",
  "CAP_TRACE_EXPORT",
  "CAP_RUNTIME_LOG_DOWNLOAD",
]);

export const projectCapabilityCatalog: readonly ProjectCapabilityDefinition[] =
  Object.freeze(projectCapabilities.map((id) => Object.freeze({
    id,
    sideEffect: !readOnlySuffixes.some((suffix) => id.endsWith(suffix)),
    sensitiveContent: sensitiveCapabilities.has(id),
  })));

const capabilityDefinitionById = new Map(
  projectCapabilityCatalog.map((definition) => [definition.id, definition]),
);

export function projectCapabilityDefinition(
  id: ProjectCapability,
): ProjectCapabilityDefinition {
  return capabilityDefinitionById.get(id)!;
}

export function isProjectCapability(value: string): value is ProjectCapability {
  return capabilityDefinitionById.has(value as ProjectCapability);
}
