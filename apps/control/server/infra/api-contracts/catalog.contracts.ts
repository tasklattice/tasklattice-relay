import { publishInstanceCardSchema, saveAgentCardSchema } from "../../domains/agent-garden/managed-agent-card-schemas";
import { openObjectSchema, projectParamsSchema, resourceOperationAcceptedSchema } from "./schemas";
import {
  agentGardenEntrySchema,
  agentGardenSnapshotSchema,
  agentProfileSchema,
  a2aAgentInstanceSchema,
  createAgentProfileSchema,
  createVectorDatabaseDefinitionSchema,
  createVectorFolderSchema,
  createMcpServerDefinitionSchema,
  createSkillDefinitionSchema,
  discoverMcpRegistryInputSchema,
  importSkillsFromRegistrySchema,
  mcpRegistryListResponseSchema,
  mcpRegistryServerResponseSchema,
  mcpRegistryServerSchema,
  mcpServerDefinitionSchema,
  onboardAgentSchema,
  selfHostedMcpLogsSchema,
  selfHostedMcpRuntimeStatusSchema,
  skillDefinitionSchema,
  uploadSkillBundleSchema,
  updateAgentProfileSchema,
  updateVectorDatabaseDefinitionSchema,
  updateVectorDocumentSchema,
  updateVectorFolderSchema,
  updateMcpServerDefinitionSchema,
  updateSkillDefinitionSchema,
  upsertVectorChunksSchema,
  vectorDatabaseDefinitionSchema,
  vectorDatabaseOverviewSchema,
  vectorDatabaseSearchInputSchema,
  vectorDatabaseSearchResultSchema,
  vectorChunkMutationResultSchema,
  vectorDocumentChunksSchema,
  vectorDocumentDetailSchema,
  vectorDocumentSchema,
  vectorFolderSchema,
  vectorDeletionImpactSchema,
  vectorIngestionJobSchema,
} from "@tali/contracts";
import { z } from "zod";
import { defineContracts } from "./contract";
import { projectRoute, response, route } from "./helpers";
import {
  catalogCollectionParamsSchema,
  catalogNamedResourceParamsSchema,
  catalogResourceParamsSchema,
  domainObjectSchema,
  gardenAgentParamsSchema,
  vectorChunkParamsSchema,
  messageSchema,
  runtimeBridgeAgentParamsSchema,
  runtimeBridgeCoordinatorParamsSchema,
  runtimeBridgeVectorDatabaseParamsSchema,
  vectorDocumentParamsSchema,
  vectorFolderParamsSchema,
} from "./schemas";

const catalogSchema = z.object({
  skills: z.array(skillDefinitionSchema),
  mcpServers: z.array(mcpServerDefinitionSchema),
  vectorDatabases: z.array(vectorDatabaseDefinitionSchema),
}).loose().meta({ id: "ResourceCatalog" });

const createCatalogInputSchema = z.union([
  createSkillDefinitionSchema,
  createMcpServerDefinitionSchema,
  createVectorDatabaseDefinitionSchema,
]);
const updateCatalogInputSchema = z.union([
  updateSkillDefinitionSchema,
  updateMcpServerDefinitionSchema,
  updateAgentProfileSchema,
  updateVectorDatabaseDefinitionSchema,
]);
const catalogResourceSchema = z.union([
  selfHostedMcpLogsSchema,
  selfHostedMcpRuntimeStatusSchema,
  skillDefinitionSchema,
  mcpServerDefinitionSchema,
  vectorDatabaseDefinitionSchema,
]);
const vectorDocumentUploadSchema = z.object({
  file: z.string().meta({ contentEncoding: "binary" }),
  folderId: z.string().uuid().nullable().optional(),
  directoryPath: z.string().startsWith("/").optional(),
}).strict().meta({ id: "VectorDocumentUploadForm" });
const queuedVectorDocumentSchema = z.object({
  document: vectorDocumentSchema,
  job: vectorIngestionJobSchema,
}).strict().meta({ id: "QueuedVectorDocument" });
const runtimeMemoryRecallInputSchema = z.object({
  query: z.string().trim().min(1).max(16_000),
  maxItems: z.number().int().min(1).max(12).default(6),
}).strict().meta({ id: "RuntimeMemoryRecallInput" });
const runtimeMemoryRecallResponseSchema = z.object({
  context: z.string().nullable(),
  degraded: z.boolean(),
  itemCount: z.number().int().nonnegative(),
}).strict().meta({ id: "RuntimeMemoryRecallResponse" });
const runtimeMemoryRetainInputSchema = z.object({
  conversationId: z.string().trim().min(1).max(240),
  sessionId: z.string().trim().min(1).max(240).optional(),
  user: z.string().max(64_000),
  assistant: z.string().max(64_000),
  occurredAt: z.iso.datetime().optional(),
  toolSummaries: z.array(z.string().max(8_000)).max(64).default([]),
}).strict().meta({ id: "RuntimeMemoryRetainInput" });
const runtimeMemoryRetainResponseSchema = z.object({
  accepted: z.literal(true),
  conversationId: z.string(),
}).strict().meta({ id: "RuntimeMemoryRetainResponse" });

const difyAgentParams = projectParamsSchema.extend({ agentId: z.string().min(1) });
const difyRpcId = z.union([z.string(), z.number()]).nullable();
const difyRpcRequest = z.object({
  jsonrpc: z.literal("2.0").optional(),
  id: difyRpcId.optional(),
  method: z.enum(["SendMessage", "message/send", "tasks/send"]),
  params: openObjectSchema,
});
const difyRpcResponse = z.object({ jsonrpc: z.literal("2.0"), id: difyRpcId }).and(z.union([
  z.object({ result: openObjectSchema }),
  z.object({ error: z.object({ code: z.number(), message: z.string() }) }),
]));

export const catalogContracts = defineContracts([
  projectRoute({
    method: "get", path: "/catalog", operationId: "getResourceCatalog",
    summary: "Read the Project resource catalog", tags: ["Resource catalog"],
    responses: { 200: response("Resource catalog", catalogSchema) },
  }),
  projectRoute({
    method: "post", path: "/catalog/{kind}", operationId: "createCatalogResource",
    summary: "Create a catalog resource", tags: ["Resource catalog"],
    request: { params: catalogCollectionParamsSchema, body: createCatalogInputSchema },
    responses: { 201: response("Created catalog resource", catalogResourceSchema) },
  }),
  projectRoute({
    method: "put", path: "/catalog/{kind}/{id}", operationId: "updateCatalogResource",
    summary: "Update a catalog resource", tags: ["Resource catalog"],
    request: { params: catalogResourceParamsSchema, body: updateCatalogInputSchema },
    responses: { 200: response("Updated catalog resource", catalogResourceSchema) },
  }),
  projectRoute({
    method: "delete", path: "/catalog/{kind}/{id}", operationId: "deleteCatalogResource",
    summary: "Delete a catalog resource", tags: ["Resource catalog"],
    request: { params: catalogResourceParamsSchema },
    responses: { 200: response("Deleted catalog resource", messageSchema) },
  }),
  projectRoute({
    method: "put", path: "/catalog/vector-databases/{id}/chunks", operationId: "upsertVectorChunks",
    summary: "Embed and upsert built-in PostgreSQL vector chunks", tags: ["Vector Databases"],
    request: { params: catalogNamedResourceParamsSchema, body: upsertVectorChunksSchema },
    responses: { 200: response("Upserted vector chunks", vectorChunkMutationResultSchema) },
  }),
  projectRoute({
    method: "get", path: "/catalog/vector-databases/{id}", operationId: "getVectorDatabaseOverview",
    summary: "Read a Vector Database, its documents, and ingestion activity", tags: ["Vector Databases"],
    request: { params: catalogNamedResourceParamsSchema },
    responses: { 200: response("Vector Database overview", vectorDatabaseOverviewSchema) },
  }),
  projectRoute({
    method: "post", path: "/catalog/vector-databases/{id}/documents", operationId: "queueVectorDocument",
    summary: "Queue a document for Docling parsing and vector indexing", tags: ["Vector Databases"],
    request: {
      params: catalogNamedResourceParamsSchema,
      body: vectorDocumentUploadSchema,
      contentType: "multipart/form-data",
    },
    responses: { 202: response("Queued Vector Document", queuedVectorDocumentSchema) },
  }),
  projectRoute({
    method: "post", path: "/catalog/vector-databases/{id}/folders", operationId: "createVectorFolder",
    summary: "Create a logical folder in a Vector Database", tags: ["Vector Databases"],
    request: { params: catalogNamedResourceParamsSchema, body: createVectorFolderSchema },
    responses: { 201: response("Created Vector Folder", vectorFolderSchema) },
  }),
  projectRoute({
    method: "patch", path: "/catalog/vector-databases/{id}/folders/{folderId}", operationId: "updateVectorFolder",
    summary: "Rename or move a logical Vector Database folder", tags: ["Vector Databases"],
    request: { params: vectorFolderParamsSchema, body: updateVectorFolderSchema },
    responses: { 200: response("Updated Vector Folder", vectorFolderSchema) },
  }),
  projectRoute({
    method: "delete", path: "/catalog/vector-databases/{id}/folders/{folderId}", operationId: "deleteVectorFolder",
    summary: "Recursively delete a Vector Database folder", tags: ["Vector Databases"],
    request: { params: vectorFolderParamsSchema },
    responses: { 200: response("Deleted Vector Folder impact", vectorDeletionImpactSchema) },
  }),
  projectRoute({
    method: "get", path: "/catalog/vector-databases/{id}/documents/{documentId}", operationId: "getVectorDocument",
    summary: "Read a Vector Document and a lightweight indexed-text preview", tags: ["Vector Databases"],
    request: { params: vectorDocumentParamsSchema },
    responses: { 200: response("Vector Document", vectorDocumentDetailSchema) },
  }),
  projectRoute({
    method: "get", path: "/catalog/vector-databases/{id}/documents/{documentId}/chunks", operationId: "getVectorDocumentChunks",
    summary: "Read the active chunks for a Vector Document", tags: ["Vector Databases"],
    request: { params: vectorDocumentParamsSchema },
    responses: { 200: response("Vector Document chunks", vectorDocumentChunksSchema) },
  }),
  projectRoute({
    method: "patch", path: "/catalog/vector-databases/{id}/documents/{documentId}", operationId: "updateVectorDocument",
    summary: "Update a Vector Database file and propagate metadata without re-embedding", tags: ["Vector Databases"],
    request: { params: vectorDocumentParamsSchema, body: updateVectorDocumentSchema },
    responses: { 200: response("Updated Vector Document", vectorDocumentSchema) },
  }),
  projectRoute({
    method: "delete", path: "/catalog/vector-databases/{id}/documents/{documentId}", operationId: "deleteVectorDocument",
    summary: "Delete a Vector Document and its chunks", tags: ["Vector Databases"],
    request: { params: vectorDocumentParamsSchema },
    responses: { 200: response("Deleted Vector Document", messageSchema) },
  }),
  projectRoute({
    method: "post", path: "/catalog/vector-databases/{id}/search", operationId: "searchVectorDatabase",
    summary: "Test Vector Database recall", tags: ["Vector Databases"],
    request: { params: catalogNamedResourceParamsSchema, body: vectorDatabaseSearchInputSchema },
    responses: { 200: response("Vector Database search results", vectorDatabaseSearchResultSchema) },
  }),
  projectRoute({
    method: "delete", path: "/catalog/vector-databases/{id}/chunks/{chunkId}", operationId: "deleteVectorChunk",
    summary: "Delete a built-in PostgreSQL vector chunk", tags: ["Vector Databases"],
    request: { params: vectorChunkParamsSchema },
    responses: { 200: response("Deleted vector chunk", messageSchema) },
  }),
  projectRoute({
    method: "post", path: "/catalog/mcp-servers/{id}/discover", operationId: "discoverMcpServerTools",
    summary: "Discover MCP server tools", tags: ["Resource catalog"],
    request: { params: catalogNamedResourceParamsSchema },
    responses: { 200: response("Discovered MCP server", mcpServerDefinitionSchema) },
  }),
  projectRoute({
    method: "get", path: "/catalog/mcp-servers/{id}/runtime", operationId: "getSelfHostedMcpRuntime",
    summary: "Inspect Kubernetes runtime status for a self-hosted MCP server", tags: ["Resource catalog"],
    request: { params: catalogNamedResourceParamsSchema },
    responses: { 200: response("Self-hosted MCP runtime status", selfHostedMcpRuntimeStatusSchema) },
  }),
  projectRoute({
    method: "get", path: "/catalog/mcp-servers/{id}/logs", operationId: "getSelfHostedMcpLogs",
    summary: "Read container logs for a self-hosted MCP server Pod", tags: ["Resource catalog"],
    request: { params: catalogNamedResourceParamsSchema },
    responses: { 200: response("Self-hosted MCP container logs", selfHostedMcpLogsSchema) },
  }),
  projectRoute({
    method: "post", path: "/catalog/mcp-servers/{id}/restart", operationId: "restartSelfHostedMcp",
    summary: "Rolling restart a self-hosted MCP server Pod", tags: ["Resource catalog"],
    request: { params: catalogNamedResourceParamsSchema },
    responses: { 202: response("Self-hosted MCP restart queued", mcpServerDefinitionSchema) },
  }),
  projectRoute({
    method: "post", path: "/catalog/mcp-servers/{id}/redeploy", operationId: "redeploySelfHostedMcp",
    summary: "Redeploy a self-hosted MCP server Deployment", tags: ["Resource catalog"],
    request: { params: catalogNamedResourceParamsSchema },
    responses: { 202: response("Self-hosted MCP redeploy queued", mcpServerDefinitionSchema) },
  }),
  projectRoute({
    method: "post", path: "/catalog/skills/{id}/verify", operationId: "verifySkillArtifact",
    summary: "Verify a Skill artifact", tags: ["Resource catalog"],
    request: { params: catalogNamedResourceParamsSchema },
    responses: { 200: response("Verified Skill", skillDefinitionSchema) },
  }),
  projectRoute({
    method: "get", path: "/catalog/skills/{id}/archive", operationId: "downloadSkillArtifact",
    summary: "Download a Skill artifact", tags: ["Resource catalog"],
    request: { params: catalogNamedResourceParamsSchema },
    responses: { 200: response("Skill archive", z.string().meta({ contentEncoding: "binary" }), "application/gzip") },
  }),
  projectRoute({
    method: "get", path: "/skills/{...path}", operationId: "readProjectSkillDiscovery",
    summary: "Read Project Agent Skills discovery index, SKILL.md, or versioned archive",
    description: "Serves /.well-known/agent-skills/index.json, <skill>/SKILL.md, and <skill>/versions/<version>/artifact under the Project isolation boundary.",
    tags: ["Resource catalog"],
    request: {
      params: z.object({
        projectId: z.string().min(1),
        "...path": z.string().min(1),
      }),
    },
    responses: { 200: response("Skill discovery index, markdown, or tar.gz archive", domainObjectSchema) },
  }),
  projectRoute({
    method: "post", path: "/skills/upload", operationId: "uploadProjectSkillBundle",
    summary: "Upload a Skill bundle (SKILL.md or archive) into the Project catalog",
    tags: ["Resource catalog"],
    request: { body: uploadSkillBundleSchema },
    responses: { 201: response("Uploaded Skill definition", skillDefinitionSchema) },
  }),
  projectRoute({
    method: "post", path: "/skills/import", operationId: "importProjectSkillsFromRegistry",
    summary: "Import verified Skills from a Well-Known Agent Skills registry",
    tags: ["Resource catalog"],
    request: { body: importSkillsFromRegistrySchema },
    responses: { 200: response("Skill registry import summary", domainObjectSchema) },
  }),
  projectRoute({
    method: "get", path: "/mcp-registry/v0.1/servers", operationId: "listProjectMcpRegistryServers",
    summary: "List Project MCP servers using the Official MCP Registry v0.1 specification",
    tags: ["Resource catalog"],
    responses: { 200: response("MCP Registry v0.1 server list", mcpRegistryListResponseSchema) },
  }),
  projectRoute({
    method: "get", path: "/mcp-registry/v0.1/servers/{serverName}/versions/{version}", operationId: "getProjectMcpRegistryServerVersion",
    summary: "Read a Project MCP server manifest (server.json) by name and version",
    tags: ["Resource catalog"],
    request: {
      params: z.object({
        projectId: z.string().min(1),
        serverName: z.string().min(1),
        version: z.string().min(1),
      }),
    },
    responses: { 200: response("MCP Registry v0.1 server manifest", mcpRegistryServerResponseSchema) },
  }),
  projectRoute({
    method: "post", path: "/mcp-registry/v0.1/publish", operationId: "publishProjectMcpRegistryServer",
    summary: "Publish a standard server.json manifest into the Project MCP catalog",
    tags: ["Resource catalog"],
    request: { body: mcpRegistryServerSchema },
    responses: { 201: response("Published MCP Registry v0.1 server", mcpRegistryServerResponseSchema) },
  }),
  projectRoute({
    method: "post", path: "/mcp-registry/discover", operationId: "discoverExternalMcpRegistry",
    summary: "Fetch available server.json entries from an upstream MCP Registry v0.1 endpoint",
    tags: ["Resource catalog"],
    request: { body: discoverMcpRegistryInputSchema },
    responses: { 200: response("External MCP Registry v0.1 server list", mcpRegistryListResponseSchema) },
  }),
  projectRoute({
    method: "get", path: "/profiles", operationId: "listAgentProfiles",
    summary: "List reusable Agent Profiles for the Project",
    tags: ["Resource catalog"],
    responses: { 200: response("Agent Profiles", z.object({ data: z.array(agentProfileSchema) })) },
  }),
  projectRoute({
    method: "post", path: "/profiles", operationId: "createAgentProfile",
    summary: "Create a reusable Agent Profile bundling Prompt, MCP, Skills, Vector DBs, and Memory",
    tags: ["Resource catalog"],
    request: { body: createAgentProfileSchema },
    responses: { 201: response("Created Agent Profile", agentProfileSchema) },
  }),
  projectRoute({
    method: "put", path: "/profiles/{profileId}", operationId: "updateAgentProfile",
    summary: "Update a reusable Agent Profile",
    tags: ["Resource catalog"],
    request: {
      params: z.object({ projectId: z.string().min(1), profileId: z.string().min(1) }),
      body: updateAgentProfileSchema,
    },
    responses: { 200: response("Updated Agent Profile", agentProfileSchema) },
  }),
  projectRoute({
    method: "delete", path: "/profiles/{profileId}", operationId: "deleteAgentProfile",
    summary: "Delete a reusable Agent Profile",
    tags: ["Resource catalog"],
    request: {
      params: z.object({ projectId: z.string().min(1), profileId: z.string().min(1) }),
    },
    responses: { 200: response("Deleted Agent Profile", messageSchema) },
  }),
  projectRoute({
    method: "post", path: "/agent-garden/cards", operationId: "saveManagedAgentCard",
    summary: "Create or update a managed Agent card", tags: ["Agent Garden"],
    request: { body: saveAgentCardSchema },
    responses: { 201: response("Saved Agent card", agentGardenEntrySchema) },
  }),
  projectRoute({
    method: "post", path: "/agent-garden/publish-instance", operationId: "publishInstanceAgentCard",
    summary: "Publish an Instance as a managed Agent card", tags: ["Agent Garden"],
    request: { body: publishInstanceCardSchema },
    responses: { 201: response("Published Agent card", agentGardenEntrySchema) },
  }),
  projectRoute({
    method: "get", path: "/agent-garden/dify/{agentId}/agent-card.json", operationId: "getDifyAgentCard",
    summary: "Read an onboarded Dify workflow's A2A Agent Card", tags: ["Agent Garden"],
    request: { params: difyAgentParams },
    responses: { 200: response("Dify A2A Agent Card", z.looseObject({
      name: z.string(),
      description: z.string(),
      url: z.string(),
      version: z.string(),
      supportedInterfaces: z.array(z.looseObject({
        url: z.string(), protocolBinding: z.literal("JSONRPC"), protocolVersion: z.string(),
      })),
    })) },
  }),
  projectRoute({
    method: "post", path: "/agent-garden/dify/{agentId}/a2a", operationId: "sendDifyAgentMessage",
    summary: "Send an A2A JSON-RPC message to an onboarded Dify Agent", tags: ["Agent Garden"],
    request: { params: difyAgentParams, body: difyRpcRequest },
    responses: { 200: response("Dify A2A JSON-RPC result or protocol error", difyRpcResponse) },
  }),
  projectRoute({
    method: "get", path: "/agent-garden", operationId: "getAgentGarden",
    summary: "Read the Project Agent Garden", tags: ["Agent Garden"],
    responses: { 200: response("Agent Garden snapshot", agentGardenSnapshotSchema) },
  }),
  projectRoute({
    method: "post", path: "/agent-garden/onboard", operationId: "onboardGardenAgent",
    summary: "Onboard an A2A Agent into the Project Agent Garden",
    description: "Deploy an A2A-compatible container image or register an existing Agent through its A2A 1.0 Agent Card. The implementation framework is not part of the onboarding contract.",
    tags: ["Agent Garden"],
    request: { body: onboardAgentSchema },
    responses: { 202: response("Resource operation queued", resourceOperationAcceptedSchema) },
  }),
  projectRoute({
    method: "delete", path: "/agent-garden/agents/{id}", operationId: "removeGardenAgent",
    summary: "Remove an Agent Garden entry", tags: ["Agent Garden"],
    request: { params: gardenAgentParamsSchema },
    responses: { 202: response("Resource operation queued", resourceOperationAcceptedSchema) },
  }),
  projectRoute({
    method: "post", path: "/agent-garden/agents/{id}/discover", operationId: "discoverGardenAgent",
    summary: "Refresh an Agent Garden entry", tags: ["Agent Garden"],
    request: { params: gardenAgentParamsSchema },
    responses: { 202: response("Resource operation queued", resourceOperationAcceptedSchema) },
  }),
  projectRoute({
    method: "post", path: "/agent-garden/agents/{id}/instances", operationId: "instantiateGardenAgent",
    summary: "Create a callable A2A Instance from a validated Agent Card", tags: ["Agent Garden"],
    request: { params: gardenAgentParamsSchema },
    responses: { 202: response("Resource operation queued", resourceOperationAcceptedSchema) },
  }),
  projectRoute({
    method: "delete", path: "/agent-garden/instances/{id}", operationId: "removeGardenInstance",
    summary: "Remove an external A2A Instance from the Project registry", tags: ["Agent Garden"],
    request: { params: gardenAgentParamsSchema },
    responses: { 202: response("Resource operation queued", resourceOperationAcceptedSchema) },
  }),
  route({
    auth: "runtime-bridge", method: "get",
    path: "/runtime-bridge/coordinators/{coordinatorInstanceId}/agents",
    operationId: "listRuntimeBridgeAgents",
    summary: "List discoverable Project A2A Instances for a Coordinator",
    tags: ["Runtime Bridge"],
    request: { params: runtimeBridgeCoordinatorParamsSchema },
    responses: { 200: response("Project A2A peer directory", domainObjectSchema) },
  }),
  route({
    auth: "runtime-bridge", method: "get",
    path: "/runtime-bridge/coordinators/{coordinatorInstanceId}/agents/{agentId}/agent-card",
    operationId: "getRuntimeBridgeAgentCard",
    summary: "Read an Instance Agent Card through the Project Runtime Bridge",
    tags: ["Runtime Bridge"],
    request: { params: runtimeBridgeAgentParamsSchema },
    responses: { 200: response("Proxied A2A Agent Card", domainObjectSchema) },
  }),
  route({
    auth: "runtime-bridge", method: "post",
    path: "/runtime-bridge/coordinators/{coordinatorInstanceId}/agents/{agentId}",
    operationId: "sendRuntimeBridgeAgentMessage",
    summary: "Send an A2A message through the Project Runtime Bridge",
    tags: ["Runtime Bridge"],
    request: { params: runtimeBridgeAgentParamsSchema, body: domainObjectSchema },
    responses: { 200: response("Proxied A2A response", domainObjectSchema) },
  }),
  route({
    auth: "runtime-bridge", method: "get",
    path: "/runtime-bridge/coordinators/{coordinatorInstanceId}/skills/{...path}",
    operationId: "readRuntimeBridgeSkillDiscovery",
    summary: "Read bound Skill discovery index, SKILL.md, or archive through the Project Runtime Bridge",
    tags: ["Runtime Bridge"],
    request: {
      params: z.object({
        coordinatorInstanceId: z.string().min(1),
        "...path": z.string().min(1),
      }),
    },
    responses: { 200: response("Bound Skill discovery index, markdown, or archive", domainObjectSchema) },
  }),
  route({
    auth: "runtime-bridge", method: "get",
    path: "/runtime-bridge/coordinators/{coordinatorInstanceId}/mcp/servers",
    operationId: "listRuntimeBridgeMcpServers",
    summary: "List the bound MCP Servers for an Agent via Relay Runtime Bridge",
    tags: ["Runtime Bridge"],
    request: { params: runtimeBridgeCoordinatorParamsSchema },
    responses: { 200: response("Bound MCP Server directory", domainObjectSchema) },
  }),
  route({
    auth: "runtime-bridge", method: "get",
    path: "/runtime-bridge/coordinators/{coordinatorInstanceId}/vector-databases",
    operationId: "listRuntimeBridgeVectorDatabases",
    summary: "List the current Project Vector Databases for a Hermes Coordinator",
    tags: ["Runtime Bridge"],
    request: { params: runtimeBridgeCoordinatorParamsSchema },
    responses: { 200: response("Project Vector Database directory", domainObjectSchema) },
  }),
  route({
    auth: "runtime-bridge", method: "post",
    path: "/runtime-bridge/coordinators/{coordinatorInstanceId}/vector-databases/{databaseId}/search",
    operationId: "searchRuntimeBridgeVectorDatabase",
    summary: "Search a Project Vector Database for a Hermes Coordinator",
    tags: ["Runtime Bridge"],
    request: {
      params: runtimeBridgeVectorDatabaseParamsSchema,
      body: vectorDatabaseSearchInputSchema,
    },
    responses: { 200: response("Project Vector Database search results", domainObjectSchema) },
  }),
  route({
    auth: "runtime-bridge", method: "post",
    path: "/runtime-bridge/coordinators/{coordinatorInstanceId}/memory/recall",
    operationId: "recallRuntimeMemory",
    summary: "Recall the Coordinator's fixed Durable Memory",
    tags: ["Runtime Bridge"],
    request: {
      params: runtimeBridgeCoordinatorParamsSchema,
      body: runtimeMemoryRecallInputSchema,
    },
    responses: { 200: response("Fail-open Memory context", runtimeMemoryRecallResponseSchema) },
  }),
  route({
    auth: "runtime-bridge", method: "post",
    path: "/runtime-bridge/coordinators/{coordinatorInstanceId}/memory/retain",
    operationId: "retainRuntimeMemory",
    summary: "Queue a turn into the Coordinator's fixed Durable Memory",
    tags: ["Runtime Bridge"],
    request: {
      params: runtimeBridgeCoordinatorParamsSchema,
      body: runtimeMemoryRetainInputSchema,
    },
    responses: { 202: response("Memory retain accepted", runtimeMemoryRetainResponseSchema) },
  }),
]);
