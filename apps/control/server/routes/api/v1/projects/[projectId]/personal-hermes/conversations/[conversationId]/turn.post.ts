import { defineHandler } from "nitro";
import { handlePersonalHermesConversations } from "#server/works/personal-hermes-conversations";

export default defineHandler((event) => handlePersonalHermesConversations(event.req, "turn", event.context.params?.conversationId));
