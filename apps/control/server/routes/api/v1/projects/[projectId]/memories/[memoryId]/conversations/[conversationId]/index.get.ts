import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { memoryIdFromParams } from "#server/domains/memories/memory-http";
import { getMemoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const conversationId = decodeURIComponent(event.context.params?.conversationId ?? "");
  if (!conversationId) throw new Error("A Memory Conversation ID is required.");
  return jsonResponse(await (await getMemoryService(event.req)).getConversation(
    memoryIdFromParams(event.context.params), conversationId,
  ));
});
