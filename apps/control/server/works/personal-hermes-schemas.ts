import { z } from "zod";

export const settingsSchema = z.object({
  personaId: z.string().trim().min(1).max(64).nullable(),
  modelRoutingId: z.string().trim().min(1).max(160).nullable().optional(),
  memory: z.enum(["durable", "native"]).optional(),
}).strict();

export const conversationIdSchema = z.string().regex(/^relay-works-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);

const turnAttachmentSchema = z.object({
  kind: z.enum(["skill", "tool"]),
  id: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(120),
}).strict();

const fileAttachmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  path: z.string().trim().min(1).max(500),
  mimeType: z.string().trim().max(120).optional(),
}).strict();

export const turnSchema = z.object({
  message: z.string().trim().min(1).max(16_000),
  mentions: z.array(turnAttachmentSchema).max(8).optional(),
  attachments: z.array(fileAttachmentSchema).max(8).optional(),
  modelRoutingId: z.string().trim().min(1).max(120).optional(),
}).strict();

export const safeIdSchema = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._:-]+$/);

export const safeBoardSlugSchema = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._-]+$/);

export const renameSchema = z.object({
  title: z.string().trim().min(1).max(160),
}).strict();

export const createScheduleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  schedule: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(4000),
  timezone: z.string().trim().min(1).max(64).optional(),
  paused: z.boolean().optional(),
}).strict();

export const scheduleActionSchema = z.object({
  action: z.enum(["pause", "resume", "trigger"]),
}).strict();

export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().max(4000).optional(),
  priority: z.number().int().min(0).max(10).optional(),
}).strict();

export const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  body: z.string().trim().max(4000).optional(),
  status: z.enum(["triage", "todo", "scheduled", "ready", "running", "blocked", "review", "done"]).optional(),
  priority: z.number().int().min(0).max(10).optional(),
}).strict();

export const conversationFeedbackSchema = z.object({
  messageKey: z.string().trim().min(1).max(160),
  userPrompt: z.string().trim().min(1).max(16_000),
  assistantReply: z.string().trim().min(1).max(32_000),
  thinking: z.string().max(16_000).optional(),
  toolCalls: z.array(z.object({
    tool: z.string().trim().min(1).max(120),
    status: z.string().trim().min(1).max(40),
    preview: z.string().max(400).optional(),
  })).max(32).optional(),
  recalledMemories: z.array(z.object({
    id: z.string().max(160).optional(),
    type: z.string().max(60).optional(),
    text: z.string().trim().min(1).max(2000),
  })).max(20).optional(),
  modelRoutingId: z.string().trim().max(120).nullable().optional(),
  rating: z.enum(["up", "down"]),
  tags: z.array(z.string().trim().min(1).max(48)).max(8).optional(),
  note: z.string().trim().max(2000).optional(),
  syncToMemory: z.boolean().optional(),
}).strict();
