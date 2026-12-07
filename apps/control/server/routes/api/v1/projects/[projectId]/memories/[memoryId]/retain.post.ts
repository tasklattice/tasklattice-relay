import { defineHandler } from "nitro";
import { z } from "zod";
import { requireAuth, unauthorizedResponse } from "../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../http/responses";
import { memoryIdFromParams } from "../../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../../services";

const retainSchema = z.object({
  content: z.string().trim().min(1).max(32_000),
  context: z.string().trim().max(500).optional(),
  documentId: z.string().trim().max(200).optional(),
  timestamp: z.string().trim().max(64).optional(),
  tags: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
  async: z.boolean().optional(),
});

export default defineHandler(async (event) => {
  let session;
  try { session = await requireAuth(event.req); } catch (error) { return unauthorizedResponse(error); }
  try {
    const memoryId = memoryIdFromParams(event.context.params);
    const body = retainSchema.parse(await event.req.json());
    const service = await getMemoryService(event.req);
    return jsonResponse(await service.retainContent({
      memoryId,
      ...body,
      actorId: session.user.id,
    }), { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
});
