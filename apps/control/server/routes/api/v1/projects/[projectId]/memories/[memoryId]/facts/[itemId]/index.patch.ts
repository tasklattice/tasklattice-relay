import { defineControlRoute } from "#server/infra/http/control-route";
import { memoryFactUpdateInputSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const itemId = decodeURIComponent(event.context.params?.itemId ?? "");
  if (!itemId) throw new Error("A Memory item ID is required.");
  return jsonResponse(await (await getMemoryService(event.req)).updateFact({
    actorId,
    itemId,
    memoryId: memoryIdFromParams(event.context.params),
    update: memoryFactUpdateInputSchema.parse(await event.req.json()),
  }));
});
