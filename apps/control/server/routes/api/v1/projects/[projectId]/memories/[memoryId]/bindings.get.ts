import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const memory = await (await getMemoryService(event.req)).getResource(
    memoryIdFromParams(event.context.params),
  );
  return jsonResponse({ items: memory.bindingHistory });
});
