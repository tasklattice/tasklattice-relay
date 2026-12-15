import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, auth: session }) => {
  const memoryId = memoryIdFromParams(event.context.params);
  const mentalModelId = decodeURIComponent(event.context.params?.mentalModelId ?? "");
  const service = await getMemoryService(event.req);
  return jsonResponse(await service.refreshMentalModel({
    memoryId,
    mentalModelId,
    actorId: session.user.id,
  }));
});
