import { defineHandler } from "nitro";
import { z } from "zod";
import { requireAuth, unauthorizedResponse } from "../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../http/responses";
import { memoryIdFromParams } from "../../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../../services";

const reflectSchema = z.object({
  query: z.string().trim().min(1).max(4_000),
  budget: z.enum(["low", "mid", "high"]).optional(),
  context: z.string().trim().max(2_000).optional(),
  maxTokens: z.number().int().min(128).max(8_192).optional(),
});

export default defineHandler(async (event) => {
  try { await requireAuth(event.req); } catch (error) { return unauthorizedResponse(error); }
  try {
    const memoryId = memoryIdFromParams(event.context.params);
    const body = reflectSchema.parse(await event.req.json());
    const service = await getMemoryService(event.req);
    return jsonResponse(await service.reflect({ memoryId, ...body }));
  } catch (error) {
    return errorResponse(error);
  }
});
