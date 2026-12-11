import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../../http/responses";
import { memoryIdFromParams } from "../../../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../../../services";
import { createDirectiveSchema } from "../../../../../../../../memories/memory-interaction-schemas";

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
