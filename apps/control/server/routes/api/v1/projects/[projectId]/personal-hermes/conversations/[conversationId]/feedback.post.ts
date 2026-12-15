import { defineHandler } from "nitro";
import { handlePersonalHermesConversationFeedback } from "#server/works/personal-hermes-portal";

export default defineHandler((event) =>
  handlePersonalHermesConversationFeedback(event.req, "submit", event.context.params?.conversationId ?? ""));
