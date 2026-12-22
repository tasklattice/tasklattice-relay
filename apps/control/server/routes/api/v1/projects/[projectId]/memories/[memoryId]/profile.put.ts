import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";
import { updateProfileSchema } from "#server/domains/memories/memory-interaction-schemas";

export default defineControlRoute(async ({ event, auth: session }) => {
  const memoryId = memoryIdFromParams(event.context.params);
  const body = updateProfileSchema.parse(await event.req.json());
  const service = await getMemoryService(event.req);
  return jsonResponse(await service.updateCognitiveProfile({
    memoryId,
    ...body,
    actorId: session.user.id,
  }));
});
