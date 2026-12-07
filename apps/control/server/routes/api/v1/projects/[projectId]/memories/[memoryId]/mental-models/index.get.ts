import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../../http/responses";
import { memoryIdFromParams } from "../../../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../../../services";

export default defineHandler(async (event) => {
  try { await requireAuth(event.req); } catch (error) { return unauthorizedResponse(error); }
  try {
    const memoryId = memoryIdFromParams(event.context.params);
    const service = await getMemoryService(event.req);
    return jsonResponse({ items: await service.listMentalModels(memoryId) });
  } catch (error) {
    return errorResponse(error);
  }
});
