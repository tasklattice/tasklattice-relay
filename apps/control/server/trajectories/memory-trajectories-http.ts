import { z } from "zod";
import { requireAuth, unauthorizedResponse } from "../auth/auth";
import { errorResponse, jsonResponse } from "../http/responses";
import { memoryIdFromParams } from "../memories/memory-http";
import { ProjectService } from "../projects/project-service";
import { getMemoryService } from "../services";
import {
  AgentTrajectoryService,
  type TrajectoryCurationStatus,
  type TrajectoryFeedbackRating,
} from "./trajectory-service";

const noStore = { "cache-control": "no-store" };

const curateSchema = z.object({
  curationStatus: z.enum(["pending", "approved", "excluded"]).optional(),
  curatedNote: z.string().trim().max(1000).nullable().optional(),
  redact: z.boolean().optional(),
}).strict();

const exportSchema = z.object({
  format: z.enum(["atif-jsonl", "dpo-pairs"]).default("atif-jsonl"),
  includePending: z.boolean().optional(),
}).strict();

export async function handleMemoryTrajectories(
  request: Request,
  operation: "list" | "curate" | "delete" | "export",
  params: Record<string, string | undefined> | undefined,
) {
  let session;
  try {
    session = await requireAuth(request);
  } catch (error) {
    return unauthorizedResponse(error);
  }

  try {
    const memoryId = memoryIdFromParams(params);
    const { projectId } = await new ProjectService().resolve(request);
    const memoryService = await getMemoryService(request);
    const memory = await memoryService.getResource(memoryId);
    const boundInstanceId = memory.activeBinding?.instanceId ?? null;
    const service = new AgentTrajectoryService();

    if (operation === "list") {
      const url = new URL(request.url);
      const rawStatus = url.searchParams.get("status");
      const rawRating = url.searchParams.get("rating");
      const curationStatus: TrajectoryCurationStatus | undefined =
        rawStatus === "pending" || rawStatus === "approved" || rawStatus === "excluded"
          ? rawStatus
          : undefined;
      const rating: TrajectoryFeedbackRating | undefined =
        rawRating === "up" || rawRating === "down" ? rawRating : undefined;
      const data = await service.listForMemory(projectId, memory.id, {
        instanceId: boundInstanceId,
        curationStatus,
        rating,
      });
      return jsonResponse(data, { headers: noStore });
    }

    if (operation === "export") {
      const body = exportSchema.parse(await request.json().catch(() => ({})));
      const exported = await service.exportAtif(projectId, memory.id, {
        instanceId: boundInstanceId,
        format: body.format,
        includePending: body.includePending,
      });
      return new Response(exported.body, {
        status: 200,
        headers: {
          ...noStore,
          "content-type": exported.contentType,
          "content-disposition": `attachment; filename="${exported.filename}"`,
          "x-trajectory-count": String(exported.count),
          "x-content-type-options": "nosniff",
        },
      });
    }

    const trajectoryId = decodeURIComponent(params?.trajectoryId ?? "").trim();
    if (!trajectoryId) {
      return jsonResponse({ error: "Trajectory ID is required." }, { status: 400 });
    }

    if (operation === "delete") {
      await service.deleteTrajectory(projectId, memory.id, trajectoryId, boundInstanceId);
      return jsonResponse({ id: trajectoryId, deleted: true }, { headers: noStore });
    }

    const patch = curateSchema.parse(await request.json().catch(() => null));
    const updated = await service.curate(projectId, memory.id, trajectoryId, {
      ...patch,
      actorId: session.user.id,
      instanceId: boundInstanceId,
    });
    return jsonResponse(updated, { headers: noStore });
  } catch (error) {
    return error instanceof Response ? error : errorResponse(error);
  }
}
