import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "#server/auth/auth";
import { errorResponse, jsonResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineHandler(async (event) => {
  let actorId: string;
  try { actorId = (await requireAuth(event.req)).user.id; } catch (error) { return unauthorizedResponse(error); }
  try {
    const bindingId = decodeURIComponent(event.context.params?.bindingId ?? "");
    if (!bindingId) throw new Error("A Memory binding ID is required.");
    return jsonResponse(await (await getMemoryService(event.req)).detachBinding(
      memoryIdFromParams(event.context.params), bindingId, actorId,
    ));
  } catch (error) {
    return errorResponse(error);
  }
});
