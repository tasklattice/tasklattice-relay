import { defineHandler } from "nitro";
import { handlePersonalHermesConversationAction } from "../../../../../../../../works/personal-hermes-portal";

export default defineHandler((event) =>
  handlePersonalHermesConversationAction(event.req, "rename", event.context.params?.conversationId ?? ""));
