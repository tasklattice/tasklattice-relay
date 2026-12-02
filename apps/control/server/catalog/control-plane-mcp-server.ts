import { randomUUID } from "node:crypto";
import {
  agentPlatformIds,
  type Instance as Agent,
  type McpToolDefinition,
  type MemoryRuntimeType,
  type ProjectCapability,
  type ProjectOverviewRange,
} from "@tali/contracts";
import { z } from "zod";
import { AccessPolicyService } from "../access-policies/access-policy-service";
import { AccessPolicyStore } from "../access-policies/access-policy-store";
import { problemResponse } from "../http/responses";
import { InstanceService } from "../instances/instance-service";
import { durableMemoryEnabledForProject } from "../memories/durable-memory-feature";
import { MemoryRepository } from "../memories/memory-repository";
import { MemoryService } from "../memories/memory-service";
import { ModelRoutingService } from "../model-routings/model-routing-service";
import { createStructuredLogger } from "../observability/structured-logger";
import { ProjectOverviewService } from "../overview/project-overview-service";
import { ProjectStore } from "../projects/project-store";
import { LiteLLMClient } from "../providers/litellm-client";
import { ResourceCatalogService } from "./resource-catalog-service";

const PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = {
  name: "tali-control-plane-mcp",
  version: "1.0.0",
} as const;
const MCP_ACTOR = "control-plane-mcp";
const logger = createStructuredLogger("control");

export type ControlPlaneMcpToolGroup =
  | "project.overview"
  | "project.governance"
  | "project.agents"
  | "project.memories";

export type ControlPlaneMcpAccessLevel = "read" | "write" | "destructive";

export interface ControlPlaneMcpDependencies {
  store: ProjectStore;
  instances: Pick<
    InstanceService,
    "list" | "get" | "create" | "destroy" | "updateAccessPolicies"
  >;
  memories: Pick<
    MemoryService,
    | "listResources"
    | "getResource"
    | "provision"
    | "rename"
    | "attachExisting"
    | "detachBinding"
    | "listFacts"
    | "listExperiences"
    | "listInsights"
    | "delete"
  >;
  catalog: Pick<ResourceCatalogService, "catalog">;
  overview: Pick<ProjectOverviewService, "overview">;
  accessPolicies: Pick<AccessPolicyService, "list">;
  modelRoutings: Pick<ModelRoutingService, "list">;
}

interface ToolSpec<TSchema extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  title: string;
  description: string;
  group: ControlPlaneMcpToolGroup;
  capability: ProjectCapability;
  restMapping: string;
  readOnly: boolean;
  destructive?: boolean;
  idempotent?: boolean;
  requiresDurableMemory?: boolean;
  inputSchema: TSchema;
  execute: (
    args: z.infer<TSchema>,
    deps: ControlPlaneMcpDependencies,
  ) => Promise<unknown>;
}

function defineTool<TSchema extends z.ZodTypeAny>(
  spec: ToolSpec<TSchema>,
): ToolSpec {
  return spec as unknown as ToolSpec;
}

function summarizeAgent(agent: Agent) {
  return {
    id: agent.id,
    name: agent.name,
    description: agent.description,
    agentPlatform: agent.agentPlatform,
    servingMode: agent.servingMode ?? "interactive",
    status: agent.status,
    runtimePhase: agent.runtimePhase ?? null,
    modelRoutingId: agent.modelRoutingId,
    model: agent.model,
    accessPolicyIds: agent.accessPolicyIds,
    skillIds: agent.skillIds ?? [],
    mcpServerIds: agent.mcpServerIds ?? [],
    knowledgeSourceIds: agent.knowledgeSourceIds ?? [],
    durableMemoryId: agent.durableMemoryId ?? null,
    memory: agent.memory ?? null,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
    ...(agent.error ? { error: agent.error } : {}),
  };
}

const emptyObjectSchema = z.object({}).strict();
const agentPlatformSchema = z.enum(agentPlatformIds);

const toolSpecs: readonly ToolSpec[] = [
  // ── Project Overview & Discovery ─────────────────────────────────────────
  defineTool({
    name: "project_get_overview",
    title: "Get Project Overview",
    description:
      "Retrieve Project-level KPIs, active Agent counts, Run metrics, budget utilization, and attention items.",
    group: "project.overview",
    capability: "CAP_USAGE_VIEW",
    restMapping: "GET /api/v1/projects/{projectId}/overview",
    readOnly: true,
    idempotent: true,
    inputSchema: z.object({
      range: z.enum(["24h", "7d", "30d"]).default("7d"),
      timezone: z.string().trim().min(1).max(80).default("UTC"),
    }).strict(),
    execute: async (input, deps) => {
      const overview = await deps.overview.overview(
        input.range as ProjectOverviewRange,
        input.timezone,
      );
      return {
        range: overview.range,
        kpis: overview.kpis,
        modelAssignment: overview.modelAssignment,
        attention: overview.attention.slice(0, 20),
        agentActivity: overview.agentActivity.slice(0, 30),
      };
    },
  }),
  defineTool({
    name: "catalog_list_resources",
    title: "List Project Catalog Resources",
    description:
      "List available Skills, MCP Servers, Vector Databases, and Agent Specializations registered in this Project.",
    group: "project.overview",
    capability: "CAP_MCP_SERVER_VIEW",
    restMapping: "GET /api/v1/projects/{projectId}/catalog",
    readOnly: true,
    idempotent: true,
    inputSchema: emptyObjectSchema,
    execute: async (_input, deps) => {
      const catalog = await deps.catalog.catalog();
      return {
        skills: catalog.skills.map((skill) => ({
          id: skill.id,
          name: skill.name,
          version: skill.version,
          description: skill.description,
          trustLevel: skill.trustLevel,
          compatibleAgents: skill.compatibleAgents,
        })),
        mcpServers: catalog.mcpServers.map((server) => ({
          id: server.id,
          name: server.name,
          alias: server.alias,
          category: server.category,
          status: server.status,
          transport: server.transport,
          toolCount: server.tools.length,
        })),
        vectorDatabases: catalog.vectorDatabases.map((db) => ({
          id: db.id,
          name: db.name,
          provider: db.provider,
          status: db.status,
        })),
        specializations: catalog.specializations.map((spec) => ({
          id: spec.id,
          name: spec.name,
          description: spec.description,
        })),
      };
    },
  }),
  defineTool({
    name: "model_routing_list",
    title: "List Model Routings",
    description:
      "List configured Model Routings in this Project, including status and default selection.",
    group: "project.governance",
    capability: "CAP_MODEL_ROUTING_VIEW",
    restMapping: "GET /api/v1/projects/{projectId}/model-routings",
    readOnly: true,
    idempotent: true,
    inputSchema: emptyObjectSchema,
    execute: async (_input, deps) => {
      const routings = await deps.modelRoutings.list();
      return {
        items: routings.map((routing) => ({
          id: routing.id,
          name: routing.name,
          description: routing.description,
          status: routing.status,
          isDefault: routing.isDefault,
          mode: routing.routingPolicy.mode,
          complianceDomain: routing.complianceDomain,
          updatedAt: routing.updatedAt,
        })),
      };
    },
  }),
  defineTool({
    name: "access_policy_list",
    title: "List Access Policies",
    description:
      "List MCP tool Access Policies configured in this Project.",
    group: "project.governance",
    capability: "CAP_ACCESS_POLICY_VIEW",
    restMapping: "GET /api/v1/projects/{projectId}/access-policies",
    readOnly: true,
    idempotent: true,
    inputSchema: emptyObjectSchema,
    execute: async (_input, deps) => {
      const policies = await deps.accessPolicies.list();
      return {
        items: policies.map((policy) => ({
          id: policy.id,
          name: policy.name,
          status: policy.status,
          serverRuleCount: policy.serverRules.length,
          updatedAt: policy.updatedAt,
        })),
      };
    },
  }),

  // ── Agent / Instance Management ──────────────────────────────────────────
  defineTool({
    name: "agent_list",
    title: "List Agents",
    description:
      "List Agent Instances in this Project with optional filtering by platform or status.",
    group: "project.agents",
    capability: "CAP_AGENT_INSTANCE_CONFIG_VIEW",
    restMapping: "GET /api/v1/projects/{projectId}/instances",
    readOnly: true,
    idempotent: true,
    inputSchema: z.object({
      agentPlatform: agentPlatformSchema.optional(),
      status: z.enum(["PROVISIONING", "READY", "FAILED", "DESTROYING"]).optional(),
    }).strict(),
    execute: async (input, deps) => {
      const items = (await deps.instances.list())
        .filter((item) => !input.agentPlatform || item.agentPlatform === input.agentPlatform)
        .filter((item) => !input.status || item.status === input.status)
        .map(summarizeAgent);
      return { totalCount: items.length, items };
    },
  }),
  defineTool({
    name: "agent_get",
    title: "Get Agent Details",
    description:
      "Get full configuration, status, bound capabilities, and recent logs for a specific Agent Instance.",
    group: "project.agents",
    capability: "CAP_AGENT_INSTANCE_CONFIG_VIEW",
    restMapping: "GET /api/v1/projects/{projectId}/instances/{instanceId}",
    readOnly: true,
    idempotent: true,
    inputSchema: z.object({
      instanceId: z.string().trim().min(1).max(160),
    }).strict(),
    execute: async (input, deps) => {
      const agent = await deps.instances.get(input.instanceId);
      if (!agent) throw new Error(`Agent Instance '${input.instanceId}' was not found.`);
      return {
        ...summarizeAgent(agent),
        systemPrompt: agent.systemPrompt,
        policyId: agent.policyId,
        httpEndpoint: agent.httpEndpoint ?? null,
        recentLogs: agent.logs.slice(-20),
      };
    },
  }),
  defineTool({
    name: "agent_create",
    title: "Create Agent",
    description:
      "Create and provision a new Agent Instance (hermes, openclaw, codex, or claude) in this Project. Uses the Project's default READY Model Routing and active Access Policy when omitted.",
    group: "project.agents",
    capability: "CAP_AGENT_INSTANCE_CREATE",
    restMapping: "POST /api/v1/projects/{projectId}/instances",
    readOnly: false,
    destructive: false,
    idempotent: false,
    inputSchema: z.object({
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().max(500).default(""),
      agentPlatform: agentPlatformSchema.default("hermes"),
      systemPrompt: z.string().trim().min(10).max(8_000),
      modelRoutingId: z.string().trim().min(1).max(160).optional(),
      accessPolicyIds: z.array(z.string().trim().min(1).max(160)).min(1).max(20).optional(),
      skillIds: z.array(z.string().trim().min(1).max(160)).max(64).default([]),
      mcpServerIds: z.array(z.string().trim().min(1).max(160)).max(64).default([]),
      knowledgeSourceIds: z.array(z.string().trim().min(1).max(160)).max(64).default([]),
      memoryMode: z.enum(["native", "durable"]).default("native"),
      durableMemoryId: z.string().uuid().optional(),
    }).strict(),
    execute: async (input, deps) => {
      let modelRoutingId = input.modelRoutingId;
      if (!modelRoutingId) {
        const routings = await deps.modelRoutings.list();
        const readyDefault =
          routings.find((r) => r.isDefault && r.status === "READY")
          ?? routings.find((r) => r.status === "READY");
        if (!readyDefault) {
          throw new Error(
            "No READY Model Routing was found in this Project. Specify modelRoutingId or configure a Model Routing first.",
          );
        }
        modelRoutingId = readyDefault.id;
      }

      let accessPolicyIds = input.accessPolicyIds;
      if (!accessPolicyIds) {
        const policies = await deps.accessPolicies.list();
        const active =
          policies.find((p) => p.status === "ACTIVE" && p.name === "Default")
          ?? policies.find((p) => p.status === "ACTIVE");
        if (!active) {
          throw new Error(
            "No ACTIVE Access Policy was found in this Project. Specify accessPolicyIds first.",
          );
        }
        accessPolicyIds = [active.id];
      }

      const created = await deps.instances.create(
        {
          name: input.name,
          description: input.description,
          runtime: "openshell",
          agentPlatform: input.agentPlatform,
          systemPrompt: input.systemPrompt,
          modelRoutingId,
          accessPolicyIds,
          skillIds: input.skillIds,
          mcpServerIds: input.mcpServerIds,
          knowledgeSourceIds: input.knowledgeSourceIds,
          ...(input.durableMemoryId
            ? { durableMemoryId: input.durableMemoryId }
            : input.memoryMode === "native"
              ? { memory: { mode: "native", citations: "auto" } }
              : {}),
        },
        MCP_ACTOR,
      );
      return summarizeAgent(created);
    },
  }),
  defineTool({
    name: "agent_update_access_policies",
    title: "Update Agent Access Policies",
    description:
      "Update the Access Policies attached to an existing Agent Instance without recreating its Sandbox.",
    group: "project.agents",
    capability: "CAP_AGENT_INSTANCE_ACCESS_POLICY_ASSIGN",
    restMapping: "PUT /api/v1/projects/{projectId}/instances/{instanceId}/access-policies",
    readOnly: false,
    destructive: false,
    idempotent: true,
    inputSchema: z.object({
      instanceId: z.string().trim().min(1).max(160),
      accessPolicyIds: z.array(z.string().trim().min(1).max(160)).min(1).max(20),
    }).strict(),
    execute: async (input, deps) => {
      const updated = await deps.instances.updateAccessPolicies(
        input.instanceId,
        input.accessPolicyIds,
        MCP_ACTOR,
      );
      if (!updated) {
        throw new Error(`Agent Instance '${input.instanceId}' was not found.`);
      }
      return summarizeAgent(updated);
    },
  }),
  defineTool({
    name: "agent_delete",
    title: "Delete Agent",
    description:
      "Queue deletion of an Agent Instance and revoke its runtime credentials.",
    group: "project.agents",
    capability: "CAP_AGENT_INSTANCE_DELETE",
    restMapping: "DELETE /api/v1/projects/{projectId}/instances/{instanceId}",
    readOnly: false,
    destructive: true,
    idempotent: true,
    inputSchema: z.object({
      instanceId: z.string().trim().min(1).max(160),
    }).strict(),
    execute: async (input, deps) => {
      const removed = await deps.instances.destroy(input.instanceId);
      if (!removed) {
        throw new Error(`Agent Instance '${input.instanceId}' was not found.`);
      }
      return { instanceId: input.instanceId, status: "DESTROYING" };
    },
  }),

  // ── Durable Memory Management ────────────────────────────────────────────
  defineTool({
    name: "memory_list",
    title: "List Project Memories",
    description:
      "List Project Durable Memories with optional search query and status filter.",
    group: "project.memories",
    capability: "CAP_AGENT_MEMORY_CONFIG_VIEW",
    restMapping: "GET /api/v1/projects/{projectId}/memories",
    readOnly: true,
    idempotent: true,
    requiresDurableMemory: true,
    inputSchema: z.object({
      query: z.string().trim().min(1).max(200).optional(),
      status: z.enum(["provisioning", "ready", "unbound", "degraded", "deleting"]).optional(),
      limit: z.number().int().min(1).max(100).default(25),
    }).strict(),
    execute: async (input, deps) => {
      return deps.memories.listResources({
        limit: input.limit,
        ...(input.query ? { query: input.query } : {}),
        ...(input.status ? { statuses: [input.status] } : {}),
      });
    },
  }),
  defineTool({
    name: "memory_get",
    title: "Get Memory Details",
    description:
      "Get detailed Durable Memory metadata, active binding, binding history, and item counts.",
    group: "project.memories",
    capability: "CAP_AGENT_MEMORY_CONFIG_VIEW",
    restMapping: "GET /api/v1/projects/{projectId}/memories/{memoryId}",
    readOnly: true,
    idempotent: true,
    requiresDurableMemory: true,
    inputSchema: z.object({
      memoryId: z.string().uuid(),
    }).strict(),
    execute: async (input, deps) => deps.memories.getResource(input.memoryId),
  }),
  defineTool({
    name: "memory_create",
    title: "Create Durable Memory",
    description:
      "Provision a new Project Durable Memory bank that can be attached to an Agent Instance.",
    group: "project.memories",
    capability: "CAP_AGENT_MEMORY_CONFIG_UPDATE",
    restMapping: "POST /api/v1/projects/{projectId}/memories",
    readOnly: false,
    destructive: false,
    idempotent: false,
    requiresDurableMemory: true,
    inputSchema: z.object({
      displayName: z.string().trim().min(1).max(120),
    }).strict(),
    execute: async (input, deps) => {
      const created = await deps.memories.provision({
        actorId: MCP_ACTOR,
        displayName: input.displayName,
        idempotencyKey: `mcp-memory-create:${randomUUID()}`,
      });
      return {
        id: created.id,
        displayName: created.displayName,
        status: created.status,
        provider: created.provider,
        createdAt: created.createdAt.toISOString(),
      };
    },
  }),
  defineTool({
    name: "memory_rename",
    title: "Rename Durable Memory",
    description: "Rename an existing Project Durable Memory.",
    group: "project.memories",
    capability: "CAP_AGENT_MEMORY_CONFIG_UPDATE",
    restMapping: "PATCH /api/v1/projects/{projectId}/memories/{memoryId}",
    readOnly: false,
    destructive: false,
    idempotent: true,
    requiresDurableMemory: true,
    inputSchema: z.object({
      memoryId: z.string().uuid(),
      displayName: z.string().trim().min(1).max(120),
    }).strict(),
    execute: async (input, deps) =>
      deps.memories.rename(input.memoryId, input.displayName, MCP_ACTOR),
  }),
  defineTool({
    name: "memory_bind_agent",
    title: "Bind Memory to Agent",
    description:
      "Attach an existing unbound Durable Memory to an Agent Instance.",
    group: "project.memories",
    capability: "CAP_AGENT_MEMORY_CONFIG_UPDATE",
    restMapping: "POST /api/v1/projects/{projectId}/memories/{memoryId}/bindings",
    readOnly: false,
    destructive: false,
    idempotent: false,
    requiresDurableMemory: true,
    inputSchema: z.object({
      memoryId: z.string().uuid(),
      instanceId: z.string().trim().min(1).max(160),
    }).strict(),
    execute: async (input, deps) => {
      const agent = await deps.instances.get(input.instanceId);
      if (!agent) {
        throw new Error(`Agent Instance '${input.instanceId}' was not found.`);
      }
      return deps.memories.attachExisting({
        actorId: MCP_ACTOR,
        idempotencyKey: `mcp-memory-bind:${input.memoryId}:${input.instanceId}:${randomUUID()}`,
        instanceId: agent.id,
        memoryId: input.memoryId,
        runtimeType: agent.agentPlatform as MemoryRuntimeType,
      });
    },
  }),
  defineTool({
    name: "memory_unbind_agent",
    title: "Unbind Memory from Agent",
    description:
      "Detach an active Durable Memory binding from its Agent while retaining memory contents.",
    group: "project.memories",
    capability: "CAP_AGENT_MEMORY_CONFIG_UPDATE",
    restMapping: "DELETE /api/v1/projects/{projectId}/memories/{memoryId}/bindings/{bindingId}",
    readOnly: false,
    destructive: false,
    idempotent: true,
    requiresDurableMemory: true,
    inputSchema: z.object({
      memoryId: z.string().uuid(),
      bindingId: z.string().uuid(),
    }).strict(),
    execute: async (input, deps) =>
      deps.memories.detachBinding(input.memoryId, input.bindingId, MCP_ACTOR),
  }),
  defineTool({
    name: "memory_list_items",
    title: "List Memory Items",
    description:
      "List stored facts, experiences, or insights inside a Project Durable Memory.",
    group: "project.memories",
    capability: "CAP_AGENT_MEMORY_CONTENT_VIEW",
    restMapping: "GET /api/v1/projects/{projectId}/memories/{memoryId}/{kind}",
    readOnly: true,
    idempotent: true,
    requiresDurableMemory: true,
    inputSchema: z.object({
      memoryId: z.string().uuid(),
      kind: z.enum(["facts", "experiences", "insights"]).default("facts"),
      query: z.string().trim().min(1).max(200).optional(),
      limit: z.number().int().min(1).max(100).default(25),
    }).strict(),
    execute: async (input, deps) => {
      const pageInput = {
        memoryId: input.memoryId,
        limit: input.limit,
        ...(input.query ? { query: input.query } : {}),
      };
      if (input.kind === "experiences") {
        return deps.memories.listExperiences(pageInput);
      }
      if (input.kind === "insights") {
        return deps.memories.listInsights(pageInput);
      }
      return deps.memories.listFacts(pageInput);
    },
  }),
  defineTool({
    name: "memory_delete",
    title: "Delete Durable Memory",
    description:
      "Delete an unbound Project Durable Memory and purge its provider bank.",
    group: "project.memories",
    capability: "CAP_AGENT_MEMORY_CONTENT_DELETE",
    restMapping: "DELETE /api/v1/projects/{projectId}/memories/{memoryId}",
    readOnly: false,
    destructive: true,
    idempotent: true,
    requiresDurableMemory: true,
    inputSchema: z.object({
      memoryId: z.string().uuid(),
    }).strict(),
    execute: async (input, deps) => {
      const deleted = await deps.memories.delete(input.memoryId, MCP_ACTOR);
      return {
        id: deleted.id,
        status: deleted.status,
      };
    },
  }),
];

const toolSpecByName = new Map<string, ToolSpec>(
  toolSpecs.map((spec) => [spec.name, spec]),
);

export const CONTROL_PLANE_MCP_TOOL_NAMES: string[] = toolSpecs.map((spec) => spec.name);
export const CONTROL_PLANE_MCP_READ_ONLY_TOOLS: string[] = toolSpecs
  .filter((spec) => spec.readOnly)
  .map((spec) => spec.name);

function toMcpInputJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  const { $schema: _ignored, ...rest } = jsonSchema;
  return {
    type: "object",
    properties: {},
    ...rest,
  };
}

function accessLevelForTool(spec: ToolSpec): ControlPlaneMcpAccessLevel {
  if (spec.destructive) return "destructive";
  return spec.readOnly ? "read" : "write";
}

export function controlPlaneMcpToolList() {
  return toolSpecs.map((spec) => ({
    name: spec.name,
    title: spec.title,
    description: spec.description,
    inputSchema: toMcpInputJsonSchema(spec.inputSchema),
    annotations: {
      readOnlyHint: spec.readOnly,
      destructiveHint: Boolean(spec.destructive),
      idempotentHint: Boolean(spec.idempotent ?? spec.readOnly),
      openWorldHint: false,
    },
    _meta: {
      scope: "project" as const,
      group: spec.group,
      capability: spec.capability,
      accessLevel: accessLevelForTool(spec),
      restMapping: spec.restMapping,
    },
  }));
}

export function controlPlaneMcpToolDefinitions(
  discoveredAt = new Date().toISOString(),
): McpToolDefinition[] {
  return controlPlaneMcpToolList().map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    discoveredAt,
  }));
}

export function createControlPlaneMcpDependencies(
  projectId: string,
): ControlPlaneMcpDependencies {
  const store = new ProjectStore(projectId);
  const litellm = new LiteLLMClient();
  const instances = new InstanceService(store);
  const memories = new MemoryService(new MemoryRepository(projectId, store.database()));
  const catalog = new ResourceCatalogService(store);
  const overview = new ProjectOverviewService(store, instances);
  const accessPolicies = new AccessPolicyService(
    new AccessPolicyStore(projectId, store.database()),
    store,
    litellm,
  );
  const modelRoutings = new ModelRoutingService(store, litellm);
  return {
    store,
    instances,
    memories,
    catalog,
    overview,
    accessPolicies,
    modelRoutings,
  };
}

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

function jsonRpcSuccess(id: string | number | null, result: unknown) {
  return { jsonrpc: "2.0" as const, id, result };
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
) {
  return { jsonrpc: "2.0" as const, id, error: { code, message } };
}

async function dispatchJsonRpcMessage(
  projectId: string,
  raw: unknown,
  deps: ControlPlaneMcpDependencies,
): Promise<Record<string, unknown> | null> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return jsonRpcError(null, -32600, "Invalid JSON-RPC request.");
  }
  const msg = raw as Partial<JsonRpcRequest>;
  const id = msg.id !== undefined ? msg.id : null;
  const isNotification = msg.id === undefined;

  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return isNotification
      ? null
      : jsonRpcError(id, -32600, "Invalid JSON-RPC 2.0 envelope.");
  }

  switch (msg.method) {
    case "initialize": {
      const requested = typeof msg.params?.protocolVersion === "string"
        ? msg.params.protocolVersion
        : PROTOCOL_VERSION;
      return jsonRpcSuccess(id, {
        protocolVersion: requested || PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: SERVER_INFO,
        instructions: [
          "TaskLattice Relay built-in Control Plane MCP server scoped strictly to the active Project.",
          "Tool groups: project.overview (overview & catalog), project.governance (model routings & access policies), project.agents (Agent lifecycle), project.memories (Durable Memory lifecycle & inspection).",
          "Access Policies enforce per-tool read/write/destructive isolation.",
        ].join(" "),
      });
    }
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;
    case "ping":
      return jsonRpcSuccess(id, {});
    case "tools/list":
      return jsonRpcSuccess(id, { tools: controlPlaneMcpToolList() });
    case "tools/call": {
      const params = msg.params ?? {};
      const toolName = typeof params.name === "string" ? params.name : "";
      const spec = toolSpecByName.get(toolName);
      if (!spec) {
        return jsonRpcError(id, -32602, `Unknown tool '${toolName}'.`);
      }
      const startedAt = Date.now();
      const accessLevel = accessLevelForTool(spec);
      if (spec.requiresDurableMemory && !durableMemoryEnabledForProject(projectId)) {
        logger.log("warning", "control.mcp.tool_call", {
          projectId,
          tool: spec.name,
          group: spec.group,
          capability: spec.capability,
          accessLevel,
          outcome: "feature_disabled",
          durationMs: Date.now() - startedAt,
        });
        return jsonRpcSuccess(id, {
          content: [{
            type: "text",
            text: JSON.stringify({
              code: "feature_disabled",
              error: "Durable Memory is not enabled for this Project.",
            }),
          }],
          isError: true,
        });
      }
      const rawArgs =
        params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
          ? params.arguments
          : {};
      const parsed = spec.inputSchema.safeParse(rawArgs);
      if (!parsed.success) {
        logger.log("warning", "control.mcp.tool_call", {
          projectId,
          tool: spec.name,
          group: spec.group,
          capability: spec.capability,
          accessLevel,
          outcome: "validation_failed",
          durationMs: Date.now() - startedAt,
        });
        return jsonRpcSuccess(id, {
          content: [{
            type: "text",
            text: JSON.stringify({
              code: "validation_failed",
              error: "Invalid tool arguments.",
              issues: parsed.error.issues.map((issue) => ({
                path: issue.path.join("."),
                message: issue.message,
              })),
            }),
          }],
          isError: true,
        });
      }
      try {
        const result = await spec.execute(parsed.data, deps);
        logger.log("info", "control.mcp.tool_call", {
          projectId,
          tool: spec.name,
          group: spec.group,
          capability: spec.capability,
          accessLevel,
          outcome: "succeeded",
          durationMs: Date.now() - startedAt,
        });
        return jsonRpcSuccess(id, {
          content: [{ type: "text", text: JSON.stringify(result) }],
          isError: false,
        });
      } catch (error) {
        logger.log("warning", "control.mcp.tool_call", {
          projectId,
          tool: spec.name,
          group: spec.group,
          capability: spec.capability,
          accessLevel,
          outcome: "failed",
          durationMs: Date.now() - startedAt,
        });
        return jsonRpcSuccess(id, {
          content: [{
            type: "text",
            text: JSON.stringify({
              error: error instanceof Error ? error.message : "Tool execution failed.",
            }),
          }],
          isError: true,
        });
      }
    }
    default:
      return isNotification
        ? null
        : jsonRpcError(id, -32601, `Method '${msg.method}' is not supported.`);
  }
}

export async function handleControlPlaneMcpRequest(
  projectId: string,
  request: Request,
  deps?: ControlPlaneMcpDependencies,
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === "DELETE") {
    return new Response(null, { status: 204 });
  }
  if (method !== "POST") {
    return problemResponse(
      405,
      "Method Not Allowed. Use POST for stateless MCP Streamable HTTP.",
      {
        code: "method_not_allowed",
        title: "Method Not Allowed",
        headers: { Allow: "POST, DELETE" },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify(jsonRpcError(null, -32700, "Invalid JSON payload.")),
      { status: 400, headers: { "Content-Type": "application/json" } },
    );
  }

  const resolvedDeps = deps ?? createControlPlaneMcpDependencies(projectId);
  if (Array.isArray(body)) {
    if (body.length === 0) {
      return new Response(
        JSON.stringify(jsonRpcError(null, -32600, "Empty JSON-RPC batch.")),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }
    const responses = (
      await Promise.all(body.map((item) => dispatchJsonRpcMessage(projectId, item, resolvedDeps)))
    ).filter((item): item is Record<string, unknown> => item !== null);
    if (responses.length === 0) {
      return new Response(null, { status: 202 });
    }
    return new Response(JSON.stringify(responses), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  const response = await dispatchJsonRpcMessage(projectId, body, resolvedDeps);
  if (response === null) {
    return new Response(null, { status: 202 });
  }
  return new Response(JSON.stringify(response), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
