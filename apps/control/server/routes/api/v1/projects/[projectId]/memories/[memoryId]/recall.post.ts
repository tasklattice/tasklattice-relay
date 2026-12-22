import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";
import { recallSchema } from "#server/domains/memories/memory-interaction-schemas";

export default defineControlRoute(async ({ event }) => {
  const memoryId = memoryIdFromParams(event.context.params);
  const body = recallSchema.parse(await event.req.json());
  const service = await getMemoryService(event.req);
  return jsonResponse(await service.recallInteractive({ memoryId, ...body }));
});
