import { defineControlRoute } from "#server/http/control-route";
import { noContentResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const outboxId = decodeURIComponent(event.context.params?.outboxId ?? "");
  if (!outboxId) throw new Error("A Memory outbox event ID is required.");
  const service = await getMemoryService(event.req);
  const memoryId = memoryIdFromParams(event.context.params);
  await service.consumeOperationBudget({
    action: "outbox_replay",
    actorId,
    limit: 10,
    memoryId,
    windowMs: 60_000,
  });
  await service.replayOutbox(
    memoryId, outboxId, actorId,
  );
  return noContentResponse();
});
