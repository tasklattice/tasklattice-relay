import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const bindingId = decodeURIComponent(event.context.params?.bindingId ?? "");
  if (!bindingId) throw new Error("A Memory binding ID is required.");
  return jsonResponse(await (await getMemoryService(event.req)).detachBinding(
    memoryIdFromParams(event.context.params), bindingId, actorId,
  ));
});
