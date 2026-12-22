import {
  memoryActivityPageSchema,
  memoryBindingCreateInputSchema,
  memoryBindingViewSchema,
  memoryBindingPageSchema,
  memoryConversationActionInputSchema,
  memoryConversationDeleteResultSchema,
  memoryConversationRedactInputSchema,
  memoryConversationRedactResultSchema,
  memoryConversationPageSchema,
  memoryConversationSchema,
  memoryCreateInputSchema,
  memoryDeleteInputSchema,
  memoryDeleteResultSchema,
  memoryExperiencePageSchema,
  memoryExperienceSchema,
  memoryExperienceUpdateInputSchema,
  memoryExportGrantSchema,
  memoryExportRequestInputSchema,
  memoryFactPageSchema,
  memoryFactSchema,
  memoryFactUpdateInputSchema,
  memoryInsightPageSchema,
  memoryItemSchema,
  memoryOutboxPageSchema,
  memoryOverviewSchema,
  memoryRenameInputSchema,
  memoryReextractResultSchema,
  memoryResourceDetailSchema,
  memoryResourcePageSchema,
  memorySettingsSchema,
  memorySummarySchema,
  memoryStatuses,
} from "@tali/contracts";
import { z } from "zod";
import {
  createDirectiveSchema,
  createMentalModelSchema,
  recallSchema,
  reflectSchema,
  retainSchema,
  updateProfileSchema,
} from "../../domains/memories/memory-interaction-schemas";
import { curateSchema, exportSchema } from "../../domains/trajectories/memory-trajectory-schemas";
import { defineContracts } from "./contract";
import { projectRoute, response } from "./helpers";
import {
  memoryConversationParamsSchema,
  memoryBindingParamsSchema,
  memoryExportParamsSchema,
  memoryItemParamsSchema,
  memoryOutboxParamsSchema,
  memoryParamsSchema,
  openObjectSchema,
} from "./schemas";

const resourceQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  query: z.string().optional(),
  status: z.union([z.enum(memoryStatuses), z.array(z.enum(memoryStatuses))]).optional(),
});

const itemQuery = z.object({
  cursor: z.string().optional(),
  from: z.iso.datetime().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  query: z.string().optional(),
  source_document_id: z.string().optional(),
  status: z.enum(["active", "invalidated"]).optional(),
  to: z.iso.datetime().optional(),
});

const outboxQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.union([
    z.enum(["pending", "processing", "retry", "delivered", "dead_letter"]),
    z.array(z.enum(["pending", "processing", "retry", "delivered", "dead_letter"])),
  ]).optional(),
});

const reextractParams = memoryConversationParamsSchema;
const noContent = response("Operation accepted");

const entityParams = memoryParamsSchema.extend({ entityId: z.string().min(1) });
const directiveParams = memoryParamsSchema.extend({ directiveId: z.string().min(1) });
const mentalModelParams = memoryParamsSchema.extend({ mentalModelId: z.string().min(1) });
const trajectoryParams = memoryParamsSchema.extend({ trajectoryId: z.string().min(1) });
const deleted = response("Deleted", z.object({ deleted: z.literal(true) }));
const directive = z.object({
  id: z.string(), name: z.string(), content: z.string(), priority: z.number(),
  isActive: z.boolean(), tags: z.array(z.string()), createdAt: z.string().nullable(),
});
const profile = z.object({
  mission: z.string(),
  background: z.string(),
  disposition: z.object({ skepticism: z.number(), literalism: z.number(), empathy: z.number() }),
  directives: z.array(directive),
  stats: z.object({
    totalNodes: z.number(), totalLinks: z.number(), totalDocuments: z.number(), totalObservations: z.number(),
    pendingOperations: z.number(), pendingConsolidation: z.number(),
    lastConsolidatedAt: z.string().nullable(), lastMemoryWriteAt: z.string().nullable(),
  }),
});
const mentalModel = z.object({
  id: z.string(), name: z.string(), sourceQuery: z.string(), content: z.string(),
  tags: z.array(z.string()), isStale: z.boolean(), lastRefreshedAt: z.string().nullable(),
  createdAt: z.string().nullable(),
});
const entity = z.object({
  id: z.string(), canonicalName: z.string(), mentionCount: z.number(),
  firstSeen: z.string().nullable(), lastSeen: z.string().nullable(),
});
const entityDetail = entity.extend({
  observations: z.array(z.object({ text: z.string(), mentionedAt: z.string().nullish() })),
});

export const memoryContracts = defineContracts([
  projectRoute({
    method: "get", path: "/memories", operationId: "listMemories",
    summary: "List Durable Memory resources", tags: ["Memory"],
    request: { query: resourceQuery },
    responses: { 200: response("Durable Memory page", memoryResourcePageSchema) },
  }),
  projectRoute({
    method: "post", path: "/memories", operationId: "createMemory",
    summary: "Create a Durable Memory", tags: ["Memory"],
    request: { body: memoryCreateInputSchema },
    responses: { 201: response("Created Durable Memory", memoryResourceDetailSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}", operationId: "getMemory",
    summary: "Read a Durable Memory", tags: ["Memory"],
    request: { params: memoryParamsSchema },
    responses: { 200: response("Durable Memory", memoryResourceDetailSchema) },
  }),
  projectRoute({
    method: "patch", path: "/memories/{memoryId}", operationId: "renameMemory",
    summary: "Rename a Durable Memory", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: memoryRenameInputSchema },
    responses: { 200: response("Renamed Durable Memory", memoryResourceDetailSchema) },
  }),
  projectRoute({
    method: "delete", path: "/memories/{memoryId}", operationId: "deleteMemory",
    summary: "Delete a detached Durable Memory after confirmation", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: memoryDeleteInputSchema },
    responses: { 200: response("Verified Memory deletion", memoryDeleteResultSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/overview", operationId: "getMemoryOverview",
    summary: "Read Memory counts and recent activity", tags: ["Memory"],
    request: { params: memoryParamsSchema },
    responses: { 200: response("Memory overview", memoryOverviewSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/activity", operationId: "listMemoryActivity",
    summary: "List Memory governance activity", tags: ["Memory"],
    request: { params: memoryParamsSchema },
    responses: { 200: response("Memory activity", memoryActivityPageSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/settings", operationId: "getMemorySettings",
    summary: "Read Memory retention and Provider health settings", tags: ["Memory"],
    request: { params: memoryParamsSchema },
    responses: { 200: response("Memory settings", memorySettingsSchema) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/retry", operationId: "retryMemoryProvisioning",
    summary: "Retry a provisioning or degraded Memory", tags: ["Memory"],
    request: { params: memoryParamsSchema },
    responses: { 200: response("Recovered Durable Memory", memoryResourceDetailSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/bindings", operationId: "listMemoryBindings",
    summary: "List Memory runtime binding history", tags: ["Memory"],
    request: { params: memoryParamsSchema },
    responses: { 200: response("Memory binding history", memoryBindingPageSchema) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/bindings", operationId: "bindMemory",
    summary: "Bind a detached Memory to an Agent Instance", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: memoryBindingCreateInputSchema },
    responses: { 201: response("Active Memory binding", memoryBindingViewSchema) },
  }),
  projectRoute({
    method: "delete", path: "/memories/{memoryId}/bindings/{bindingId}", operationId: "unbindMemory",
    summary: "Detach a Memory while preserving its content", tags: ["Memory"],
    request: { params: memoryBindingParamsSchema },
    responses: { 200: response("Detached Durable Memory", memoryResourceDetailSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/conversations", operationId: "listMemoryConversations",
    summary: "List retained Conversations", tags: ["Memory"],
    request: { params: memoryParamsSchema, query: itemQuery },
    responses: { 200: response("Conversation page", memoryConversationPageSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/conversations/{conversationId}", operationId: "getMemoryConversation",
    summary: "Read a retained Conversation and evidence", tags: ["Memory"],
    request: { params: memoryConversationParamsSchema },
    responses: { 200: response("Retained Conversation", memoryConversationSchema) },
  }),
  projectRoute({
    method: "delete", path: "/memories/{memoryId}/conversations/{conversationId}", operationId: "deleteMemoryConversation",
    summary: "Delete a Conversation and invalidate orphaned derivations", tags: ["Memory"],
    request: { params: memoryConversationParamsSchema, body: memoryConversationActionInputSchema },
    responses: { 200: response("Conversation deletion impact", memoryConversationDeleteResultSchema) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/conversations/{conversationId}/reextract", operationId: "reextractMemoryConversation",
    summary: "Re-extract a retained Conversation", tags: ["Memory"],
    request: { params: reextractParams, body: memoryConversationActionInputSchema },
    responses: { 202: response("Re-extraction accepted", memoryReextractResultSchema) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/conversations/{conversationId}/redact", operationId: "redactMemoryConversation",
    summary: "Redact selected Conversation messages and rebuild derived content", tags: ["Memory"],
    request: { params: memoryConversationParamsSchema, body: memoryConversationRedactInputSchema },
    responses: { 202: response("Conversation redaction accepted", memoryConversationRedactResultSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/facts", operationId: "listMemoryFacts",
    summary: "List Memory Facts", tags: ["Memory"],
    request: { params: memoryParamsSchema, query: itemQuery },
    responses: { 200: response("Fact page", memoryFactPageSchema) },
  }),
  projectRoute({
    method: "patch", path: "/memories/{memoryId}/facts/{itemId}", operationId: "updateMemoryFact",
    summary: "Revise a Memory Fact with optimistic concurrency", tags: ["Memory"],
    request: { params: memoryItemParamsSchema, body: memoryFactUpdateInputSchema },
    responses: { 200: response("Revised Fact", memoryFactSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/experiences", operationId: "listMemoryExperiences",
    summary: "List structured Memory Experiences", tags: ["Memory"],
    request: { params: memoryParamsSchema, query: itemQuery },
    responses: { 200: response("Experience page", memoryExperiencePageSchema) },
  }),
  projectRoute({
    method: "patch", path: "/memories/{memoryId}/experiences/{itemId}", operationId: "updateMemoryExperience",
    summary: "Revise a structured Experience with optimistic concurrency", tags: ["Memory"],
    request: { params: memoryItemParamsSchema, body: memoryExperienceUpdateInputSchema },
    responses: { 200: response("Revised Experience", memoryExperienceSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/insights", operationId: "listMemoryInsights",
    summary: "List learned Memory Insights", tags: ["Memory"],
    request: { params: memoryParamsSchema, query: itemQuery },
    responses: { 200: response("Insight page", memoryInsightPageSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/items/{itemId}", operationId: "getMemoryItem",
    summary: "Read a Memory item and its evidence", tags: ["Memory"],
    request: { params: memoryItemParamsSchema },
    responses: { 200: response("Memory item", memoryItemSchema) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/items/{itemId}/invalidate", operationId: "invalidateMemoryItem",
    summary: "Invalidate a Fact, Experience, or learned Insight", tags: ["Memory"],
    request: { params: memoryItemParamsSchema },
    responses: { 200: response("Invalidated Memory item", memoryItemSchema) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/items/{itemId}/restore", operationId: "restoreMemoryItem",
    summary: "Restore an invalidated Memory item", tags: ["Memory"],
    request: { params: memoryItemParamsSchema },
    responses: { 200: response("Restored Memory item", memoryItemSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/outbox", operationId: "listMemoryOutbox",
    summary: "List Memory retain delivery state", tags: ["Memory"],
    request: { params: memoryParamsSchema, query: outboxQuery },
    responses: { 200: response("Memory outbox page", memoryOutboxPageSchema) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/outbox/{outboxId}/replay", operationId: "replayMemoryOutbox",
    summary: "Replay a failed Memory retain event", tags: ["Memory"],
    request: { params: memoryOutboxParamsSchema },
    responses: { 204: noContent },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/exports", operationId: "authorizeMemoryExport",
    summary: "Authorize a short-lived Memory export download", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: memoryExportRequestInputSchema },
    responses: { 201: response("Memory export authorization", memoryExportGrantSchema) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/exports/{token}", operationId: "downloadMemoryExport",
    summary: "Download an authorized Memory export", tags: ["Memory"],
    request: { params: memoryExportParamsSchema },
    responses: {
      200: response(
        "Sanitized Memory export",
        z.string().meta({ contentEncoding: "binary" }),
        "application/json",
      ),
    },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/profile", operationId: "getMemoryCognitiveProfile",
    summary: "Read a Memory bank's cognitive profile", tags: ["Memory"],
    request: { params: memoryParamsSchema },
    responses: { 200: response("Cognitive profile", profile) },
  }),
  projectRoute({
    method: "put", path: "/memories/{memoryId}/profile", operationId: "updateMemoryCognitiveProfile",
    summary: "Update a Memory bank's mission or disposition", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: updateProfileSchema },
    responses: { 200: response("Updated cognitive profile", profile) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/consolidate", operationId: "consolidateMemory",
    summary: "Trigger Memory consolidation", tags: ["Memory"],
    request: { params: memoryParamsSchema },
    responses: { 200: response("Consolidation operation", z.object({
      operationId: z.string().nullish(), deduplicated: z.boolean().optional(),
    })) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/directives", operationId: "createMemoryDirective",
    summary: "Create a Memory directive", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: createDirectiveSchema },
    responses: { 201: response("Created directive", directive) },
  }),
  projectRoute({
    method: "delete", path: "/memories/{memoryId}/directives/{directiveId}", operationId: "deleteMemoryDirective",
    summary: "Delete a Memory directive", tags: ["Memory"],
    request: { params: directiveParams },
    responses: { 200: deleted },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/entities", operationId: "listMemoryEntities",
    summary: "List entities recognized in a Memory bank", tags: ["Memory"],
    request: { params: memoryParamsSchema, query: z.object({
      limit: z.coerce.number().default(50), offset: z.coerce.number().default(0),
    }) },
    responses: { 200: response("Memory entity page", z.object({ items: z.array(entity), total: z.number() })) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/entities/{entityId}", operationId: "getMemoryEntity",
    summary: "Read a Memory entity and its observations", tags: ["Memory"],
    request: { params: entityParams },
    responses: { 200: response("Memory entity details", entityDetail) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/entities/{entityId}/regenerate", operationId: "regenerateMemoryEntity",
    summary: "Regenerate observations for a Memory entity", tags: ["Memory"],
    request: { params: entityParams },
    responses: { 200: response("Regenerated Memory entity", entityDetail) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/mental-models", operationId: "listMemoryMentalModels",
    summary: "List mental models in a Memory bank", tags: ["Memory"],
    request: { params: memoryParamsSchema },
    responses: { 200: response("Mental models", z.object({ items: z.array(mentalModel) })) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/mental-models", operationId: "createMemoryMentalModel",
    summary: "Create a Memory mental model from a source query", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: createMentalModelSchema },
    responses: { 201: response("Created mental model", mentalModel) },
  }),
  projectRoute({
    method: "delete", path: "/memories/{memoryId}/mental-models/{mentalModelId}", operationId: "deleteMemoryMentalModel",
    summary: "Delete a Memory mental model", tags: ["Memory"],
    request: { params: mentalModelParams },
    responses: { 200: deleted },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/mental-models/{mentalModelId}/refresh", operationId: "refreshMemoryMentalModel",
    summary: "Refresh a Memory mental model from current evidence", tags: ["Memory"],
    request: { params: mentalModelParams },
    responses: { 200: response("Refreshed mental model", mentalModel) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/recall", operationId: "recallMemory",
    summary: "Recall scored Memory items matching a query", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: recallSchema },
    responses: { 200: response("Recall results", z.object({
      items: z.array(z.object({ item: memoryItemSchema, score: z.number() })),
      summary: memorySummarySchema.nullable(),
    })) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/reflect", operationId: "reflectOnMemory",
    summary: "Generate a reflection grounded in Memory evidence", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: reflectSchema },
    responses: { 200: response("Reflection and cited evidence", z.object({
      text: z.string(),
      basedOn: z.array(z.object({
        id: z.string(), kind: z.enum(["fact", "experience", "insight", "mental_model", "directive"]),
        text: z.string(), context: z.string().nullish(), occurredAt: z.string().nullish(),
      })),
      usage: z.object({
        inputTokens: z.number().optional(), outputTokens: z.number().optional(), totalTokens: z.number().optional(),
      }).optional(),
    })) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/retain", operationId: "retainMemoryContent",
    summary: "Retain content in a Memory bank", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: retainSchema },
    responses: { 201: response("Retention result", z.object({
      success: z.boolean(), itemsCount: z.number(), async: z.boolean(), operationId: z.string().nullish(),
    })) },
  }),
  projectRoute({
    method: "get", path: "/memories/{memoryId}/trajectories", operationId: "listMemoryTrajectories",
    summary: "List Memory-associated Agent trajectories and curation counts", tags: ["Memory"],
    request: { params: memoryParamsSchema, query: z.object({
      status: z.enum(["pending", "approved", "excluded"]).optional(),
      rating: z.enum(["up", "down"]).optional(),
    }) },
    responses: { 200: response("Trajectory curation summary and items", z.object({
      summary: z.record(z.string(), z.number()), items: z.array(openObjectSchema),
    })) },
  }),
  projectRoute({
    method: "patch", path: "/memories/{memoryId}/trajectories/{trajectoryId}", operationId: "curateMemoryTrajectory",
    summary: "Curate or redact a Memory-associated Agent trajectory", tags: ["Memory"],
    request: { params: trajectoryParams, body: curateSchema },
    responses: { 200: response("Curated trajectory", openObjectSchema) },
  }),
  projectRoute({
    method: "delete", path: "/memories/{memoryId}/trajectories/{trajectoryId}", operationId: "deleteMemoryTrajectory",
    summary: "Delete a Memory-associated Agent trajectory", tags: ["Memory"],
    request: { params: trajectoryParams },
    responses: { 200: response("Trajectory deleted", z.object({ id: z.string(), deleted: z.literal(true) })) },
  }),
  projectRoute({
    method: "post", path: "/memories/{memoryId}/trajectories/export", operationId: "exportMemoryTrajectories",
    summary: "Export Memory trajectories as ATIF or DPO JSON Lines", tags: ["Memory"],
    request: { params: memoryParamsSchema, body: exportSchema },
    responses: { 200: response("Trajectory export", z.string(), "application/x-ndjson") },
  }),
]);
