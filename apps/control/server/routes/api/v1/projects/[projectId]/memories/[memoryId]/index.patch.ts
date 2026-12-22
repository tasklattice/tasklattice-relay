import { defineControlRoute } from "#server/infra/http/control-route";
import { memoryRenameInputSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const input = memoryRenameInputSchema.parse(await event.req.json());
  return jsonResponse(await (await getMemoryService(event.req)).rename(
    memoryIdFromParams(event.context.params),
    input.displayName,
    actorId,
  ));
});
