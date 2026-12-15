import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "#server/auth/auth";
import { errorResponse, jsonResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineHandler(async (event) => {
  let actorId: string;
  try { actorId = (await requireAuth(event.req)).user.id; } catch (error) { return unauthorizedResponse(error); }
  try {
    return jsonResponse(await (await getMemoryService(event.req)).retryProvisioning(
      memoryIdFromParams(event.context.params), actorId,
    ));
  } catch (error) {
    return errorResponse(error);
  }
});
