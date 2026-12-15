import { defineControlRoute } from "#server/http/control-route";
import { memoryConversationRedactInputSchema } from "@tali/contracts";
import { jsonResponse } from "#server/http/responses";
import { memoryIdFromParams } from "#server/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  const conversationId = decodeURIComponent(
    event.context.params?.conversationId ?? "",
  );
  if (!conversationId) throw new Error("A Memory Conversation ID is required.");
  const input = memoryConversationRedactInputSchema.parse(await event.req.json());
  return jsonResponse(await (await getMemoryService(event.req)).redactConversation({
    actorId,
    conversationId,
    idempotencyKey: input.idempotencyKey,
    memoryId: memoryIdFromParams(event.context.params),
    messageIds: input.messageIds,
    replacement: input.replacement,
  }), { status: 202 });
});
