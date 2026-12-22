import { randomUUID } from "node:crypto";
import type { Prisma } from "../../infra/generated/prisma/client";
import { prisma } from "../../infra/db/prisma";
import { ProblemError } from "../../infra/http/problem-error";
import type { MemoryService } from "../memories/memory-service";

export type TrajectoryFeedbackRating = "up" | "down";
export type TrajectoryCurationStatus = "pending" | "approved" | "excluded";
export type TrajectoryExportFormat = "atif-jsonl" | "dpo-pairs";

export interface TrajectoryToolCallStep {
  tool: string;
  status: string;
  preview?: string | undefined;
}

export interface TrajectoryRecalledMemory {
  id?: string | undefined;
  type?: string | undefined;
  text: string;
}

export interface TrajectoryRecordView {
  id: string;
  projectId: string;
  memoryId: string | null;
  instanceId: string;
  userId: string;
  sessionId: string;
  messageKey: string;
  modelRoutingId: string | null;
  modelAlias: string | null;
  userPrompt: string;
  assistantReply: string;
  recalledMemories: TrajectoryRecalledMemory[];
  steps: Record<string, unknown>[];
  feedbackRating: TrajectoryFeedbackRating | null;
  feedbackTags: string[];
  feedbackNote: string | null;
  feedbackByUserId: string | null;
  feedbackAt: string | null;
  syncedToMemory: boolean;
  memoryDocumentId: string | null;
  curationStatus: TrajectoryCurationStatus;
  curatedBy: string | null;
  curatedAt: string | null;
  curatedNote: string | null;
  redacted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RecordConversationFeedbackInput {
  projectId: string;
  memoryId: string | null;
  instanceId: string;
  userId: string;
  sessionId: string;
  messageKey: string;
  modelRoutingId?: string | null | undefined;
  modelAlias?: string | null | undefined;
  userPrompt: string;
  assistantReply: string;
  thinking?: string | undefined;
  toolCalls?: TrajectoryToolCallStep[] | undefined;
  recalledMemories?: TrajectoryRecalledMemory[] | undefined;
  rating: TrajectoryFeedbackRating;
  tags?: string[] | undefined;
  note?: string | undefined;
  syncToMemory?: boolean | undefined;
  memoryService?: Pick<MemoryService, "retainContent"> | undefined;
}

const SECRET_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/-----BEGIN [A-Z0-9 ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+ PRIVATE KEY-----/g, "[REDACTED_PRIVATE_KEY]"],
  [/\bBearer\s+[A-Za-z0-9._\-+/=]{16,}\b/gi, "Bearer [REDACTED_TOKEN]"],
  [/\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b/g, "[REDACTED_KEY]"],
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]"],
];

export function redactTrajectoryText(text: string): string {
  let out = text;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function buildAtifSteps(input: {
  userPrompt: string;
  assistantReply: string;
  thinking?: string | undefined;
  toolCalls?: TrajectoryToolCallStep[] | undefined;
}): Record<string, unknown>[] {
  const steps: Record<string, unknown>[] = [
    {
      step_id: 1,
      source: "user",
      message: input.userPrompt,
    },
  ];
  const toolCalls = (input.toolCalls ?? []).map((call, idx) => ({
    tool_call_id: `tc_${idx + 1}`,
    function_name: call.tool,
    status: call.status,
    ...(call.preview ? { observation_preview: call.preview } : {}),
  }));
  steps.push({
    step_id: 2,
    source: "agent",
    ...(input.thinking?.trim() ? { reasoning_content: input.thinking.trim() } : {}),
    ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
    message: input.assistantReply,
  });
  return steps;
}

function toView(row: {
  id: string;
  projectId: string;
  memoryId: string | null;
  instanceId: string;
  userId: string;
  sessionId: string;
  messageKey: string;
  modelRoutingId: string | null;
  modelAlias: string | null;
  userPrompt: string;
  assistantReply: string;
  recalledMemories: unknown;
  steps: unknown;
  feedbackRating: string | null;
  feedbackTags: unknown;
  feedbackNote: string | null;
  feedbackByUserId: string | null;
  feedbackAt: Date | null;
  syncedToMemory: boolean;
  memoryDocumentId: string | null;
  curationStatus: string;
  curatedBy: string | null;
  curatedAt: Date | null;
  curatedNote: string | null;
  redacted: boolean;
  createdAt: Date;
  updatedAt: Date;
}): TrajectoryRecordView {
  return {
    id: row.id,
    projectId: row.projectId,
    memoryId: row.memoryId,
    instanceId: row.instanceId,
    userId: row.userId,
    sessionId: row.sessionId,
    messageKey: row.messageKey,
    modelRoutingId: row.modelRoutingId,
    modelAlias: row.modelAlias,
    userPrompt: row.userPrompt,
    assistantReply: row.assistantReply,
    recalledMemories: Array.isArray(row.recalledMemories)
      ? (row.recalledMemories as TrajectoryRecalledMemory[])
      : [],
    steps: Array.isArray(row.steps)
      ? (row.steps as Record<string, unknown>[])
      : [],
    feedbackRating: row.feedbackRating === "up" || row.feedbackRating === "down" ? row.feedbackRating : null,
    feedbackTags: Array.isArray(row.feedbackTags)
      ? row.feedbackTags.filter((item): item is string => typeof item === "string")
      : [],
    feedbackNote: row.feedbackNote,
    feedbackByUserId: row.feedbackByUserId,
    feedbackAt: row.feedbackAt ? row.feedbackAt.toISOString() : null,
    syncedToMemory: row.syncedToMemory,
    memoryDocumentId: row.memoryDocumentId,
    curationStatus:
      row.curationStatus === "approved" || row.curationStatus === "excluded"
        ? row.curationStatus
        : "pending",
    curatedBy: row.curatedBy,
    curatedAt: row.curatedAt ? row.curatedAt.toISOString() : null,
    curatedNote: row.curatedNote,
    redacted: row.redacted,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeAtifRecord(view: TrajectoryRecordView): Record<string, unknown> {
  const safePrompt = redactTrajectoryText(view.userPrompt);
  const safeReply = redactTrajectoryText(view.assistantReply);
  const safeNote = view.feedbackNote ? redactTrajectoryText(view.feedbackNote) : null;
  const safeSteps = view.steps.length > 0
    ? view.steps.map((step) => {
        const copy: Record<string, unknown> = { ...step };
        if (typeof copy.message === "string") copy.message = redactTrajectoryText(copy.message);
        if (typeof copy.reasoning_content === "string") {
          copy.reasoning_content = redactTrajectoryText(copy.reasoning_content);
        }
        return copy;
      })
    : [
        { step_id: 1, source: "user", message: safePrompt },
        { step_id: 2, source: "agent", message: safeReply },
      ];

  const safeMemories = view.recalledMemories.map((m) => ({
    ...(m.id ? { id: m.id } : {}),
    ...(m.type ? { type: m.type } : {}),
    text: redactTrajectoryText(m.text),
  }));

  const reward = view.feedbackRating === "up" ? 1.0 : view.feedbackRating === "down" ? 0.0 : null;

  return {
    schema_version: "ATIF-v1.2",
    trajectory_id: view.id,
    session_id: view.sessionId,
    project_id: view.projectId,
    agent: {
      platform: "hermes",
      instance_id: view.instanceId,
      model_routing_id: view.modelRoutingId,
      model_alias: view.modelAlias,
    },
    context: {
      memory_id: view.memoryId,
      recalled_memories: safeMemories,
    },
    steps: safeSteps,
    feedback: {
      rating: view.feedbackRating,
      tags: view.feedbackTags,
      correction: safeNote,
      synced_to_memory: view.syncedToMemory,
      feedback_at: view.feedbackAt,
    },
    reward,
    compliance: {
      curation_status: view.curationStatus,
      redacted: true,
      curated_by: view.curatedBy,
      curated_at: view.curatedAt,
    },
    created_at: view.createdAt,
  };
}

export function serializeDpoPair(view: TrajectoryRecordView): Record<string, unknown> | null {
  if (view.feedbackRating !== "down" || !view.feedbackNote?.trim()) {
    return null;
  }
  return {
    prompt: redactTrajectoryText(view.userPrompt),
    chosen: redactTrajectoryText(view.feedbackNote.trim()),
    rejected: redactTrajectoryText(view.assistantReply),
    metadata: {
      schema_version: "ATIF-v1.2-DPO",
      trajectory_id: view.id,
      session_id: view.sessionId,
      project_id: view.projectId,
      memory_id: view.memoryId,
      model_routing_id: view.modelRoutingId,
      tags: view.feedbackTags,
      recalled_memories_count: view.recalledMemories.length,
    },
  };
}

function buildMemoryLessonContent(input: {
  rating: TrajectoryFeedbackRating;
  userPrompt: string;
  assistantReply: string;
  tags: string[];
  note: string | null;
}): string {
  const promptExcerpt = redactTrajectoryText(input.userPrompt).slice(0, 800);
  const replyExcerpt = redactTrajectoryText(input.assistantReply).slice(0, 800);
  const tagLine = input.tags.length ? `Tags: ${input.tags.join(", ")}.` : "";
  if (input.rating === "down") {
    const correction = input.note ? redactTrajectoryText(input.note).slice(0, 1200) : "Avoid repeating this pattern.";
    return [
      "[User Feedback Correction]",
      tagLine,
      `When the user asks: ${promptExcerpt}`,
      `Avoid answering like: ${replyExcerpt}`,
      `Preferred behavior / correction: ${correction}`,
    ].filter(Boolean).join("\n");
  }
  return [
    "[Verified Good Pattern]",
    tagLine,
    `For request: ${promptExcerpt}`,
    `Effective response approach: ${replyExcerpt}`,
  ].filter(Boolean).join("\n");
}

export class AgentTrajectoryService {
  constructor(private readonly db = prisma()) {}

  async recordFeedback(input: RecordConversationFeedbackInput): Promise<TrajectoryRecordView> {
    const cleanTags = [...new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean))].slice(0, 8);
    const cleanNote = input.note?.trim() || null;
    const steps = buildAtifSteps({
      userPrompt: input.userPrompt,
      assistantReply: input.assistantReply,
      thinking: input.thinking,
      toolCalls: input.toolCalls,
    });
    const recalledMemories = (input.recalledMemories ?? []).slice(0, 20);
    const now = new Date();

    const existing = await this.db.agentTrajectoryRecord.findUnique({
      where: {
        projectId_sessionId_messageKey: {
          projectId: input.projectId,
          sessionId: input.sessionId,
          messageKey: input.messageKey,
        },
      },
    });

    const id = existing?.id ?? `trj_${randomUUID()}`;
    let syncedToMemory = existing?.syncedToMemory ?? false;
    let memoryDocumentId = existing?.memoryDocumentId ?? null;

    const shouldSyncMemory = Boolean(
      input.syncToMemory
      && input.memoryId
      && input.memoryService
      && (input.rating === "down" ? Boolean(cleanNote || cleanTags.length) : true),
    );

    if (shouldSyncMemory && input.memoryId && input.memoryService) {
      const docId = `feedback:${id}`;
      try {
        await input.memoryService.retainContent({
          memoryId: input.memoryId,
          content: buildMemoryLessonContent({
            rating: input.rating,
            userPrompt: input.userPrompt,
            assistantReply: input.assistantReply,
            tags: cleanTags,
            note: cleanNote,
          }),
          context: input.rating === "down"
            ? "Human feedback correction from Personal Hermes conversation"
            : "Human verified good pattern from Personal Hermes conversation",
          documentId: docId,
          timestamp: now.toISOString(),
          tags: [
            input.rating === "down" ? "feedback:correction" : "feedback:positive",
            ...cleanTags.map((tag) => `issue:${tag}`),
          ],
          async: false,
          actorId: input.userId,
        });
        syncedToMemory = true;
        memoryDocumentId = docId;
      } catch {
        // Non-blocking: still persist the ATIF trajectory & human feedback even if Memory retain fails transiently.
      }
    }

    const saved = await this.db.agentTrajectoryRecord.upsert({
      where: {
        projectId_sessionId_messageKey: {
          projectId: input.projectId,
          sessionId: input.sessionId,
          messageKey: input.messageKey,
        },
      },
      create: {
        id,
        projectId: input.projectId,
        memoryId: input.memoryId,
        instanceId: input.instanceId,
        userId: input.userId,
        sessionId: input.sessionId,
        messageKey: input.messageKey,
        modelRoutingId: input.modelRoutingId ?? null,
        modelAlias: input.modelAlias ?? null,
        userPrompt: input.userPrompt,
        assistantReply: input.assistantReply,
        recalledMemories: recalledMemories as unknown as Prisma.InputJsonValue,
        steps: steps as unknown as Prisma.InputJsonValue,
        feedbackRating: input.rating,
        feedbackTags: cleanTags as unknown as Prisma.InputJsonValue,
        feedbackNote: cleanNote,
        feedbackByUserId: input.userId,
        feedbackAt: now,
        syncedToMemory,
        memoryDocumentId,
        curationStatus: "pending",
      },
      update: {
        memoryId: input.memoryId ?? existing?.memoryId ?? null,
        modelRoutingId: input.modelRoutingId ?? existing?.modelRoutingId ?? null,
        modelAlias: input.modelAlias ?? existing?.modelAlias ?? null,
        userPrompt: input.userPrompt,
        assistantReply: input.assistantReply,
        ...(recalledMemories.length
          ? { recalledMemories: recalledMemories as unknown as Prisma.InputJsonValue }
          : {}),
        steps: steps as unknown as Prisma.InputJsonValue,
        feedbackRating: input.rating,
        feedbackTags: cleanTags as unknown as Prisma.InputJsonValue,
        feedbackNote: cleanNote,
        feedbackByUserId: input.userId,
        feedbackAt: now,
        syncedToMemory,
        memoryDocumentId,
      },
    });

    return toView(saved);
  }

  async listConversationFeedback(projectId: string, sessionId: string) {
    const rows = await this.db.agentTrajectoryRecord.findMany({
      where: { projectId, sessionId },
      orderBy: { createdAt: "asc" },
    });
    const byMessageKey: Record<string, {
      id: string;
      rating: TrajectoryFeedbackRating | null;
      tags: string[];
      note: string | null;
      syncedToMemory: boolean;
      curationStatus: TrajectoryCurationStatus;
    }> = {};
    for (const row of rows) {
      const view = toView(row);
      byMessageKey[view.messageKey] = {
        id: view.id,
        rating: view.feedbackRating,
        tags: view.feedbackTags,
        note: view.feedbackNote,
        syncedToMemory: view.syncedToMemory,
        curationStatus: view.curationStatus,
      };
    }
    return byMessageKey;
  }

  async listForMemory(
    projectId: string,
    memoryId: string,
    options: {
      instanceId?: string | null | undefined;
      curationStatus?: TrajectoryCurationStatus | undefined;
      rating?: TrajectoryFeedbackRating | undefined;
      limit?: number | undefined;
    } = {},
  ) {
    const scopeWhere: Prisma.AgentTrajectoryRecordWhereInput = options.instanceId
      ? {
          projectId,
          OR: [{ memoryId }, { instanceId: options.instanceId }],
        }
      : { projectId, memoryId };

    const allScoped = await this.db.agentTrajectoryRecord.findMany({
      where: scopeWhere,
      select: {
        feedbackRating: true,
        curationStatus: true,
        syncedToMemory: true,
      },
    });

    const summary = {
      total: allScoped.length,
      up: allScoped.filter((r) => r.feedbackRating === "up").length,
      down: allScoped.filter((r) => r.feedbackRating === "down").length,
      pending: allScoped.filter((r) => r.curationStatus === "pending").length,
      approved: allScoped.filter((r) => r.curationStatus === "approved").length,
      excluded: allScoped.filter((r) => r.curationStatus === "excluded").length,
      syncedToMemory: allScoped.filter((r) => r.syncedToMemory).length,
    };

    const rows = await this.db.agentTrajectoryRecord.findMany({
      where: {
        ...scopeWhere,
        ...(options.curationStatus ? { curationStatus: options.curationStatus } : {}),
        ...(options.rating ? { feedbackRating: options.rating } : {}),
      },
      orderBy: { updatedAt: "desc" },
      take: Math.min(200, Math.max(1, options.limit ?? 100)),
    });

    return {
      summary,
      items: rows.map(toView),
    };
  }

  async curate(
    projectId: string,
    memoryId: string,
    trajectoryId: string,
    patch: {
      curationStatus?: TrajectoryCurationStatus | undefined;
      curatedNote?: string | null | undefined;
      redact?: boolean | undefined;
      actorId: string;
      instanceId?: string | null | undefined;
    },
  ): Promise<TrajectoryRecordView> {
    const existing = await this.db.agentTrajectoryRecord.findFirst({
      where: {
        id: trajectoryId,
        projectId,
        ...(patch.instanceId
          ? { OR: [{ memoryId }, { instanceId: patch.instanceId }] }
          : { memoryId }),
      },
    });
    if (!existing) {
      throw new ProblemError(404, "trajectory_not_found", "Trajectory record not found.");
    }

    const view = toView(existing);
    const shouldRedact = Boolean(patch.redact);
    const nextPrompt = shouldRedact ? redactTrajectoryText(view.userPrompt) : view.userPrompt;
    const nextReply = shouldRedact ? redactTrajectoryText(view.assistantReply) : view.assistantReply;
    const nextNote = shouldRedact && view.feedbackNote
      ? redactTrajectoryText(view.feedbackNote)
      : view.feedbackNote;
    const nextSteps = shouldRedact
      ? view.steps.map((step) => {
          const copy: Record<string, unknown> = { ...step };
          if (typeof copy.message === "string") copy.message = redactTrajectoryText(copy.message);
          if (typeof copy.reasoning_content === "string") {
            copy.reasoning_content = redactTrajectoryText(copy.reasoning_content);
          }
          return copy;
        })
      : view.steps;
    const nextMemories = shouldRedact
      ? view.recalledMemories.map((m) => ({ ...m, text: redactTrajectoryText(m.text) }))
      : view.recalledMemories;

    const updated = await this.db.agentTrajectoryRecord.update({
      where: { id: existing.id },
      data: {
        ...(patch.curationStatus
          ? {
              curationStatus: patch.curationStatus,
              curatedBy: patch.actorId,
              curatedAt: new Date(),
            }
          : {}),
        ...(patch.curatedNote !== undefined ? { curatedNote: patch.curatedNote?.trim() || null } : {}),
        ...(shouldRedact
          ? {
              userPrompt: nextPrompt,
              assistantReply: nextReply,
              feedbackNote: nextNote,
              steps: nextSteps as unknown as Prisma.InputJsonValue,
              recalledMemories: nextMemories as unknown as Prisma.InputJsonValue,
              redacted: true,
            }
          : {}),
      },
    });
    return toView(updated);
  }

  async deleteTrajectory(
    projectId: string,
    memoryId: string,
    trajectoryId: string,
    instanceId?: string | null,
  ): Promise<void> {
    const result = await this.db.agentTrajectoryRecord.deleteMany({
      where: {
        id: trajectoryId,
        projectId,
        ...(instanceId ? { OR: [{ memoryId }, { instanceId }] } : { memoryId }),
      },
    });
    if (result.count === 0) {
      throw new ProblemError(404, "trajectory_not_found", "Trajectory record not found.");
    }
  }

  async purgeForMemory(projectId: string, memoryId: string): Promise<number> {
    const result = await this.db.agentTrajectoryRecord.deleteMany({
      where: { projectId, memoryId },
    });
    return result.count;
  }

  async exportAtif(
    projectId: string,
    memoryId: string,
    options: {
      instanceId?: string | null | undefined;
      format: TrajectoryExportFormat;
      includePending?: boolean | undefined;
    },
  ): Promise<{ filename: string; contentType: string; body: string; count: number }> {
    const scopeWhere: Prisma.AgentTrajectoryRecordWhereInput = options.instanceId
      ? { projectId, OR: [{ memoryId }, { instanceId: options.instanceId }] }
      : { projectId, memoryId };

    const rows = await this.db.agentTrajectoryRecord.findMany({
      where: {
        ...scopeWhere,
        curationStatus: options.includePending ? { in: ["approved", "pending"] } : "approved",
      },
      orderBy: { createdAt: "asc" },
      take: 5_000,
    });

    const views = rows.map(toView);
    const lines: string[] = [];
    if (options.format === "dpo-pairs") {
      for (const view of views) {
        const pair = serializeDpoPair(view);
        if (pair) lines.push(JSON.stringify(pair));
      }
    } else {
      for (const view of views) {
        lines.push(JSON.stringify(serializeAtifRecord(view)));
      }
    }

    const stamp = new Date().toISOString().slice(0, 10);
    const suffix = options.format === "dpo-pairs" ? "dpo-pairs" : "atif-v1.2";
    return {
      filename: `${memoryId}-${suffix}-${stamp}.jsonl`,
      contentType: "application/x-ndjson; charset=utf-8",
      body: lines.length ? `${lines.join("\n")}\n` : "",
      count: lines.length,
    };
  }
}
