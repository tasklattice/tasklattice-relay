import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const memoryId = memoryIdFromParams(event.context.params);
  const service = await getMemoryService(event.req);
  const [memory, recentActivity, learned, mentalModels, entities, profile] = await Promise.all([
    service.getResource(memoryId),
    service.listActivity(memoryId, 20),
    service.listInsights({ memoryId, limit: 5, status: "active" }),
    service.listMentalModels(memoryId).catch(() => []),
    service.listEntities({ memoryId, limit: 12 }).catch(() => ({ items: [], total: 0 })),
    service.getCognitiveProfile(memoryId).catch(() => null),
  ]);
  return jsonResponse({
    memory,
    recentActivity,
    learnedInsights: learned.items,
    mentalModels,
    entities: entities.items,
    entitiesTotal: entities.total,
    profile,
  });
});
