import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams, memoryItemQuery } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getMemoryService(event.req)).listConversations({
    memoryId: memoryIdFromParams(event.context.params),
    ...memoryItemQuery(event.req),
  }));
});
