import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { memoryIdFromParams, memoryItemQuery } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getMemoryService(event.req)).listConversations({
    memoryId: memoryIdFromParams(event.context.params),
    ...memoryItemQuery(event.req),
  }));
});
