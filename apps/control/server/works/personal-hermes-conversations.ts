import { randomUUID } from "node:crypto";
import { z } from "zod";
import { authorizeInstance } from "../agent-ui/access";
import { requireAuth } from "../auth/auth";
import { ProblemError } from "../http/problem-error";
import { errorResponse, jsonResponse } from "../http/responses";
import { ProjectService } from "../projects/project-service";
import { ProjectStore } from "../projects/project-store";
import { LiteLLMClient } from "../providers/litellm-client";
import { PersonalHermesService } from "./personal-hermes-service";
import { personalHermesProfileName } from "./personal-hermes-identity";
import { hermesChatUnavailable, personalHermesRuntime } from "./personal-hermes-runtime";

const conversationIdSchema = z.string().regex(/^relay-works-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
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
const turnSchema = z.object({
  message: z.string().trim().min(1).max(16_000),
  mentions: z.array(turnAttachmentSchema).max(8).optional(),
  attachments: z.array(fileAttachmentSchema).max(8).optional(),
  modelRoutingId: z.string().trim().min(1).max(120).optional(),
}).strict();
const pageSize = 40;
const noStore = { "cache-control": "no-store" };

type Operation = "list" | "create" | "messages" | "turn";

export async function handlePersonalHermesConversations(request: Request, operation: Operation, rawId?: string) {
  try {
    const { projectId, userId, activeRole } = await new ProjectService().resolve(request);
    if (activeRole !== "user") {
      throw new ProblemError(403, "hermes_role_required", "Select the User role.");
    }
    const personal = await new PersonalHermesService(projectId).findPersonalInstance(userId);
    if (personal?.agentPlatform !== "hermes" || personal.status !== "READY") {
      throw new ProblemError(409, "hermes_not_ready", "Start your personal Hermes before opening a conversation.");
    }
    const principal = await requireAuth(request);
    const { service, instance } = await authorizeInstance(principal, projectId, personal.id);
    const runtime = personalHermesRuntime(instance.sandboxName, await service.runnerRuntimeTarget(), request.signal);
    if (operation === "list") {
      const offset = z.coerce.number().int().min(0).max(1_000_000).parse(new URL(request.url).searchParams.get("offset") ?? 0);
      const payload = await runtimeJson(await runtime(
        `/api/sessions?source=api_server&limit=${pageSize}&offset=${offset}`,
        { profileName: offset === 0 ? personalHermesProfileName(principal.user) : undefined },
      ));
      const { data, has_more } = z.object({
        data: z.array(z.object({
          id: z.string(),
          title: z.string().nullish(),
          preview: z.string().nullish(),
          started_at: z.union([z.number(), z.string()]).nullish(),
          last_active: z.union([z.number(), z.string()]).nullish(),
          updated_at: z.union([z.number(), z.string()]).nullish(),
        })),
        has_more: z.boolean(),
      }).parse(payload);
      return jsonResponse({
        conversations: data.filter(({ id }) => conversationIdSchema.safeParse(id).success)
          .map(({ id, title, preview, started_at, last_active, updated_at }) => {
            const rawTs = last_active ?? updated_at ?? started_at ?? null;
            let iso: string | null = null;
            if (typeof rawTs === "number" && Number.isFinite(rawTs)) {
              iso = new Date(rawTs > 1e12 ? rawTs : rawTs * 1000).toISOString();
            } else if (typeof rawTs === "string" && rawTs.trim()) {
              const parsed = Date.parse(rawTs);
              iso = Number.isNaN(parsed) ? null : new Date(parsed).toISOString();
            }
            return {
              id,
              title: (title?.trim() || preview?.trim() || "").slice(0, 160),
              updatedAt: iso,
            };
          }),
        nextOffset: has_more ? offset + pageSize : null,
      }, { headers: noStore });
    }
    if (operation === "create") {
      const id = `relay-works-${randomUUID()}`;
      await runtimeJson(await runtime("/api/sessions", { body: { session_id: id } }));
      return jsonResponse({ id }, { status: 201, headers: noStore });
    }
    const id = conversationIdSchema.safeParse(rawId);
    if (!id.success) throw conversationNotFound();
    const sessionPath = `/api/sessions/${id.data}`;
    if (operation === "messages") {
      const payload = await runtimeJson(await runtime(`${sessionPath}/messages?limit=500&order=latest`));
      const { data } = z.object({
        data: z.array(z.object({
          id: z.union([z.string(), z.number()]),
          role: z.string(),
          content: z.unknown(),
        })),
      }).parse(payload);
      return jsonResponse({
        messages: data.flatMap(({ id: messageId, role, content }) => {
          if (role !== "user" && role !== "assistant") return [];
          const text = extractMessageText(content);
          return text ? [{ id: String(messageId), role, content: text }] : [];
        }),
      }, { headers: noStore });
    }
    const input = turnSchema.parse(await request.json().catch(() => null));
    const effectiveMessage = formatTurnMessage(input.message, input.mentions, input.attachments);
    const imagePaths = (input.attachments ?? [])
      .filter((file) => isVisionImageAttachment(file))
      .map((file) => file.path);
    const selectedModelAlias = input.modelRoutingId
      ? await resolveAndAuthorizeTurnRouting(projectId, instance, input.modelRoutingId)
      : undefined;
    const response = await runtime(`${sessionPath}/chat/stream`, {
      body: {
        message: effectiveMessage,
        ...(selectedModelAlias ? { model: selectedModelAlias } : {}),
      },
      imagePaths,
    });
    await requireSuccessfulResponse(response);
    if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
      await response.body?.cancel();
      throw hermesChatUnavailable();
    }
    return new Response(hermesTurnStream(response.body), {
      headers: { ...noStore, "content-type": "application/x-ndjson; charset=utf-8", "x-accel-buffering": "no" },
    });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}

async function resolveAndAuthorizeTurnRouting(
  projectId: string,
  instance: { modelRoutingId?: string | null; liteLLMTokenId?: string | null },
  modelRoutingId: string,
): Promise<string> {
  const store = new ProjectStore(projectId);
  const allRoutings = await store.listModelRoutings();
  const readyRoutings = allRoutings.filter((r) => r.status === "READY");
  const selected = readyRoutings.find((r) => r.id === modelRoutingId);
  if (!selected) {
    throw new ProblemError(400, "model_routing_unavailable", "Selected Model Routing is not available in this Project.");
  }
  // If user stays on the instance's default routing, its LiteLLM key is already authorized.
  if (selected.id === instance.modelRoutingId || !instance.liteLLMTokenId) {
    return selected.publicModelAlias;
  }

  // Authorize all READY project routings on this personal Hermes virtual key so
  // switching back and forth in the same conversation never revokes another route.
  const models = new Set<string>();
  const aliases: Record<string, string> = {};
  const fallbacks: Array<Record<string, string[]>> = [];
  let maxRetries: number | undefined;

  for (const routing of readyRoutings) {
    if (routing.routingPolicy.mode !== "SINGLE") {
      models.add(routing.publicModelAlias);
      continue;
    }
    const primary = await store.getModelDeployment(routing.routingPolicy.modelDeploymentId).catch(() => null);
    if (!primary) continue;
    models.add(primary.litellmModelName);
    aliases[routing.publicModelAlias] = primary.litellmModelName;
    if (typeof routing.routingPolicy.retries === "number") {
      maxRetries = Math.max(maxRetries ?? 0, routing.routingPolicy.retries);
    }
    if (routing.routingPolicy.fallbackModelDeploymentIds.length > 0) {
      const fbModels: string[] = [];
      for (const fbId of routing.routingPolicy.fallbackModelDeploymentIds) {
        const fb = await store.getModelDeployment(fbId).catch(() => null);
        if (fb) fbModels.push(fb.litellmModelName);
      }
      if (fbModels.length > 0) {
        fallbacks.push({ [primary.litellmModelName]: fbModels });
      }
    }
  }

  if (models.size > 0) {
    const litellm = new LiteLLMClient();
    await litellm.updateInstanceModelRoutings(instance.liteLLMTokenId, {
      models: [...models],
      aliases,
      ...(maxRetries !== undefined || fallbacks.length > 0
        ? {
            routerSettings: {
              ...(maxRetries !== undefined ? { num_retries: maxRetries } : {}),
              ...(fallbacks.length > 0 ? { fallbacks } : {}),
            },
          }
        : {}),
    });
  }

  return selected.publicModelAlias;
}

function conversationNotFound() {
  return new ProblemError(404, "hermes_conversation_not_found", "This Hermes conversation could not be found.");
}

async function requireSuccessfulResponse(response: Response) {
  if (response.ok) return;
  await response.body?.cancel();
  if (response.status === 404) throw conversationNotFound();
  if (response.status === 409 || response.status === 429) {
    throw new ProblemError(response.status, "hermes_chat_busy", "Hermes is busy. Wait a moment and try again.");
  }
  throw hermesChatUnavailable();
}

async function runtimeJson(response: Response): Promise<unknown> {
  await requireSuccessfulResponse(response);
  return response.json().catch(() => { throw hermesChatUnavailable(); });
}

export function hermesTurnStream(body: ReadableStream<Uint8Array>) {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let buffer = "";
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      if (buffer.length > 16 * 1024 * 1024) throw hermesChatUnavailable();
      let boundary = /\r?\n\r?\n/.exec(buffer);
      while (boundary) {
        const frame = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const event = publicTurnEvent(frame);
        if (event) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        boundary = /\r?\n\r?\n/.exec(buffer);
      }
    },
  }));
}

function isVisionImageAttachment(file: { name: string; path: string; mimeType?: string | undefined }): boolean {
  const mime = (file.mimeType ?? "").toLowerCase().trim();
  if (mime === "image/png" || mime === "image/jpeg" || mime === "image/jpg" || mime === "image/gif" || mime === "image/webp") {
    return true;
  }
  return /\.(png|jpe?g|gif|webp)$/i.test(file.path) || /\.(png|jpe?g|gif|webp)$/i.test(file.name);
}

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const item of content) {
      if (typeof item === "string" && item.trim()) {
        parts.push(item.trim());
      } else if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        if (typeof record.text === "string" && record.text.trim()) {
          parts.push(record.text.trim());
        }
      }
    }
    return parts.join("\n").trim();
  }
  return "";
}

function formatTurnMessage(
  message: string,
  mentions?: Array<{ kind: "skill" | "tool"; id: string; label: string }>,
  attachments?: Array<{ name: string; path: string; mimeType?: string | undefined }>,
): string {
  const directives: string[] = [];
  if (mentions?.length) {
    const skillMentions = mentions.filter((m) => m.kind === "skill");
    const toolMentions = mentions.filter((m) => m.kind === "tool");
    if (skillMentions.length) {
      directives.push(`Use skill(s): ${skillMentions.map((m) => `${m.label} (${m.id})`).join(", ")}.`);
    }
    if (toolMentions.length) {
      directives.push(`Prefer tool(s): ${toolMentions.map((m) => m.label).join(", ")}.`);
    }
  }
  if (attachments?.length) {
    directives.push(
      `Attached file(s): ${attachments.map((file) => `${file.name} (${file.path})`).join(", ")}. Inspect them with read_file or tools as needed; if you create output files for the user, save them under /sandbox/workspace/ and include their /sandbox/workspace/... path in your reply.`,
    );
  }
  if (!directives.length) return message;
  return `[${directives.join(" ")}]\n\n${message}`.slice(0, 16_000);
}

function safeToolName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 120) return null;
  return trimmed;
}

function safePreview(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  return normalized.slice(0, 240);
}

function publicTurnEvent(frame: string) {
  const lines = frame.split(/\r?\n/);
  const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
  const data = lines.filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
  switch (event) {
    case "run.started": return { type: "started" };
    case "assistant.delta": {
      const { delta } = JSON.parse(data);
      if (typeof delta === "string") return { type: "delta", text: delta };
      break;
    }
    case "assistant.completed": {
      const { content } = JSON.parse(data);
      if (typeof content === "string") return { type: "final", text: content };
      break;
    }
    case "tool.progress": {
      const parsed = JSON.parse(data);
      const toolName = safeToolName(parsed?.tool_name);
      const delta = typeof parsed?.delta === "string" ? parsed.delta : "";
      if (toolName === "_thinking" && delta) {
        return { type: "thinking", text: delta };
      }
      break;
    }
    case "tool.started": {
      const parsed = data ? JSON.parse(data) : {};
      const tool = safeToolName(parsed?.tool_name);
      if (!tool) return { type: "working" };
      const preview = safePreview(parsed?.preview);
      return { type: "tool_start", tool, ...(preview ? { preview } : {}) };
    }
    case "tool.completed":
    case "tool.failed": {
      const parsed = data ? JSON.parse(data) : {};
      const tool = safeToolName(parsed?.tool_name);
      if (!tool) break;
      const preview = safePreview(parsed?.preview);
      return {
        type: "tool_end",
        tool,
        status: event === "tool.failed" ? "failed" : "completed",
        ...(preview ? { preview } : {}),
      };
    }
    case "approval.request": return { type: "approval_required" };
    case "run.completed": return { type: "complete" };
    case "run.cancelled": return { type: "cancelled" };
    case "error":
    case "run.failed":
    case "run.outcome_unknown": return { type: "error" };
  }
}
