import { defineControlRoute } from "#server/infra/http/control-route";
import { memoryBindingCreateInputSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { assertDurableMemoryAvailableForProject } from "#server/domains/memories/durable-memory-feature";
import { memoryIdFromParams, requiredIdempotencyKey } from "#server/domains/memories/memory-http";
import { getMemoryService, getProjectStore } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const input = memoryBindingCreateInputSchema.parse(await event.req.json());
  const store = await getProjectStore(event.req);
  await assertDurableMemoryAvailableForProject(store.projectId, store);
  return jsonResponse(await (await getMemoryService(event.req)).attachExisting({
    actorId,
    idempotencyKey: requiredIdempotencyKey(event.req),
    instanceId: input.instanceId,
    memoryId: memoryIdFromParams(event.context.params),
    runtimeType: input.runtimeType,
  }), { status: 201 });
});
