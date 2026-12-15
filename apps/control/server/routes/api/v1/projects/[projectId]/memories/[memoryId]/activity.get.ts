import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse({ items: await (await getMemoryService(event.req)).listActivity(
    memoryIdFromParams(event.context.params),
  ) });
});
