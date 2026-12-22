import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const memoryId = memoryIdFromParams(event.context.params);
  const entityId = decodeURIComponent(event.context.params?.entityId ?? "");
  const service = await getMemoryService(event.req);
  return jsonResponse(await service.regenerateEntity(memoryId, entityId));
});
