import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../http/responses";
import { memoryIdFromParams } from "../../../../../../../memories/memory-http";
import { getMemoryService } from "../../../../../../../services";

export default defineHandler(async (event) => {
  try { await requireAuth(event.req); } catch (error) { return unauthorizedResponse(error); }
  try {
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
  } catch (error) {
    return errorResponse(error);
  }
});
