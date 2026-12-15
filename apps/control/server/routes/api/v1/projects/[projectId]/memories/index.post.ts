import { defineControlRoute } from "#server/http/control-route";
import { memoryCreateInputSchema } from "@tali/contracts";
import { jsonResponse } from "#server/http/responses";
import { assertDurableMemoryAvailableForProject } from "#server/memories/durable-memory-feature";
import { requiredIdempotencyKey } from "#server/memories/memory-http";
import { getMemoryService, getProjectStore } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const input = memoryCreateInputSchema.parse(await event.req.json());
  const store = await getProjectStore(event.req);
  await assertDurableMemoryAvailableForProject(store.projectId, store);
  const service = await getMemoryService(event.req);
  const memory = await service.provision({
    actorId,
    displayName: input.displayName,
    idempotencyKey: `memory-api:${requiredIdempotencyKey(event.req)}`,
    ...(input.retentionPolicy ? { retentionPolicy: input.retentionPolicy } : {}),
  });
  return jsonResponse(await service.getResource(memory.id), { status: 201 });
});
