import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";
import { reflectSchema } from "#server/memories/memory-interaction-schemas";

export default defineControlRoute(async ({ event }) => {
  const memoryId = memoryIdFromParams(event.context.params);
  const body = reflectSchema.parse(await event.req.json());
  const service = await getMemoryService(event.req);
  return jsonResponse(await service.reflect({ memoryId, ...body }));
});
