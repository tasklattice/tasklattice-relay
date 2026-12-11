import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../http/responses";
import { memoryIdFromParams } from "../../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../../services";
import { reflectSchema } from "../../../../../../../memories/memory-interaction-schemas";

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
