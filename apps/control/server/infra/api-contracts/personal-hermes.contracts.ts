import { z } from "zod";
import {
  conversationFeedbackSchema,
  conversationIdSchema,
  createScheduleSchema,
  createTaskSchema,
  renameSchema,
  safeBoardSlugSchema,
  safeIdSchema,
  scheduleActionSchema,
  settingsSchema,
  turnSchema,
  updateTaskSchema,
} from "../../domains/works/personal-hermes-schemas";
import { defineContracts, type RouteContract } from "./contract";
import { projectRoute, response } from "./helpers";
import { openObjectSchema, projectParamsSchema } from "./schemas";

function hermesRoute(input: Omit<Parameters<typeof projectRoute>[0], "tags">): RouteContract {
  return projectRoute({ ...input, path: `/personal-hermes${input.path}`, tags: ["Personal Hermes"] });
}

const conversationParams = projectParamsSchema.extend({ conversationId: conversationIdSchema });
const jobParams = projectParamsSchema.extend({ jobId: safeIdSchema });
const taskParams = projectParamsSchema.extend({ taskId: safeIdSchema });
const boardQuery = z.object({ board: safeBoardSlugSchema.optional() });
const fileQuery = z.object({ path: z.string().optional() });
const deleted = z.object({ id: z.string(), deleted: z.literal(true) });

export const personalHermesContracts = defineContracts([
  hermesRoute({
    method: "get", path: "", operationId: "getPersonalHermes",
    summary: "Read the caller's Personal Hermes status",
    responses: { 200: response("Personal Hermes status", openObjectSchema) },
  }),
  hermesRoute({
    method: "post", path: "", operationId: "startPersonalHermes",
    summary: "Start the caller's Personal Hermes",
    responses: { 200: response("Personal Hermes status", openObjectSchema) },
  }),
  hermesRoute({
    method: "get", path: "/directory", operationId: "getPersonalHermesDirectory",
    summary: "Read the Personal Hermes directory",
    responses: { 200: response("Directory of Personal Hermes Instances", openObjectSchema) },
  }),
  hermesRoute({
    method: "get", path: "/memory", operationId: "getPersonalHermesMemory",
    summary: "Read or search the caller's Personal Hermes Memory",
    request: { query: z.object({ q: z.string().optional() }) },
    responses: { 200: response("Personal Hermes Memory summary and matching items", openObjectSchema) },
  }),
  hermesRoute({
    method: "get", path: "/overview", operationId: "getPersonalHermesOverview",
    summary: "Read the caller's Personal Hermes overview",
    responses: { 200: response("Personal Hermes runtime activity and resources", openObjectSchema) },
  }),
  hermesRoute({
    method: "get", path: "/tools", operationId: "getPersonalHermesTools",
    summary: "List tools and skills available to the caller's Personal Hermes",
    responses: { 200: response("Personal Hermes tools and skills", z.object({
      instanceId: z.string(),
      instanceName: z.string(),
      skills: z.array(openObjectSchema),
      tools: z.array(z.object({
        id: z.string(), name: z.string(), category: z.string(), description: z.string(),
      })),
    })) },
  }),
  hermesRoute({
    method: "get", path: "/settings", operationId: "getPersonalHermesSettings",
    summary: "Read the Project's Personal Hermes template",
    responses: { 200: response("Personal Hermes template and available options", openObjectSchema) },
  }),
  hermesRoute({
    method: "put", path: "/settings", operationId: "updatePersonalHermesSettings",
    summary: "Update the Project's Personal Hermes template",
    request: { body: settingsSchema },
    responses: { 200: response("Updated Personal Hermes template", openObjectSchema) },
  }),
  hermesRoute({
    method: "get", path: "/conversations", operationId: "listPersonalHermesConversations",
    summary: "List the caller's Personal Hermes conversations",
    request: { query: z.object({ offset: z.coerce.number().int().min(0).max(1_000_000).optional() }) },
    responses: { 200: response("Conversation page", z.object({
      conversations: z.array(z.object({
        id: conversationIdSchema, title: z.string(), updatedAt: z.iso.datetime().nullable(),
      })),
      nextOffset: z.number().int().nullable(),
    })) },
  }),
  hermesRoute({
    method: "post", path: "/conversations", operationId: "createPersonalHermesConversation",
    summary: "Create a Personal Hermes conversation",
    responses: { 201: response("Created conversation ID", z.object({ id: conversationIdSchema })) },
  }),
  hermesRoute({
    method: "patch", path: "/conversations/{conversationId}", operationId: "renamePersonalHermesConversation",
    summary: "Rename a Personal Hermes conversation",
    request: { params: conversationParams, body: renameSchema },
    responses: { 200: response("Renamed conversation", z.object({
      id: conversationIdSchema, title: z.string(), updated: z.unknown(),
    })) },
  }),
  hermesRoute({
    method: "delete", path: "/conversations/{conversationId}", operationId: "deletePersonalHermesConversation",
    summary: "Delete a Personal Hermes conversation",
    request: { params: conversationParams },
    responses: { 200: response("Conversation deleted", deleted) },
  }),
  hermesRoute({
    method: "get", path: "/conversations/{conversationId}/messages", operationId: "listPersonalHermesMessages",
    summary: "List user and assistant messages in a Personal Hermes conversation",
    request: { params: conversationParams },
    responses: { 200: response("Conversation messages", z.object({
      messages: z.array(z.object({
        id: z.string(), role: z.enum(["user", "assistant"]), content: z.string(),
      })),
    })) },
  }),
  hermesRoute({
    method: "get", path: "/conversations/{conversationId}/timeline", operationId: "getPersonalHermesTimeline",
    summary: "Read the Personal Hermes conversation timeline",
    request: { params: conversationParams },
    responses: { 200: response("Conversation timeline from the runtime", z.unknown()) },
  }),
  hermesRoute({
    method: "get", path: "/conversations/{conversationId}/feedback", operationId: "listPersonalHermesFeedback",
    summary: "List feedback for a Personal Hermes conversation",
    request: { params: conversationParams },
    responses: { 200: response("Conversation feedback", z.object({ feedback: z.array(openObjectSchema) })) },
  }),
  hermesRoute({
    method: "post", path: "/conversations/{conversationId}/feedback", operationId: "savePersonalHermesFeedback",
    summary: "Save feedback for a Personal Hermes reply",
    request: { params: conversationParams, body: conversationFeedbackSchema },
    responses: { 201: response("Saved conversation feedback", openObjectSchema) },
  }),
  hermesRoute({
    method: "post", path: "/conversations/{conversationId}/turn", operationId: "sendPersonalHermesTurn",
    summary: "Send a message and stream the Personal Hermes turn",
    request: { params: conversationParams, body: turnSchema },
    responses: { 200: response("Personal Hermes turn events", z.string(), "text/event-stream") },
  }),
  hermesRoute({
    method: "get", path: "/files", operationId: "listPersonalHermesFiles",
    summary: "List files in the caller's Personal Hermes workspace or artifacts directory",
    request: { query: fileQuery },
    responses: { 200: response("Directory entries", z.object({ path: z.string(), entries: z.array(z.unknown()) })) },
  }),
  hermesRoute({
    method: "get", path: "/files/read", operationId: "readPersonalHermesFile",
    summary: "Read a text file from the caller's Personal Hermes workspace or artifacts directory",
    request: { query: fileQuery },
    responses: { 200: response("Text file and metadata", z.looseObject({ path: z.string() })) },
  }),
  hermesRoute({
    method: "get", path: "/files/download", operationId: "downloadPersonalHermesFile",
    summary: "Download a file from the caller's Personal Hermes workspace or artifacts directory",
    request: { query: fileQuery.extend({ inline: z.literal("1").optional() }) },
    responses: { 200: response("File bytes with the runtime's media type", z.string().meta({ format: "binary" }), "application/octet-stream") },
  }),
  hermesRoute({
    method: "post", path: "/files/upload", operationId: "uploadPersonalHermesFile",
    summary: "Upload a file up to 10 MB to the caller's Personal Hermes workspace",
    request: {
      query: z.object({ dir: z.string().optional() }),
      body: z.object({ file: z.string().meta({ format: "binary" }) }),
      contentType: "multipart/form-data",
    },
    responses: { 201: response("Uploaded file", z.object({
      name: z.string(), size: z.number(), mimeType: z.string(), path: z.string(), raw: openObjectSchema,
    })) },
  }),
  hermesRoute({
    method: "get", path: "/schedules", operationId: "listPersonalHermesSchedules",
    summary: "List the caller's Personal Hermes schedules",
    responses: { 200: response("Scheduled jobs", z.object({ jobs: z.array(z.unknown()) })) },
  }),
  hermesRoute({
    method: "post", path: "/schedules", operationId: "createPersonalHermesSchedule",
    summary: "Create a Personal Hermes schedule",
    request: { body: createScheduleSchema },
    responses: { 201: response("Created scheduled job", z.unknown()) },
  }),
  hermesRoute({
    method: "delete", path: "/schedules/{jobId}", operationId: "deletePersonalHermesSchedule",
    summary: "Delete a Personal Hermes schedule",
    request: { params: jobParams },
    responses: { 200: response("Schedule deleted", deleted) },
  }),
  hermesRoute({
    method: "get", path: "/schedules/{jobId}/runs", operationId: "listPersonalHermesScheduleRuns",
    summary: "List execution history for a Personal Hermes schedule",
    request: { params: jobParams },
    responses: { 200: response("Scheduled job runs", z.object({ runs: z.array(z.unknown()) })) },
  }),
  hermesRoute({
    method: "post", path: "/schedules/{jobId}/action", operationId: "actOnPersonalHermesSchedule",
    summary: "Pause, resume, or trigger a Personal Hermes schedule",
    request: { params: jobParams, body: scheduleActionSchema },
    responses: { 200: response("Schedule action result", z.unknown()) },
  }),
  hermesRoute({
    method: "get", path: "/tasks", operationId: "listPersonalHermesTasks",
    summary: "List tasks on a Personal Hermes task board",
    request: { query: boardQuery },
    responses: { 200: response("Tasks, available boards, and board statistics", openObjectSchema) },
  }),
  hermesRoute({
    method: "post", path: "/tasks", operationId: "createPersonalHermesTask",
    summary: "Create a task on a Personal Hermes task board",
    request: { query: boardQuery, body: createTaskSchema },
    responses: { 201: response("Created task", z.unknown()) },
  }),
  hermesRoute({
    method: "get", path: "/tasks/{taskId}", operationId: "getPersonalHermesTask",
    summary: "Read a Personal Hermes task",
    request: { params: taskParams, query: boardQuery },
    responses: { 200: response("Task details", z.unknown()) },
  }),
  hermesRoute({
    method: "patch", path: "/tasks/{taskId}", operationId: "updatePersonalHermesTask",
    summary: "Update a Personal Hermes task",
    request: { params: taskParams, query: boardQuery, body: updateTaskSchema },
    responses: { 200: response("Updated task", z.unknown()) },
  }),
  hermesRoute({
    method: "delete", path: "/tasks/{taskId}", operationId: "deletePersonalHermesTask",
    summary: "Delete a Personal Hermes task",
    request: { params: taskParams, query: boardQuery },
    responses: { 200: response("Task deleted", deleted) },
  }),
]);
