import { memoryCreateInputSchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "#server/auth/auth";
import { errorResponse, jsonResponse } from "#server/http/responses";
import { assertDurableMemoryAvailableForProject } from "#server/memories/durable-memory-feature";
import { requiredIdempotencyKey } from "#server/memories/memory-http";
import { getMemoryService, getProjectStore } from "#server/services";

export default defineHandler(async (event) => {
  let actorId: string;
  try { actorId = (await requireAuth(event.req)).user.id; } catch (error) { return unauthorizedResponse(error); }
  try {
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
  } catch (error) {
    return errorResponse(error);
  }
});
