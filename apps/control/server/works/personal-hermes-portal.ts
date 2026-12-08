import { z } from "zod";
import { authorizeInstance } from "../agent-ui/access";
import { requireAuth } from "../auth/auth";
import { prisma } from "../db/prisma";
import { ProblemError } from "../http/problem-error";
import { errorResponse, jsonResponse } from "../http/responses";
import { ProjectService } from "../projects/project-service";
import { ProjectStore } from "../projects/project-store";
import { ProjectQuotaService } from "../quotas/project-quota-service";
import { personalHermesDashboardRuntime } from "./personal-hermes-runtime";
import { PersonalHermesService } from "./personal-hermes-service";

const noStore = { "cache-control": "no-store" };
const conversationIdSchema = z.string().regex(/^relay-works-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const safeIdSchema = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._:-]+$/);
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

    const activeTasksCount = Object.entries(kanbanStats?.by_status ?? {})
      .filter(([status]) => status !== "done")
      .reduce((sum, [, count]) => sum + (Number(count) || 0), 0);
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
        modelRoutingName: activeRouting?.name ?? null,
        modelName: modelInfo?.model ?? instance.model,
        contextLength: modelInfo?.effective_context_length ?? null,
      },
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
    const { dashboard } = await resolveReadyPersonalHermes(request);
    const sessionPath = `/api/sessions/${encodeURIComponent(parsedId.data)}`;
    if (operation === "rename") {
      const { title } = renameSchema.parse(await request.json().catch(() => null));
      const payload = await parseDashboardJson(
        await dashboard.request(sessionPath, { method: "PATCH", body: { title } }),
      );
      return jsonResponse({ id: parsedId.data, title, updated: payload }, { headers: noStore });
    }
    if (operation === "delete") {
      await parseDashboardJson(await dashboard.request(sessionPath, { method: "DELETE" }));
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
  operation: "list" | "create" | "update" | "delete",
  rawTaskId?: string,
) {
  try {
    const { dashboard } = await resolveReadyPersonalHermes(request);
    if (operation === "list") {
      const batch = await dashboard.batch([
        { key: "board", path: "/api/plugins/kanban/board" },
        { key: "stats", path: "/api/plugins/kanban/stats" },
      ]);
      return jsonResponse({
        board: batch.board?.ok ? batch.board.data : { columns: [] },
        stats: batch.stats?.ok ? batch.stats.data : { by_status: {} },
      }, { headers: noStore });
    }
    if (operation === "create") {
      const input = createTaskSchema.parse(await request.json().catch(() => null));
      const data = await parseDashboardJson(
        await dashboard.request("/api/plugins/kanban/tasks", {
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
    const taskPath = `/api/plugins/kanban/tasks/${encodeURIComponent(taskId)}`;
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
      const upstream = await dashboard.request(`/api/fs/download?path=${encodeURIComponent(filePath)}`, {
        method: "GET",
        allowAnyContentType: true,
      });
      if (!upstream.ok) {
        throw new ProblemError(upstream.status === 404 ? 404 : 502, "file_download_failed", "Unable to download file.");
      }
      const basename = filePath.split("/").pop()?.replace(/[^a-zA-Z0-9._-]/g, "_") || "download";
      return new Response(upstream.body, {
        status: 200,
        headers: {
          ...noStore,
          "content-type": upstream.headers.get("content-type") || "application/octet-stream",
          "content-disposition": `attachment; filename="${basename}"`,
        },
      });
    }
    // Multipart upload to Hermes chat/workspace upload endpoint.
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0) {
      throw new ProblemError(400, "file_required", "Select a file to upload.");
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new ProblemError(413, "file_too_large", "File exceeds the 10 MB upload limit.");
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const uploadEndpoint = file.type.startsWith("image/") ? "/api/chat/image-upload" : "/api/chat/file-upload";
    const upstream = await dashboard.request(uploadEndpoint, {
      method: "POST",
      upload: {
        filename: file.name || "attachment",
        contentType: file.type || "application/octet-stream",
        dataBase64: bytes.toString("base64"),
      },
    });
    const uploaded = await parseDashboardJson(upstream) as Record<string, unknown>;
    return jsonResponse({
      name: file.name,
      size: file.size,
      mimeType: file.type || "application/octet-stream",
      path: String(uploaded.path ?? uploaded.file_path ?? uploaded.url ?? file.name),
      raw: uploaded,
    }, { status: 201, headers: noStore });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}
