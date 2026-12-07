import { defineHandler } from "nitro";
import { z } from "zod";
import { requireAuth, unauthorizedResponse } from "../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../http/responses";
import { memoryIdFromParams } from "../../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../../services";

const recallSchema = z.object({
  query: z.string().trim().min(1).max(4_000),
  maxItems: z.number().int().min(1).max(30).optional(),
  budget: z.enum(["low", "mid", "high"]).optional(),
  types: z.array(z.enum(["fact", "experience", "insight"])).optional(),
});

export default defineHandler(async (event) => {
  try { await requireAuth(event.req); } catch (error) { return unauthorizedResponse(error); }
  try {
    const memoryId = memoryIdFromParams(event.context.params);
    const body = recallSchema.parse(await event.req.json());
    const service = await getMemoryService(event.req);
    return jsonResponse(await service.recallInteractive({ memoryId, ...body }));
  } catch (error) {
    return errorResponse(error);
  }
});
