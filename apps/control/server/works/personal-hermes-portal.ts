import { z } from "zod";
import { authorizeInstance } from "../agent-ui/access";
import { requireAuth } from "../auth/auth";
import { prisma } from "../db/prisma";
import { ProblemError } from "../http/problem-error";
import { errorResponse, jsonResponse } from "../http/responses";
import { ProjectService } from "../projects/project-service";
import { ProjectStore } from "../projects/project-store";
import { ProjectQuotaService } from "../quotas/project-quota-service";
import { getMemoryService } from "../services";
import { AgentTrajectoryService } from "../trajectories/trajectory-service";
import { personalHermesDashboardRuntime, personalHermesRuntime } from "./personal-hermes-runtime";
import { PersonalHermesService } from "./personal-hermes-service";

const noStore = { "cache-control": "no-store" };
const conversationIdSchema = z.string().regex(/^relay-works-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const safeIdSchema = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._:-]+$/);
const safeBoardSlugSchema = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._-]+$/);
const ALLOWED_FILE_ROOTS = ["/sandbox/workspace", "/sandbox/artifacts"];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const renameSchema = z.object({
  title: z.string().trim().min(1).max(160),
}).strict();

const createScheduleSchema = z.object({
  name: z.string().trim().min(1).max(120),
  schedule: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(4000),
  timezone: z.string().trim().min(1).max(64).optional(),
  paused: z.boolean().optional(),
}).strict();

const scheduleActionSchema = z.object({
  action: z.enum(["pause", "resume", "trigger"]),
}).strict();

const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().max(4000).optional(),
  priority: z.number().int().min(0).max(10).optional(),
}).strict();

const updateTaskSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  body: z.string().trim().max(4000).optional(),
  status: z.enum(["triage", "todo", "scheduled", "ready", "running", "blocked", "review", "done"]).optional(),
  priority: z.number().int().min(0).max(10).optional(),
}).strict();

function assertSafeSandboxPath(rawPath: string | null | undefined, defaultPath = "/sandbox/workspace"): string {
  const value = (rawPath ?? "").trim() || defaultPath;
  if (value.includes("\0") || value.includes("..")) {
    throw new ProblemError(400, "invalid_file_path", "Invalid workspace path.");
  }
  const normalized = value.replace(/\/+/g, "/").replace(/\/$/, "") || "/";
  const allowed = ALLOWED_FILE_ROOTS.some((root) => normalized === root || normalized.startsWith(`${root}/`));
  if (!allowed) {
    throw new ProblemError(403, "forbidden_file_path", "Access is restricted to /sandbox/workspace and /sandbox/artifacts.");
  }
  return normalized;
}

async function resolveReadyPersonalHermes(request: Request) {
  const { projectId, userId, activeRole } = await new ProjectService().resolve(request);
  if (activeRole !== "user") {
    throw new ProblemError(403, "hermes_role_required", "Select the User role.");
  }
  const personal = await new PersonalHermesService(projectId).findPersonalInstance(userId);
  if (personal?.agentPlatform !== "hermes" || personal.status !== "READY") {
    throw new ProblemError(409, "hermes_not_ready", "Start your personal Hermes first.");
  }
  const principal = await requireAuth(request);
  const { service, instance } = await authorizeInstance(principal, projectId, personal.id);
  const target = await service.runnerRuntimeTarget();
  return {
    projectId,
    userId,
    principal,
    instance,
    target,
    dashboard: personalHermesDashboardRuntime(instance.sandboxName, target, request.signal),
  };
}

async function parseDashboardJson(response: Response): Promise<unknown> {
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let detail = text.slice(0, 300) || `Hermes request failed (${response.status}).`;
    try {
      const parsed = JSON.parse(text) as { detail?: string; error?: string };
      detail = parsed.detail || parsed.error || detail;
    } catch {
      // Plain text error body.
    }
    throw new ProblemError(response.status >= 400 && response.status < 500 ? response.status : 502, "hermes_upstream_error", detail);
  }
  return response.json().catch(() => ({}));
}

export async function handlePersonalHermesOverview(request: Request) {
  try {
    const { projectId, instance, dashboard } = await resolveReadyPersonalHermes(request);
    const db = prisma();
    const store = new ProjectStore(projectId);
    const quotaService = new ProjectQuotaService(store);

    const [quota, routings, personas, hermesBatch] = await Promise.all([
      quotaService.get().catch(() => null),
      store.listModelRoutings().catch(() => []),
      store.listAgentSpecializations().catch(() => []),
      dashboard.batch([
        { key: "model", path: "/api/model/info" },
        { key: "usage", path: "/api/analytics/usage" },
        { key: "models", path: "/api/analytics/models" },
        { key: "sessions", path: "/api/sessions/stats" },
        { key: "cron", path: "/api/cron/jobs" },
        { key: "kanban", path: "/api/plugins/kanban/stats" },
        { key: "kanbanBoards", path: "/api/plugins/kanban/boards" },
      ]).catch((): Record<string, { ok: boolean; status: number; data: unknown }> => ({})),
    ]);

    const windowStart = quota?.budgetPeriodStartedAt ? new Date(quota.budgetPeriodStartedAt) : null;
    const instanceUsage = await db.modelUsageFactRecord.aggregate({
      where: {
        projectId,
        instanceId: instance.id,
        ...(windowStart ? { requestStartTime: { gte: windowStart } } : {}),
      },
      _sum: {
        totalCostUsd: true,
        totalTokens: true,
        promptTokens: true,
        completionTokens: true,
      },
      _count: { _all: true },
    }).catch(() => null);

    const activeRouting = routings.find((r) => r.id === instance.modelRoutingId)
      ?? routings.find((r) => r.isDefault)
      ?? null;
    const activePersona = personas.find((p) => p.id === instance.specializationId) ?? null;

    const modelInfo = (hermesBatch.model?.ok ? hermesBatch.model.data : null) as {
      model?: string;
      provider?: string;
      effective_context_length?: number;
    } | null;
    const analyticsUsage = (hermesBatch.usage?.ok ? hermesBatch.usage.data : null) as {
      daily?: Array<Record<string, unknown>>;
      by_model?: Array<Record<string, unknown>>;
      totals?: {
        total_input?: number | null;
        total_output?: number | null;
        total_cache_read?: number | null;
        total_reasoning?: number | null;
        total_estimated_cost?: number | null;
        total_actual_cost?: number | null;
        total_sessions?: number | null;
        total_api_calls?: number | null;
      };
      period_days?: number;
    } | null;
    const analyticsModels = (hermesBatch.models?.ok ? hermesBatch.models.data : null) as {
      models?: Array<Record<string, unknown>>;
    } | null;
    const sessionStats = (hermesBatch.sessions?.ok ? hermesBatch.sessions.data : null) as {
      total?: number;
      messages?: number;
    } | null;
    const cronJobs = (hermesBatch.cron?.ok && Array.isArray(hermesBatch.cron.data) ? hermesBatch.cron.data : []) as Array<{ paused?: boolean }>;
    const kanbanStats = (hermesBatch.kanban?.ok ? hermesBatch.kanban.data : null) as {
      by_status?: Record<string, number>;
    } | null;
    const kanbanBoardsPayload = (hermesBatch.kanbanBoards?.ok ? hermesBatch.kanbanBoards.data : null) as {
      boards?: Array<{ archived?: boolean; counts?: Record<string, number>; total?: number }>;
    } | null;

    const nonArchivedBoards = (kanbanBoardsPayload?.boards ?? []).filter((b) => !b.archived);
    const activeTasksAcrossBoards = nonArchivedBoards.length > 0
      ? nonArchivedBoards.reduce((sum, board) => {
          const counts = board.counts ?? {};
          const activeOnBoard = Object.entries(counts)
            .filter(([status]) => status !== "done" && status !== "archived")
            .reduce((acc, [, n]) => acc + (Number(n) || 0), 0);
          return sum + activeOnBoard;
        }, 0)
      : Object.entries(kanbanStats?.by_status ?? {})
          .filter(([status]) => status !== "done" && status !== "archived")
          .reduce((sum, [, count]) => sum + (Number(count) || 0), 0);
    const activeTasksCount = activeTasksAcrossBoards;
    const activeSchedulesCount = cronJobs.filter((job) => !job.paused).length;

    const projectSpendUsd = quota?.usage.spendUsd ?? 0;
    const hardBudgetUsd = quota?.hardBudgetUsd ?? null;
    const instanceSpendUsd = Number(instanceUsage?._sum.totalCostUsd ?? 0);
    const instanceTokens = Number(instanceUsage?._sum.totalTokens ?? 0);
    const hermesInput = Number(analyticsUsage?.totals?.total_input ?? 0);
    const hermesOutput = Number(analyticsUsage?.totals?.total_output ?? 0);
    const hermesCacheRead = Number(analyticsUsage?.totals?.total_cache_read ?? 0);
    const hermesTotalTokens = hermesInput + hermesOutput;

    return jsonResponse({
      instance: {
        id: instance.id,
        name: instance.name,
        sandboxName: instance.sandboxName,
        status: instance.status,
        memory: instance.durableMemoryId ? "durable" : "native",
        personaName: activePersona?.name ?? null,
        personaRole: activePersona?.roleLabel ?? null,
        modelRoutingId: activeRouting?.id ?? instance.modelRoutingId ?? null,
        modelRoutingName: activeRouting?.name ?? null,
        modelName: modelInfo?.model ?? instance.model,
        contextLength: modelInfo?.effective_context_length ?? null,
      },
      modelRoutings: routings
        .filter((r) => r.status === "READY")
        .map((r) => ({
          id: r.id,
          name: r.name,
          description: r.description ?? "",
          mode: r.routingPolicy.mode,
          isDefault: r.isDefault,
          publicModelAlias: r.publicModelAlias,
        })),
      budget: {
        hardBudgetUsd,
        budgetDuration: quota?.budgetDuration ?? null,
        budgetPeriodStartedAt: quota?.budgetPeriodStartedAt ?? null,
        budgetResetsAt: quota?.budgetResetsAt ?? null,
        projectSpendUsd,
        projectTotalTokens: quota?.usage.totalTokens ?? 0,
        instanceSpendUsd: instanceSpendUsd || Number(analyticsUsage?.totals?.total_actual_cost ?? analyticsUsage?.totals?.total_estimated_cost ?? 0),
        instanceTotalTokens: instanceTokens || hermesTotalTokens,
        instanceCalls: instanceUsage?._count._all ?? Number(analyticsUsage?.totals?.total_api_calls ?? 0),
        tpmLimit: quota?.tpmLimit ?? null,
        percentUsed: hardBudgetUsd && hardBudgetUsd > 0
          ? Math.min(100, Math.round((projectSpendUsd / hardBudgetUsd) * 1000) / 10)
          : null,
      },
      analytics: {
        periodDays: analyticsUsage?.period_days ?? 30,
        totalInputTokens: hermesInput,
        totalOutputTokens: hermesOutput,
        totalCacheReadTokens: hermesCacheRead,
        totalApiCalls: Number(analyticsUsage?.totals?.total_api_calls ?? 0),
        totalSessions: sessionStats?.total ?? Number(analyticsUsage?.totals?.total_sessions ?? 0),
        totalMessages: sessionStats?.messages ?? 0,
        daily: analyticsUsage?.daily ?? [],
        models: analyticsModels?.models ?? analyticsUsage?.by_model ?? [],
      },
      counts: {
        activeSchedules: activeSchedulesCount,
        totalSchedules: cronJobs.length,
        activeTasks: activeTasksCount,
      },
    }, { headers: noStore });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}

const conversationFeedbackSchema = z.object({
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

export async function handlePersonalHermesConversationFeedback(
  request: Request,
  operation: "list" | "submit",
  rawId: string,
) {
  try {
    const parsedId = conversationIdSchema.safeParse(rawId);
    if (!parsedId.success) {
      throw new ProblemError(404, "hermes_conversation_not_found", "This Hermes conversation could not be found.");
    }
    const { projectId, userId, instance } = await resolveReadyPersonalHermes(request);
    const service = new AgentTrajectoryService();
    if (operation === "list") {
      const feedback = await service.listConversationFeedback(projectId, parsedId.data);
      return jsonResponse({ feedback }, { headers: noStore });
    }
    const input = conversationFeedbackSchema.parse(await request.json().catch(() => null));
    const memoryId = instance.durableMemoryId ?? null;
    const memoryService = input.syncToMemory && memoryId
      ? await getMemoryService(request).catch(() => undefined)
      : undefined;
    const modelAlias = input.modelRoutingId ? `tali-routing-${input.modelRoutingId}` : instance.model;
    const record = await service.recordFeedback({
      projectId,
      memoryId,
      instanceId: instance.id,
      userId,
      sessionId: parsedId.data,
      messageKey: input.messageKey,
      modelRoutingId: input.modelRoutingId ?? instance.modelRoutingId ?? null,
      modelAlias: modelAlias ?? null,
      userPrompt: input.userPrompt,
      assistantReply: input.assistantReply,
      thinking: input.thinking,
      toolCalls: input.toolCalls,
      recalledMemories: input.recalledMemories,
      rating: input.rating,
      tags: input.tags,
      note: input.note,
      syncToMemory: input.syncToMemory,
      memoryService,
    });
    return jsonResponse(record, { status: 201, headers: noStore });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}

export async function handlePersonalHermesConversationAction(
  request: Request,
  operation: "rename" | "delete" | "timeline",
  rawId: string,
) {
  try {
    const parsedId = conversationIdSchema.safeParse(rawId);
    if (!parsedId.success) {
      throw new ProblemError(404, "hermes_conversation_not_found", "This Hermes conversation could not be found.");
    }
    const { instance, target, dashboard } = await resolveReadyPersonalHermes(request);
    const sessionPath = `/api/sessions/${encodeURIComponent(parsedId.data)}`;
    if (operation === "rename") {
      const { title } = renameSchema.parse(await request.json().catch(() => null));
      const payload = await parseDashboardJson(
        await dashboard.request(sessionPath, { method: "PATCH", body: { title } }),
      );
      return jsonResponse({ id: parsedId.data, title, updated: payload }, { headers: noStore });
    }
    if (operation === "delete") {
      const apiRuntime = personalHermesRuntime(instance.sandboxName, target, request.signal);
      const response = await apiRuntime(sessionPath, { method: "DELETE" });
      if (!response.ok && response.status !== 404) {
        await parseDashboardJson(response);
      }
      return jsonResponse({ id: parsedId.data, deleted: true }, { headers: noStore });
    }
    const timeline = await parseDashboardJson(await dashboard.request(`${sessionPath}/timeline`, { method: "GET" }));
    return jsonResponse(timeline, { headers: noStore });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}

export async function handlePersonalHermesSchedules(
  request: Request,
  operation: "list" | "create" | "action" | "delete" | "runs",
  rawJobId?: string,
) {
  try {
    const { dashboard } = await resolveReadyPersonalHermes(request);
    if (operation === "list") {
      const data = await parseDashboardJson(await dashboard.request("/api/cron/jobs", { method: "GET" }));
      return jsonResponse({ jobs: Array.isArray(data) ? data : [] }, { headers: noStore });
    }
    if (operation === "create") {
      const input = createScheduleSchema.parse(await request.json().catch(() => null));
      // Strictly whitelist safe user fields; never allow provider/model/script override.
      const data = await parseDashboardJson(
        await dashboard.request("/api/cron/jobs", {
          method: "POST",
          body: {
            name: input.name,
            schedule: input.schedule,
            prompt: input.prompt,
            deliver: "local",
            ...(input.timezone ? { timezone: input.timezone } : {}),
            ...(input.paused !== undefined ? { paused: input.paused } : {}),
          },
        }),
      );
      return jsonResponse(data, { status: 201, headers: noStore });
    }
    const jobId = safeIdSchema.parse(rawJobId);
    const jobPath = `/api/cron/jobs/${encodeURIComponent(jobId)}`;
    if (operation === "delete") {
      await parseDashboardJson(await dashboard.request(jobPath, { method: "DELETE" }));
      return jsonResponse({ id: jobId, deleted: true }, { headers: noStore });
    }
    if (operation === "runs") {
      const data = await parseDashboardJson(await dashboard.request(`${jobPath}/runs`, { method: "GET" }));
      return jsonResponse({ runs: Array.isArray(data) ? data : (data as { runs?: unknown[] })?.runs ?? [] }, { headers: noStore });
    }
    const { action } = scheduleActionSchema.parse(await request.json().catch(() => null));
    const data = await parseDashboardJson(await dashboard.request(`${jobPath}/${action}`, { method: "POST", body: {} }));
    return jsonResponse(data, { headers: noStore });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}

export async function handlePersonalHermesTasks(
  request: Request,
  operation: "list" | "create" | "update" | "delete" | "detail",
  rawTaskId?: string,
) {
  try {
    const { dashboard } = await resolveReadyPersonalHermes(request);
    const url = new URL(request.url);
    const rawBoard = url.searchParams.get("board");
    const requestedBoard = rawBoard ? safeBoardSlugSchema.parse(rawBoard) : null;
    const boardQuery = requestedBoard ? `?board=${encodeURIComponent(requestedBoard)}` : "";

    if (operation === "list") {
      const boardsRes = await dashboard.request("/api/plugins/kanban/boards", { method: "GET" });
      const boardsPayload = (boardsRes.ok ? await boardsRes.json().catch(() => ({})) : {}) as {
        boards?: Array<{
          slug: string;
          name: string;
          description?: string;
          icon?: string;
          color?: string;
          archived?: boolean;
          is_current?: boolean;
          counts?: Record<string, number>;
          total?: number;
        }>;
        current?: string;
      };
      const allBoards = (boardsPayload.boards ?? []).filter((b) => !b.archived);
      const currentSlug = boardsPayload.current || "default";
      let activeBoard = requestedBoard;
      if (!activeBoard) {
        const currentEntry = allBoards.find((b) => b.slug === currentSlug);
        const firstNonEmpty = allBoards.find((b) => (b.total ?? 0) > 0);
        // Prefer the current board if it has tasks; otherwise jump straight to the
        // first board that actually has cards so freshly created named boards appear immediately.
        activeBoard = (currentEntry && (currentEntry.total ?? 0) > 0)
          ? currentEntry.slug
          : (firstNonEmpty?.slug ?? currentSlug);
      }
      const activeBoardQuery = activeBoard && activeBoard !== "default"
        ? `?board=${encodeURIComponent(activeBoard)}`
        : "";
      const batch = await dashboard.batch([
        { key: "board", path: `/api/plugins/kanban/board${activeBoardQuery}` },
        { key: "stats", path: `/api/plugins/kanban/stats${activeBoardQuery}` },
      ]);
      return jsonResponse({
        boards: allBoards,
        activeBoard,
        board: batch.board?.ok ? batch.board.data : { columns: [] },
        stats: batch.stats?.ok ? batch.stats.data : { by_status: {} },
      }, { headers: noStore });
    }
    if (operation === "create") {
      const input = createTaskSchema.parse(await request.json().catch(() => null));
      const data = await parseDashboardJson(
        await dashboard.request(`/api/plugins/kanban/tasks${boardQuery}`, {
          method: "POST",
          body: {
            title: input.title,
            ...(input.body ? { body: input.body } : {}),
            ...(input.priority !== undefined ? { priority: input.priority } : {}),
          },
        }),
      );
      return jsonResponse(data, { status: 201, headers: noStore });
    }
    const taskId = safeIdSchema.parse(rawTaskId);
    const taskPath = `/api/plugins/kanban/tasks/${encodeURIComponent(taskId)}${boardQuery}`;
    if (operation === "detail") {
      const data = await parseDashboardJson(await dashboard.request(taskPath, { method: "GET" }));
      return jsonResponse(data, { headers: noStore });
    }
    if (operation === "delete") {
      await parseDashboardJson(await dashboard.request(taskPath, { method: "DELETE" }));
      return jsonResponse({ id: taskId, deleted: true }, { headers: noStore });
    }
    const patch = updateTaskSchema.parse(await request.json().catch(() => null));
    const data = await parseDashboardJson(
      await dashboard.request(taskPath, { method: "PATCH", body: patch }),
    );
    return jsonResponse(data, { headers: noStore });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}

export async function handlePersonalHermesFiles(
  request: Request,
  operation: "list" | "read" | "download" | "upload",
) {
  try {
    const { dashboard } = await resolveReadyPersonalHermes(request);
    const url = new URL(request.url);
    if (operation === "list") {
      const dirPath = assertSafeSandboxPath(url.searchParams.get("path"), "/sandbox/workspace");
      const data = await parseDashboardJson(
        await dashboard.request(`/api/fs/list?path=${encodeURIComponent(dirPath)}`, { method: "GET" }),
      );
      return jsonResponse({
        path: dirPath,
        entries: (data as { entries?: unknown[] })?.entries ?? [],
      }, { headers: noStore });
    }
    if (operation === "read") {
      const filePath = assertSafeSandboxPath(url.searchParams.get("path"));
      const data = await parseDashboardJson(
        await dashboard.request(`/api/fs/read-text?path=${encodeURIComponent(filePath)}`, { method: "GET" }),
      );
      return jsonResponse({ path: filePath, ...(typeof data === "object" && data ? data : { content: String(data) }) }, { headers: noStore });
    }
    if (operation === "download") {
      const filePath = assertSafeSandboxPath(url.searchParams.get("path"));
      const wantsInline = url.searchParams.get("inline") === "1";
      const upstream = await dashboard.request(`/api/fs/download?path=${encodeURIComponent(filePath)}`, {
        method: "GET",
        allowAnyContentType: true,
      });
      if (!upstream.ok) {
        throw new ProblemError(upstream.status === 404 ? 404 : 502, "file_download_failed", "Unable to download file.");
      }
      const rawBasename = filePath.split("/").pop() || "download";
      const asciiBasename = rawBasename.replace(/[^a-zA-Z0-9._-]/g, "_") || "download";
      const encodedBasename = encodeURIComponent(rawBasename);
      const rawContentType = (upstream.headers.get("content-type") || "application/octet-stream").split(";")[0]!.trim().toLowerCase();
      const SAFE_INLINE_TYPES = new Set([
        "image/png",
        "image/jpeg",
        "image/gif",
        "image/webp",
        "application/pdf",
        "text/plain",
      ]);
      const disposition = wantsInline && SAFE_INLINE_TYPES.has(rawContentType) ? "inline" : "attachment";
      return new Response(upstream.body, {
        status: 200,
        headers: {
          ...noStore,
          "content-type": upstream.headers.get("content-type") || "application/octet-stream",
          "content-disposition": `${disposition}; filename="${asciiBasename}"; filename*=UTF-8''${encodedBasename}`,
          "x-content-type-options": "nosniff",
        },
      });
    }
    // Stage uploaded file directly into /sandbox/workspace/uploads (or an explicit
    // jailed directory under /sandbox/workspace when uploading from the Files view).
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw new ProblemError(400, "file_required", "Select a file to upload.");
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new ProblemError(413, "file_too_large", "File exceeds the 10 MB upload limit.");
    }
    const requestedDir = url.searchParams.get("dir");
    let targetDir = "/sandbox/workspace/uploads";
    if (requestedDir) {
      const checked = assertSafeSandboxPath(requestedDir, "/sandbox/workspace");
      if (checked === "/sandbox/workspace" || checked.startsWith("/sandbox/workspace/")) {
        targetDir = checked;
      }
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const upstream = await dashboard.uploadFile({
      filename: file.name || "attachment",
      contentType: file.type || "application/octet-stream",
      dataBase64: bytes.toString("base64"),
      targetDir,
    });
    const uploaded = await parseDashboardJson(upstream) as Record<string, unknown>;
    return jsonResponse({
      name: String(uploaded.name ?? file.name),
      size: Number(uploaded.size ?? file.size),
      mimeType: String(uploaded.mimeType ?? file.type ?? "application/octet-stream"),
      path: String(uploaded.path ?? file.name),
      raw: uploaded,
    }, { status: 201, headers: noStore });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}
