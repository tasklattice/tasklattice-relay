import { defineControlRoute } from "#server/infra/http/control-route";
import { memoryDeleteInputSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const memoryId = memoryIdFromParams(event.context.params);
  const input = memoryDeleteInputSchema.parse(await event.req.json());
  const service = await getMemoryService(event.req);
  const current = await service.getResource(memoryId);
  if (input.confirmation !== current.displayName) {
    throw new Error("The Memory name confirmation does not match.");
  }
  await service.consumeOperationBudget({
    action: "delete",
    actorId,
    limit: 3,
    memoryId,
    windowMs: 15 * 60_000,
  });
  const deleted = await service.delete(memoryId, actorId);
  return jsonResponse({ id: deleted.id, status: deleted.status });
});
