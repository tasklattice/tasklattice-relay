import type { PlatformAuditLogEvent } from "@tali/contracts";
import type { PlatformPrincipal } from "../auth/auth";
import { requireAuth } from "../auth/auth";
import { prisma } from "../db/prisma";
import type { PrismaClient } from "../generated/prisma/client";
import { decodePathSegments, matchSegments, type MethodSpec } from "../http/route-pattern";
import { sanitizeAuditValue } from "../observability/log-redaction";
import { AuditLogService } from "./audit-log-service";
import {
  decisiveAdmissionEvidence,
  type AdmissionEvidence,
} from "../authorization/authorization-context";

const maxBodyBytes = 64 * 1024;
const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const operationSegments = new Set([
  "discover",
  "exports",
  "inherit",
  "invalidate",
  "provision",
  "refresh",
  "redact",
  "reextract",
  "replay",
  "restore",
  "rotate-model-credential",
  "suspend",
  "switch",
  "sync",
  "validate",
  "verify",
]);

interface AuditDescriptor {
  action: string;
  objectId?: string;
  objectType: string;
  operation: string;
  projectId?: string;
}

export interface CapturedAuditRequest {
  admission?: readonly AdmissionEvidence[];
  auth?: PlatformPrincipal;
  body?: unknown;
  descriptor: AuditDescriptor;
  ipAddress: string;
  method: string;
  parameters?: Record<string, unknown>;
  path: string;
  requestId: string;
  startedAt: number;
  trace?: PlatformAuditLogEvent["trace"];
  userAgent: string;
}

const resources: ReadonlyArray<{ segment: string; prefix: string; type: string }> = [
  { segment: "terminal-sessions", prefix: "terminal_session", type: "Terminal Session" },
  { segment: "access-policies", prefix: "access_policy", type: "Access Policy" },
  { segment: "model-routings", prefix: "model_routing", type: "Routing" },
  { segment: "mcp-servers", prefix: "mcp_server", type: "MCP Server" },
  { segment: "vector-databases", prefix: "vector_database", type: "Vector Database" },
  { segment: "invitations", prefix: "project_member", type: "Project Member" },
  { segment: "providers", prefix: "provider", type: "Provider" },
  { segment: "instances", prefix: "instance", type: "Instance" },
  { segment: "memories", prefix: "memory", type: "Memory" },
  { segment: "policies", prefix: "runtime_policy", type: "Runtime Policy" },
  { segment: "members", prefix: "project_member", type: "Project Member" },
  { segment: "models", prefix: "model", type: "Model" },
  { segment: "skills", prefix: "skill", type: "Skill" },
  { segment: "agents", prefix: "agent_garden_agent", type: "Agent Garden Agent" },
  { segment: "quota", prefix: "project_quota", type: "Project Quota" },
];

const STATIC_AUDIT_ROUTES: ReadonlyArray<{
  methods: MethodSpec;
  pattern: string;
  build: (params: Record<string, string>, method: string) => AuditDescriptor;
}> = [
  {
    methods: "GET",
    pattern: ":projectId/instances/:instanceId/ui/*",
    build: (p) => ({
      action: "agent_ui.open",
      objectType: "Agent Web UI",
      operation: "open",
      projectId: p.projectId!,
      objectId: p.instanceId!,
    }),
  },
  { methods: "PUT", pattern: "api/v1/access-context", build: () => ({ action: "user.access_context_select", objectType: "Access Context", operation: "switch" }) },
  { methods: "GET", pattern: "api/v1/projects", build: () => ({ action: "user.project_context_sync", objectType: "Project Membership", operation: "sync" }) },
  { methods: "POST", pattern: "api/v1/projects", build: () => ({ action: "project.create", objectType: "Project", operation: "create" }) },
  { methods: "POST", pattern: "api/v1/platform/projects", build: () => ({ action: "platform.project_create", objectType: "Project", operation: "create" }) },
  { methods: "POST", pattern: "api/v1/platform/departments", build: () => ({ action: "platform.department_create", objectType: "Department", operation: "create" }) },
  { methods: "PUT", pattern: "api/v1/platform/settings", build: () => ({ action: "platform.settings_update", objectId: "platform", objectType: "Platform Settings", operation: "update" }) },
  { methods: "PUT", pattern: "api/v1/platform/infrastructure", build: () => ({ action: "platform.infrastructure_update", objectId: "platform", objectType: "Platform Infrastructure", operation: "update" }) },
  { methods: "POST", pattern: "api/v1/platform/infrastructure/validate", build: () => ({ action: "platform.infrastructure_validate", objectId: "platform", objectType: "Platform Infrastructure", operation: "validate" }) },
  { methods: "PUT", pattern: "api/v1/platform/security", build: () => ({ action: "platform.security_update", objectId: "platform", objectType: "Platform Security", operation: "update" }) },
  { methods: "PUT", pattern: "api/v1/platform/security/role-bindings", build: () => ({ action: "platform.security_role_bindings_update", objectId: "platform", objectType: "Platform Security Role Bindings", operation: "update" }) },
  { methods: "POST", pattern: "api/v1/platform/security/validate", build: () => ({ action: "platform.security_validate", objectId: "platform", objectType: "Platform Security", operation: "validate" }) },
  { methods: "PUT", pattern: "api/v1/platform/email", build: () => ({ action: "platform.email_update", objectId: "platform", objectType: "Platform Email", operation: "update" }) },
  { methods: "POST", pattern: "api/v1/platform/email/validate", build: () => ({ action: "platform.email_validate", objectId: "platform", objectType: "Platform Email", operation: "validate" }) },
  { methods: "PATCH", pattern: "api/v1/departments/:id", build: (p) => ({ action: "department.update", objectId: p.id!, objectType: "Department", operation: "update" }) },
  { methods: "PUT", pattern: "api/v1/departments/:id/settings", build: (p) => ({ action: "department.settings_update", objectId: p.id!, objectType: "Department Settings", operation: "update" }) },
  { methods: "POST", pattern: "api/auth/sign-in/username", build: () => ({ action: "auth.login", objectType: "Session", operation: "login" }) },
  { methods: "POST", pattern: "api/auth/sign-out", build: () => ({ action: "auth.logout", objectType: "Session", operation: "logout" }) },
  { methods: "GET", pattern: "api/auth/callback/corporate-sso", build: () => ({ action: "auth.sso_callback", objectType: "Session", operation: "login" }) },
  { methods: "PATCH", pattern: "api/v1/profile", build: () => ({ action: "profile.update", objectType: "User Profile", operation: "update" }) },
  { methods: "POST", pattern: "api/v1/profile/password", build: () => ({ action: "credential.rotate", objectType: "Credential", operation: "rotate" }) },
  { methods: "POST", pattern: "api/v1/notifications/read-all", build: () => ({ action: "notification.read_all", objectType: "Notification", operation: "update" }) },
  { methods: "PATCH", pattern: "api/v1/notifications/:id", build: (p) => ({ action: "notification.update", objectId: p.id!, objectType: "Notification", operation: "update" }) },
  { methods: "POST", pattern: "api/v1/demo-agents/:id", build: (p) => ({ action: "demo_agent.execute", objectId: p.id!, objectType: "Demo Agent", operation: "execute" }) },
  { methods: "POST", pattern: "api/v1/runtime-bridge/coordinators/:coordId/agents/:agentId", build: (p) => ({ action: "agent_delegation.execute", objectId: p.agentId!, objectType: "A2A Agent", operation: "execute" }) },
  { methods: "POST", pattern: "api/v1/runtime-bridge/coordinators/:coordId/vector-databases/:dbId/search", build: (p) => ({ action: "vector_database.search", objectId: p.dbId!, objectType: "Vector Database", operation: "search" }) },
  { methods: "POST", pattern: "api/v1/runtime-bridge/coordinators/:coordId/memory/:op", build: (p) => (p.op === "recall" || p.op === "retain" ? { action: `memory.${p.op}`, objectId: p.coordId!, objectType: "Durable Memory", operation: p.op } : undefined as unknown as AuditDescriptor) },
];

const AGENT_RUNTIME_OPERATIONS: Record<string, readonly [string, string]> = {
  "runs/events": ["run_event", "observe"],
  "resources/knowledge/search": ["knowledge_search", "search"],
  "resources/mcp/call": ["mcp_call", "execute"],
  "resources/models/complete": ["model_complete", "execute"],
};

function resolveResourceAudit(
  method: string,
  tail: readonly string[],
  options: { prefix?: string; typePrefix?: string; projectId?: string; keepDeleteCustomOp?: boolean },
): AuditDescriptor | undefined {
  const resource = resources.find((candidate) => tail.includes(candidate.segment));
  if (!resource) return undefined;
  const resourceIndex = tail.lastIndexOf(resource.segment);
  const possibleId = tail[resourceIndex + 1];
  const customOperation = tail.find((segment) => operationSegments.has(segment));
  const operation = method === "DELETE"
    ? (options.keepDeleteCustomOp ? customOperation ?? "delete" : "delete")
    : customOperation
      ? customOperation.replaceAll("-", "_")
      : resource.segment === "invitations"
        ? "invite"
        : method === "POST"
          ? "create"
          : "update";
  return {
    action: `${options.prefix ?? ""}${resource.prefix}.${operation}`,
    ...(possibleId && !operationSegments.has(possibleId) && possibleId !== "discover"
      ? { objectId: possibleId }
      : {}),
    objectType: `${options.typePrefix ?? ""}${resource.type}`,
    operation,
    ...(options.projectId ? { projectId: options.projectId } : {}),
  };
}

async function captureBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/application\/(?:[^;]+\+)?json/i.test(contentType)) {
    return contentType ? { contentType, retained: false } : undefined;
  }
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maxBodyBytes) {
    return { byteLength: contentLength, retained: false, reason: "body_too_large" };
  }
  try {
    const text = await request.clone().text();
    if (!text) return undefined;
    if (Buffer.byteLength(text, "utf8") > maxBodyBytes) {
      return {
        byteLength: Buffer.byteLength(text, "utf8"),
        retained: false,
        reason: "body_too_large",
      };
    }
    return sanitizeAuditValue(JSON.parse(text));
  } catch {
    return { retained: false, reason: "unparseable_json" };
  }
}

function descriptor(method: string, path: string): AuditDescriptor | undefined {
  const segments = decodePathSegments(path);
  if (!segments) return undefined;

  // Department assignment route needs the matched literal segment ("models" | "model-routings")
  const deptAssign = path.match(
    /^\/api\/v1\/departments\/([^/]+)\/(models|model-routings)\/([^/]+)\/assignments(?:\/([^/]+))?$/,
  );
  if (deptAssign && (method === "POST" || method === "DELETE")) {
    const routing = deptAssign[2] === "model-routings";
    const operation = method === "POST" ? "assign" : "unassign";
    return {
      action: `department_${routing ? "model_routing" : "model"}.${operation}`,
      objectId: decodeURIComponent(deptAssign[3]!),
      objectType: routing ? "Department Routing" : "Department Model",
      operation,
    };
  }

  for (const route of STATIC_AUDIT_ROUTES) {
    const params = matchSegments(method, segments, route.methods, route.pattern);
    if (!params) continue;
    const built = route.build(params, method);
    if (built) return built;
  }

  // Department generic resource mutations
  if (segments[0] === "api" && segments[1] === "v1" && segments[2] === "departments" && segments.length >= 5) {
    if (!UNSAFE_METHODS.has(method)) return undefined;
    return resolveResourceAudit(method, segments.slice(4), {
      prefix: "department_",
      typePrefix: "Department ",
      keepDeleteCustomOp: true,
    });
  }

  // Runtime-bridge agent operations
  const agentRuntimeOp = path.match(
    /^\/api\/v1\/runtime-bridge\/agents\/([^/]+)\/versions\/([^/]+)\/(runs\/events|resources\/knowledge\/search|resources\/mcp\/call|resources\/models\/complete)$/,
  );
  if (agentRuntimeOp && method === "POST") {
    const op = AGENT_RUNTIME_OPERATIONS[agentRuntimeOp[3]!]!;
    return {
      action: `agent_runtime.${op[0]}`,
      objectId: decodeURIComponent(agentRuntimeOp[1]!),
      objectType: "Agent Runtime",
      operation: op[1],
    };
  }

  // Project-scoped routes
  if (segments[0] !== "api" || segments[1] !== "v1" || segments[2] !== "projects" || !segments[3]) {
    return undefined;
  }
  const projectId = segments[3];
  const tail = segments.slice(4);
  if (!tail.length) {
    const operation = method === "DELETE" ? "delete" : "update";
    return { action: `project.${operation}`, objectId: projectId, objectType: "Project", operation, projectId };
  }
  if (!UNSAFE_METHODS.has(method)) return undefined;

  if (tail[0] === "instances" && tail[2] === "access-policies") {
    return {
      action: "instance.access_policies_update",
      ...(tail[1] ? { objectId: tail[1] } : {}),
      objectType: "Instance",
      operation: "update",
      projectId,
    };
  }
  if (tail[0] === "role" && method === "PUT") {
    return { action: "project_role.switch", objectId: projectId, objectType: "Project Role", operation: "switch", projectId };
  }
  if (tail[0] === "agents") {
    const operation = tail[2] === "test-runs"
      ? "test"
      : tail[2] === "publications"
        ? "publish"
        : method === "PATCH"
          ? "update"
          : "create";
    return {
      action: `agent.${operation}`,
      ...(tail[1] ? { objectId: tail[1] } : {}),
      objectType: "Agent",
      operation,
      projectId,
    };
  }
  if (tail[0] === "catalog" && tail[1] === "vector-databases" && tail[3] === "chunks") {
    if (tail.length === 4 && method === "PUT") {
      return { action: "vector_chunk.batch_upsert", ...(tail[2] ? { objectId: tail[2] } : {}), objectType: "Vector Chunk", operation: "update", projectId };
    }
    if (tail.length === 5 && method === "DELETE") {
      return { action: "vector_chunk.delete", ...(tail[4] ? { objectId: tail[4] } : {}), objectType: "Vector Chunk", operation: "delete", projectId };
    }
  }

  return resolveResourceAudit(method, tail, { projectId }) ?? {
    action: `project.${method.toLowerCase()}`,
    objectId: projectId,
    objectType: "Project",
    operation: method.toLowerCase(),
    projectId,
  };
}

const SENSITIVE_INSTANCE_READS = {
  interaction: ["instance.interact", "Agent Instance"],
  logs: ["instance.logs_view", "Runtime Log"],
  audit: ["instance.audit_view", "Instance Audit"],
} as const;

function sensitiveReadDescriptor(url: URL): AuditDescriptor | undefined {
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const match = pathname.match(
    /^\/api\/v1\/projects\/([^/]+)\/(?:instances\/([^/]+)\/(audit|interaction|logs)|audit-logs(?:\/sandbox)?)$/,
  );
  if (!match) return undefined;
  const projectId = decodeURIComponent(match[1]!);
  if (match[2]) {
    const [action, objectType] = SENSITIVE_INSTANCE_READS[match[3] as keyof typeof SENSITIVE_INSTANCE_READS];
    return { action, objectId: decodeURIComponent(match[2]), objectType, operation: "view", projectId };
  }
  if (url.searchParams.get("include_sensitive") !== "true") return undefined;
  return { action: "audit_log.sensitive_content_view", objectType: "Audit Log", operation: "view", projectId };
}

function traceContext(request: Request): PlatformAuditLogEvent["trace"] | undefined {
  const match = request.headers.get("traceparent")?.match(
    /^[\da-f]{2}-([\da-f]{32})-([\da-f]{16})-[\da-f]{2}$/i,
  );
  return match ? { traceId: match[1]!.toLowerCase(), spanId: match[2]!.toLowerCase() } : undefined;
}

async function buildAuditEnvelope(
  request: Request,
  url: URL,
  requestDescriptor: AuditDescriptor,
  options?: { admission?: readonly AdmissionEvidence[]; body?: unknown },
): Promise<CapturedAuditRequest> {
  let auth: PlatformPrincipal | undefined;
  try {
    auth = await requireAuth(request);
  } catch {
    auth = undefined;
  }
  const parameters = Object.fromEntries(url.searchParams.entries());
  if (requestDescriptor.projectId) parameters.projectId = requestDescriptor.projectId;
  const trace = traceContext(request);
  return {
    ...(options?.admission ? { admission: options.admission } : {}),
    ...(auth ? { auth } : {}),
    ...(options?.body !== undefined ? { body: options.body } : {}),
    descriptor: requestDescriptor,
    ipAddress:
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
      || request.headers.get("x-real-ip")
      || "unknown",
    method: request.method.toUpperCase(),
    ...(Object.keys(parameters).length
      ? { parameters: sanitizeAuditValue(parameters) as Record<string, unknown> }
      : {}),
    path: url.pathname,
    requestId: request.headers.get("x-request-id")?.slice(0, 200) || crypto.randomUUID(),
    startedAt: Date.now(),
    ...(trace ? { trace } : {}),
    userAgent: (request.headers.get("user-agent") || "unknown").slice(0, 1000),
  };
}

export async function captureAuditRequest(
  request: Request,
): Promise<CapturedAuditRequest | undefined> {
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const requestDescriptor = descriptor(method, url.pathname)
    ?? (method === "GET" ? sensitiveReadDescriptor(url) : undefined);
  if (!requestDescriptor) return undefined;
  const body = request.body
    ? requestDescriptor.action.startsWith("agent_runtime.")
      ? { retained: false, reason: "agent_runtime_payload" }
      : await captureBody(request)
    : undefined;
  return buildAuditEnvelope(request, url, requestDescriptor, { body });
}

/**
 * Creates a lightweight audit envelope for a read request only when admission
 * denied it. Successful high-volume reads remain outside the mutation audit
 * stream, while every denied CAP check is still durable and searchable.
 */
export async function captureDeniedAdmissionRequest(
  request: Request,
  evidence: AdmissionEvidence,
): Promise<CapturedAuditRequest> {
  const url = new URL(request.url);
  return buildAuditEnvelope(
    request,
    url,
    {
      action: "authorization.denied",
      ...(evidence.resourceId ? { objectId: evidence.resourceId } : {}),
      objectType: evidence.resourceType,
      operation: "authorize",
      projectId: evidence.projectId,
    },
    { admission: [evidence] },
  );
}

async function responseJson(response: Response): Promise<Record<string, unknown> | undefined> {
  if (!response.headers.get("content-type")?.includes("application/json")) return undefined;
  try {
    const text = await response.clone().text();
    if (!text || Buffer.byteLength(text, "utf8") > maxBodyBytes) return undefined;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function resultSubject(result?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!result) return undefined;
  const nested = result.account ?? result.user;
  return nested && typeof nested === "object" && !Array.isArray(nested)
    ? nested as Record<string, unknown>
    : result;
}

async function principalFromResponseCookie(
  response: Response,
): Promise<PlatformPrincipal | undefined> {
  const cookie = (response.headers.get("set-cookie") ?? "")
    .split(/,(?=\s*[^;,]+=)/)
    .map((value) => value.split(";", 1)[0]?.trim())
    .filter(Boolean)
    .join("; ");
  if (!cookie) return undefined;
  try {
    return await requireAuth(
      new Request("http://tasklattice.local/audit-session", { headers: { cookie } }),
    );
  } catch {
    return undefined;
  }
}

function operationVerb(operation: string, outcome: PlatformAuditLogEvent["outcome"]): string {
  if (outcome !== "success") return "attempted";
  return ({
    bind: "bound",
    create: "created",
    delete: "deleted",
    discover: "discovered",
    execute: "executed",
    invite: "invited",
    login: "signed in",
    logout: "signed out",
    provision: "provisioned",
    refresh: "refreshed",
    rotate: "rotated",
    rotate_model_credential: "rotated",
    suspend: "suspended",
    switch: "switched",
    sync: "synchronized",
    unbind: "unbound",
    update: "updated",
    validate: "validated",
    view: "viewed",
    verify: "verified",
  } as Record<string, string>)[operation] ?? operation;
}

export async function writeAuditResponse(
  captured: CapturedAuditRequest,
  response: Response,
  database: PrismaClient = prisma(),
): Promise<void> {
  const result = await responseJson(response);
  const auth = captured.auth ?? (await principalFromResponseCookie(response));
  const subject = resultSubject(result);
  let projectId = captured.descriptor.projectId;
  if (!projectId && captured.descriptor.action === "project.create") {
    projectId = typeof subject?.id === "string" ? subject.id : undefined;
  }
  const membership = projectId && auth
    ? await database.projectMember.findUnique({
        where: { projectId_userId: { projectId, userId: auth.user.id } },
        select: { role: true },
      })
    : undefined;
  const admission = decisiveAdmissionEvidence(captured.admission ?? []);
  const outcome: PlatformAuditLogEvent["outcome"] =
    response.status === 401 || response.status === 403
      ? "denied"
      : response.status < 400
        ? "success"
        : "failed";
  const actor = auth?.user;
  const body = captured.body && typeof captured.body === "object"
    ? captured.body as Record<string, unknown>
    : undefined;
  const pickString = (...values: unknown[]): string | undefined =>
    values.find((v): v is string => typeof v === "string" && v.length > 0);
  const objectId =
    pickString(subject?.id, subject?.email, captured.descriptor.objectId, body?.id, projectId)
    ?? "platform";
  const objectName =
    pickString(
      subject?.name,
      subject?.displayName,
      subject?.email,
      body?.name,
      body?.displayName,
      body?.email,
    )
    ?? objectId;
  const verb = operationVerb(captured.descriptor.operation, outcome);
  const actorName = actor?.displayName
    || (typeof body?.username === "string" ? body.username : "Anonymous");

  await new AuditLogService(projectId ?? "platform", database).record({
    ...(projectId ? { projectId } : {}),
    actor: {
      type: "user",
      id: actor?.id || (typeof body?.username === "string" ? body.username : "anonymous"),
      name: actorName,
      ...(actor?.email ? { email: actor.email } : {}),
    },
    authorization: {
      role: admission?.roleId || membership?.role || actor?.systemRole || "none",
      decision: admission?.decision === "APPROVAL_REQUIRED"
        ? "approval_required"
        : admission?.decision === "DENY"
          ? "denied"
          : admission?.decision === "ALLOW"
            ? "allowed"
            : outcome === "denied"
              ? "denied"
              : "allowed",
      ...(admission?.capability ? { capability: admission.capability } : {}),
      ...(admission?.reason ? { reason: admission.reason } : {}),
    },
    action: captured.descriptor.action,
    verb,
    object: {
      type: captured.descriptor.objectType,
      id: objectId,
      name: objectName,
    },
    outcome,
    summary: `${actorName} ${verb} ${objectName}.`,
    request: {
      id: captured.requestId,
      method: captured.method,
      route: captured.path,
      ipAddress: captured.ipAddress,
      userAgent: captured.userAgent,
      ...(captured.parameters ? { parameters: captured.parameters } : {}),
      ...(captured.body !== undefined ? { body: captured.body } : {}),
    },
    ...(captured.trace ? { trace: captured.trace } : {}),
    metadata: {
      durationMs: Date.now() - captured.startedAt,
      httpStatus: response.status,
      retentionDays: 90,
      ...(captured.admission?.length
        ? {
            admission: captured.admission.map((item) => ({
              capability: item.capability,
              decision: item.decision,
              relation: item.relation,
              resourceType: item.resourceType,
              ...(item.resourceId ? { resourceId: item.resourceId } : {}),
              ...(item.roleId ? { roleId: item.roleId } : {}),
              ...(item.policyId ? { policyId: item.policyId } : {}),
              reason: item.reason,
            })),
          }
        : {}),
    },
  });
}

export async function purgeExpiredAuditLogs(
  database: PrismaClient = prisma(),
  now = new Date(),
): Promise<number> {
  return database.$transaction(async (transaction) => {
    try {
      const rows = await transaction.$queryRaw<Array<{ acquired: boolean }>>`
        SELECT pg_try_advisory_xact_lock(607392023::bigint) AS acquired
      `;
      if (rows[0]?.acquired === false) return 0;
    } catch {
      // In-memory pg-mem test adapters do not implement pg_try_advisory_xact_lock.
    }
    return new AuditLogService("platform", transaction as unknown as PrismaClient).purgeExpired(90, now);
  });
}
