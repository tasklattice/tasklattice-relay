import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const memoryId = memoryIdFromParams(event.context.params);
  const directiveId = decodeURIComponent(event.context.params?.directiveId ?? "");
  const service = await getMemoryService(event.req);
  await service.deleteDirective(memoryId, directiveId);
  return jsonResponse({ deleted: true });
});
