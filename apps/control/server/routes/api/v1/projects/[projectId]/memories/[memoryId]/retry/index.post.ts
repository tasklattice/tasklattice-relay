import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  return jsonResponse(await (await getMemoryService(event.req)).retryProvisioning(
    memoryIdFromParams(event.context.params), actorId,
  ));
});
