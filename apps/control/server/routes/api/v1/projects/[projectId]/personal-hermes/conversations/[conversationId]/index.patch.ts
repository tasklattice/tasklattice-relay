import { defineHandler } from "nitro";
import { handlePersonalHermesConversationAction } from "#server/domains/works/personal-hermes-portal";

export default defineHandler((event) =>
  handlePersonalHermesConversationAction(event.req, "rename", event.context.params?.conversationId ?? ""));
