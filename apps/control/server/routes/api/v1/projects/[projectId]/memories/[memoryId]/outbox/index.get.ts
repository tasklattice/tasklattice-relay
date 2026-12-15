import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { memoryIdFromParams, memoryOutboxQuery } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getMemoryService(event.req)).listOutbox({
    memoryId: memoryIdFromParams(event.context.params),
    ...memoryOutboxQuery(event.req),
  }));
});
