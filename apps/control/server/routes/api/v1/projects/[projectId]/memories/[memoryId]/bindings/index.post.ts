import { memoryBindingCreateInputSchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "#server/auth/auth";
import { errorResponse, jsonResponse } from "#server/http/responses";
import { assertDurableMemoryAvailableForProject } from "#server/memories/durable-memory-feature";
import { memoryIdFromParams, requiredIdempotencyKey } from "#server/memories/memory-http";
import { getMemoryService, getProjectStore } from "#server/services";

export default defineHandler(async (event) => {
  let actorId: string;
  try { actorId = (await requireAuth(event.req)).user.id; } catch (error) { return unauthorizedResponse(error); }
  try {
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
  } catch (error) {
    return errorResponse(error);
  }
});
