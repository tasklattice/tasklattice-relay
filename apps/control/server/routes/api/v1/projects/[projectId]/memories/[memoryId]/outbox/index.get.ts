import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams, memoryOutboxQuery } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getMemoryService(event.req)).listOutbox({
    memoryId: memoryIdFromParams(event.context.params),
    ...memoryOutboxQuery(event.req),
  }));
});
