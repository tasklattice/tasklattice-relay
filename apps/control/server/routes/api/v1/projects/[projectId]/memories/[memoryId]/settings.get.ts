import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const memoryId = memoryIdFromParams(event.context.params);
  const service = await getMemoryService(event.req);
  const [memory, provider] = await Promise.all([
    service.getResource(memoryId),
    service.providerSettings(memoryId),
  ]);
  return jsonResponse({ memory, provider });
});
