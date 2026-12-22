import { defineHandler } from "nitro";
import { handlePersonalHermesConversationFeedback } from "#server/domains/works/personal-hermes-portal";

export default defineHandler((event) =>
  handlePersonalHermesConversationFeedback(event.req, "list", event.context.params?.conversationId ?? ""));
