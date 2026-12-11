import { instanceIdSchema } from "@tali/contracts";
import {
  createAccessPolicySchema,
  createInstanceSchema,
  createInstanceLogSessionSchema,
  createTerminalSessionInputSchema,
  updateAccessPolicySchema,
  updateInstanceAccessPoliciesSchema,
  runtimeInventoryResponseSchema,
} from "@tali/contracts";
import { z } from "zod";
import { defineContracts } from "./contract";
import { projectRoute, response } from "./helpers";
import {
  accessPolicyParamsSchema,
  auditQuerySchema,
  domainCollectionSchema,
  instanceParamsSchema,
  openObjectSchema,
  traceListSchema,
  traceParamsSchema,
  traceSchema,
} from "./schemas";

const accessPolicySchema = createAccessPolicySchema.and(z.looseObject({
  id: z.string().uuid(),
  version: z.number().int().positive(),
})).meta({ id: "AccessPolicy" });
const instanceSchema = z.looseObject({
  id: instanceIdSchema,
  name: z.string(),
  status: z.string(),
}).meta({ id: "Instance" });
const instanceLifecycleEventSchema = z.object({
  operationId: z.string().uuid(),
  sequence: z.number().int().positive(),
  type: z.string(),
  level: z.enum(["debug", "info", "warning", "error"]),
  stage: z.string().optional(),
  message: z.string(),
  payload: z.record(z.string(), z.unknown()).optional(),
  occurredAt: z.iso.datetime(),
}).meta({ id: "InstanceLifecycleEvent" });
const instanceLifecycleOperationSchema = z.object({
  id: z.string().uuid(),
  instanceId: instanceIdSchema,
  action: z.enum(["provision", "delete"]),
  status: z.enum(["queued", "running", "succeeded", "failed"]),
  stage: z.string().optional(),
  progress: z.number().int().min(0).max(100),
  currentMessage: z.string(),
  errorCode: z.string().optional(),
  errorSummary: z.string().optional(),
  revision: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  startedAt: z.iso.datetime().optional(),
  finishedAt: z.iso.datetime().optional(),
  updatedAt: z.iso.datetime(),
  events: z.array(instanceLifecycleEventSchema),
}).meta({ id: "InstanceLifecycleOperation" });

const workloadIdentity = z.looseObject({
  collectedAt: z.iso.datetime(),
  enabled: z.boolean(),
  trustDomain: z.string(),
  instanceId: z.string(),
  instanceName: z.string(),
  runtimeKind: z.enum(["openshell-sandbox", "managed-a2a"]),
  status: z.enum(["ISSUED", "REGISTERED", "PENDING", "UNAVAILABLE"]),
  spiffeId: z.string().nullable(),
  attestationRule: z.string().nullable(),
  attestationSelector: z.string().nullable(),
  ttl: z.string(),
  socketMounted: z.boolean(),
  workloadApiSocket: z.string(),
  svid: openObjectSchema.nullable(),
});
const projectWorkloadIdentity = z.object({
  collectedAt: z.iso.datetime(),
  enabled: z.boolean(),
  trustDomain: z.string(),
  jwtIssuer: z.string(),
  trustBundlePem: z.string().nullable(),
  spireNamespace: z.string(),
  csiDriverRegistered: z.boolean(),
  podInjectorReady: z.boolean(),
  components: z.array(openObjectSchema),
  attestationRules: z.array(openObjectSchema),
  identities: z.array(workloadIdentity),
});

export const instanceContracts = defineContracts([
  projectRoute({
    method: "get", path: "/access-policies", operationId: "listAccessPolicies",
    summary: "List access policies", tags: ["Access policies"],
    responses: { 200: response("Access policy list", z.object({ data: z.array(accessPolicySchema) })) },
  }),
  projectRoute({
    method: "post", path: "/access-policies", operationId: "createAccessPolicy",
    summary: "Create an access policy", tags: ["Access policies"], request: { body: createAccessPolicySchema },
    responses: { 201: response("Created access policy", accessPolicySchema) },
  }),
  projectRoute({
    method: "get", path: "/access-policies/{policyId}", operationId: "getAccessPolicy",
    summary: "Read an access policy", tags: ["Access policies"], request: { params: accessPolicyParamsSchema },
    responses: { 200: response("Access policy", accessPolicySchema) },
  }),
  projectRoute({
    method: "put", path: "/access-policies/{policyId}", operationId: "updateAccessPolicy",
    summary: "Update an access policy", tags: ["Access policies"],
    request: { params: accessPolicyParamsSchema, body: updateAccessPolicySchema },
    responses: { 200: response("Updated access policy", accessPolicySchema) },
  }),
  projectRoute({
    method: "delete", path: "/access-policies/{policyId}", operationId: "deleteAccessPolicy",
    summary: "Delete an access policy", tags: ["Access policies"], request: { params: accessPolicyParamsSchema },
    responses: { 204: response("Access policy deleted") },
  }),
  projectRoute({
    method: "get", path: "/access-policies/{policyId}/versions", operationId: "listAccessPolicyVersions",
    summary: "List access policy versions", tags: ["Access policies"], request: { params: accessPolicyParamsSchema },
    responses: { 200: response("Access policy versions", z.object({ data: domainCollectionSchema })) },
  }),
  projectRoute({
    method: "get", path: "/runtime-inventory", operationId: "listRuntimeInventory",
    summary: "List the unified Project Runtime Inventory", tags: ["Instances"],
    responses: { 200: response("Unified Runtime Inventory", runtimeInventoryResponseSchema) },
  }),
  projectRoute({
    method: "get", path: "/instances", operationId: "listInstances",
    summary: "List runtime Instances", tags: ["Instances"],
    responses: { 200: response("Instance list", z.object({ data: z.array(instanceSchema) })) },
  }),
  projectRoute({
    method: "post", path: "/instances", operationId: "createInstance",
    summary: "Create a runtime Instance", tags: ["Instances"], request: { body: createInstanceSchema },
    responses: { 202: response("Instance provisioning accepted", z.object({
      instanceId: instanceIdSchema,
      operation: instanceLifecycleOperationSchema,
    })) },
  }),
  projectRoute({
    method: "get", path: "/instances/{instanceId}", operationId: "getInstance",
    summary: "Read a runtime Instance", tags: ["Instances"], request: { params: instanceParamsSchema },
    responses: { 200: response("Instance", instanceSchema) },
  }),
  projectRoute({
    method: "get", path: "/instances/{instanceId}/operations/{operationId}", operationId: "getInstanceLifecycleOperation",
    summary: "Read an Instance lifecycle operation", tags: ["Instances"],
    request: { params: instanceParamsSchema.extend({ operationId: z.string().uuid() }) },
    responses: { 200: response("Instance lifecycle operation", instanceLifecycleOperationSchema) },
  }),
  projectRoute({
    method: "get", path: "/instances/{instanceId}/operations/{operationId}/events", operationId: "streamInstanceLifecycleOperation",
    summary: "Stream an Instance lifecycle operation", tags: ["Instances"],
    request: { params: instanceParamsSchema.extend({ operationId: z.string().uuid() }) },
    responses: { 200: response("Instance lifecycle event stream", z.string(), "text/event-stream") },
  }),
  projectRoute({
    method: "delete", path: "/instances/{instanceId}", operationId: "deleteInstance",
    summary: "Delete a runtime Instance", tags: ["Instances"], request: { params: instanceParamsSchema },
    responses: { 202: response("Instance deletion accepted", openObjectSchema) },
  }),
  projectRoute({
    method: "put", path: "/instances/{instanceId}/access-policies", operationId: "updateInstanceAccessPolicies",
    summary: "Update Instance access policies", tags: ["Instances"],
    request: { params: instanceParamsSchema, body: updateInstanceAccessPoliciesSchema },
    responses: { 200: response("Updated Instance", instanceSchema) },
  }),
  projectRoute({
    method: "put", path: "/instances/{instanceId}/capabilities", operationId: "updateInstanceCapabilities",
    summary: "Bind or unbind Skills, MCP Servers, Vector Databases, and Memory for an Instance", tags: ["Instances"],
    request: {
      params: instanceParamsSchema,
      body: z.object({
        skillIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
        mcpServerIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
        knowledgeSourceIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
        durableMemoryId: z.string().uuid().nullable().optional(),
      }).strict(),
    },
    responses: { 200: response("Updated Instance and optional reload result", openObjectSchema) },
  }),
  projectRoute({
    method: "put", path: "/instances/{instanceId}/skills", operationId: "updateInstanceSkills",
    summary: "Update Instance Skills and dynamically reload them in the Sandbox", tags: ["Instances"],
    request: {
      params: instanceParamsSchema,
      body: z.object({ skillIds: z.array(z.string().trim().min(1).max(160)).max(64) }).strict(),
    },
    responses: { 200: response("Updated Instance and Skill reload result", openObjectSchema) },
  }),
  projectRoute({
    method: "post", path: "/instances/{instanceId}/reload-skills", operationId: "reloadInstanceSkills",
    summary: "Dynamically reload bound Skills inside a running Sandbox", tags: ["Instances"],
    request: { params: instanceParamsSchema },
    responses: { 200: response("Skill reload result", openObjectSchema) },
  }),
  projectRoute({
    method: "get", path: "/instances/{instanceId}/resources", operationId: "getInstanceResources",
    summary: "Read live CPU, Memory, and Workspace PVC usage for an Instance", tags: ["Instances"],
    request: { params: instanceParamsSchema },
    responses: { 200: response("Instance runtime resource usage", openObjectSchema) },
  }),
  projectRoute({
    method: "get", path: "/instances/{instanceId}/interaction", operationId: "getInstanceInteraction",
    summary: "Read Instance interaction access", tags: ["Instances"], request: { params: instanceParamsSchema },
    responses: { 200: response("Instance interaction access", openObjectSchema) },
  }),
  projectRoute({
    method: "get", path: "/instances/{instanceId}/logs", operationId: "getInstanceLogs",
    summary: "Read Instance runtime logs", tags: ["Instances"], request: { params: instanceParamsSchema },
    responses: { 200: response("Instance runtime logs", openObjectSchema) },
  }),
  projectRoute({
    method: "post", path: "/instances/{instanceId}/log-sessions", operationId: "createInstanceLogSession",
    summary: "Create a read-only Instance live log session", tags: ["Instances"],
    request: { params: instanceParamsSchema, body: createInstanceLogSessionSchema },
    responses: { 201: response("Created live log session", openObjectSchema) },
  }),
  projectRoute({
    method: "post", path: "/instances/{instanceId}/terminal-sessions", operationId: "createInstanceTerminalSession",
    summary: "Create an Instance terminal session", tags: ["Instances"],
    request: { params: instanceParamsSchema, body: createTerminalSessionInputSchema },
    responses: { 201: response("Created terminal session", openObjectSchema) },
  }),
  projectRoute({
    method: "post", path: "/instances/{instanceId}/web-ui-sessions", operationId: "createInstanceWebUiSession",
    summary: "Create an Instance Web UI session", tags: ["Instances"],
    description: "Create a short-lived, Relay-authenticated Web UI session. Requires a same-origin request and access to the ready Instance.",
    request: { params: instanceParamsSchema },
    responses: { 201: response("Created Web UI session", z.object({
      id: z.string().uuid(), credential: z.string(), expiresAt: z.iso.datetime(), contentUrl: z.string(),
    })) },
  }),
  projectRoute({
    method: "patch", path: "/instances/{instanceId}/web-ui-sessions", operationId: "renewInstanceWebUiSession",
    summary: "Renew or close an Instance Web UI session", tags: ["Instances"],
    description: "Renew or close a Web UI session belonging to the current Relay login and Instance. Requires a same-origin request.",
    request: { params: instanceParamsSchema, body: z.object({
      id: z.string().uuid(), credential: z.string(), close: z.boolean().optional(),
    }) },
    responses: { 200: response("Renewed or closed Web UI session", z.union([
      z.object({ expiresAt: z.iso.datetime() }), z.object({ closed: z.literal(true) }),
    ])) },
  }),
  projectRoute({
    method: "get", path: "/instances/{instanceId}/terminal-targets", operationId: "listInstanceTerminalTargets",
    summary: "List Instance terminal targets", tags: ["Instances"], request: { params: instanceParamsSchema },
    responses: { 200: response("Terminal target list", z.object({ data: domainCollectionSchema })) },
  }),
  projectRoute({
    method: "get", path: "/instances/{instanceId}/audit", operationId: "listInstanceAuditEvents",
    summary: "List Instance audit events", tags: ["Instances"], request: { params: instanceParamsSchema },
    responses: { 200: response("Instance audit events", z.object({ data: domainCollectionSchema })) },
  }),
  projectRoute({
    method: "get", path: "/instances/{instanceId}/identity", operationId: "getInstanceWorkloadIdentity",
    summary: "Read an Instance's workload identity and live SVID status", tags: ["Instances"],
    request: { params: instanceParamsSchema },
    responses: { 200: response("Instance workload identity", workloadIdentity) },
  }),
  projectRoute({
    method: "get", path: "/workload-identity", operationId: "getProjectWorkloadIdentity",
    summary: "Read the Project's workload identity infrastructure and Instance identities", tags: ["Instances"],
    responses: { 200: response("Project workload identities and infrastructure status", projectWorkloadIdentity) },
  }),
  projectRoute({
    method: "get", path: "/audit-logs/sandbox", operationId: "listSandboxAuditLogs",
    summary: "List Project sandbox audit events with sensitive fields gated by Capability", tags: ["Audit logs"],
    request: { query: z.object({
      instanceId: instanceIdSchema.optional(),
      include_sensitive: z.enum(["true", "false"]).optional(),
    }) },
    responses: { 200: response("Sandbox audit events and source sandboxes", z.object({
      data: z.array(z.looseObject({
        instanceId: z.string(), instanceName: z.string(), sandboxName: z.string(), agentPlatform: z.string(),
      })),
      sandboxes: z.array(z.object({
        id: z.string(),
        name: z.string(),
        sandboxName: z.string(),
        status: z.string(),
        agentPlatform: z.string(),
        eventCount: z.number().int(),
        error: z.string().optional(),
      })),
    })) },
  }),
  projectRoute({
    method: "get", path: "/audit-logs", operationId: "listAuditLogs",
    summary: "List Project audit logs", tags: ["Audit logs"], request: { query: auditQuerySchema },
    responses: { 200: response("Audit log page", openObjectSchema) },
  }),
  projectRoute({
    method: "get", path: "/audit-logs/export", operationId: "exportAuditLogs",
    summary: "Export Project audit logs", tags: ["Audit logs"], request: { query: auditQuerySchema },
    responses: { 200: response("Audit log CSV", z.string(), "text/csv") },
  }),
  projectRoute({
    method: "get", path: "/traces", operationId: "listTraces",
    summary: "List Project traces", tags: ["Traces"],
    responses: { 200: response("Trace list", traceListSchema) },
  }),
  projectRoute({
    method: "get", path: "/traces/{traceId}", operationId: "getTrace",
    summary: "Read a Project trace", tags: ["Traces"], request: { params: traceParamsSchema },
    responses: { 200: response("Trace", traceSchema) },
  }),
]);
