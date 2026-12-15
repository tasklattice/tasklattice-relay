import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const bindingId = decodeURIComponent(event.context.params?.bindingId ?? "");
  if (!bindingId) throw new Error("A Memory binding ID is required.");
  return jsonResponse(await (await getMemoryService(event.req)).detachBinding(
    memoryIdFromParams(event.context.params), bindingId, actorId,
  ));
});
