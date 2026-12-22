import { defineControlRoute } from "#server/infra/http/control-route";
import { memoryExperienceUpdateInputSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const itemId = decodeURIComponent(event.context.params?.itemId ?? "");
  if (!itemId) throw new Error("A Memory item ID is required.");
  return jsonResponse(await (await getMemoryService(event.req)).updateExperience({
    actorId,
    itemId,
    memoryId: memoryIdFromParams(event.context.params),
    update: memoryExperienceUpdateInputSchema.parse(await event.req.json()),
  }));
});
