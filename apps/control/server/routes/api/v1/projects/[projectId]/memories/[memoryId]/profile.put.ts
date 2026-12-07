import { defineHandler } from "nitro";
import { z } from "zod";
import { requireAuth, unauthorizedResponse } from "../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../http/responses";
import { memoryIdFromParams } from "../../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../../services";

const updateProfileSchema = z.object({
  mission: z.string().max(4_000).optional(),
  disposition: z.object({
    skepticism: z.number().int().min(1).max(5),
    literalism: z.number().int().min(1).max(5),
    empathy: z.number().int().min(1).max(5),
  }).optional(),
});

export default defineHandler(async (event) => {
  let session;
  try { session = await requireAuth(event.req); } catch (error) { return unauthorizedResponse(error); }
  try {
    const memoryId = memoryIdFromParams(event.context.params);
    const body = updateProfileSchema.parse(await event.req.json());
    const service = await getMemoryService(event.req);
    return jsonResponse(await service.updateCognitiveProfile({
      memoryId,
      ...body,
      actorId: session.user.id,
    }));
  } catch (error) {
    return errorResponse(error);
  }
});
