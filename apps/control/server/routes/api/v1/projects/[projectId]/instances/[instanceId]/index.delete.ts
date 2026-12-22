import { defineControlRoute } from "#server/infra/http/control-route";
import { ResourceOperationService } from "#server/domains/projects/resource-operation-service";
import { instanceParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getAgentGardenService, getInstanceService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const { instanceId: id } = instanceParamsSchema.parse(event.context.params);
  const service = await getInstanceService(event.req);
  const instance = await service.get(id);
  const retainedMemory = instance?.durableMemoryId
    ? await service.memories.getResource(instance.durableMemoryId).then((memory) => ({
        id: memory.id,
        displayName: memory.displayName,
        status: memory.status,
      })).catch(() => null)
    : null;
  const destroyed = await service.destroy(id);
  if (!destroyed) {
    const garden = await getAgentGardenService(event.req);
    const accepted = await new ResourceOperationService().enqueue(garden.store.projectId, actorId, "removeInstance", { id });
    return jsonResponse(accepted, { status: 202, headers: { location: accepted.statusUrl } });
  }
  return destroyed
    ? jsonResponse(
        { id, status: "DESTROYING", accepted: true, retainedMemory },
        { status: 202 },
      )
    : problemResponse(404, "Instance not found.");
});
