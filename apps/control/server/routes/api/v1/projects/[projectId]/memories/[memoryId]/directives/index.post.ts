import { defineHandler } from "nitro";
import { z } from "zod";
import { requireAuth, unauthorizedResponse } from "../../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../../http/responses";
import { memoryIdFromParams } from "../../../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../../../services";

const createDirectiveSchema = z.object({
  name: z.string().trim().min(1).max(160),
  content: z.string().trim().min(1).max(2_000),
  priority: z.number().int().min(0).max(100).optional(),
  isActive: z.boolean().optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
});

export default defineHandler(async (event) => {
  let session;
  try { session = await requireAuth(event.req); } catch (error) { return unauthorizedResponse(error); }
  try {
    const memoryId = memoryIdFromParams(event.context.params);
    const body = createDirectiveSchema.parse(await event.req.json());
    const service = await getMemoryService(event.req);
    return jsonResponse(await service.createDirective({
      memoryId,
      ...body,
      actorId: session.user.id,
    }), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
});
