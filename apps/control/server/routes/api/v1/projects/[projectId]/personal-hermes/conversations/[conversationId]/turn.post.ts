import { defineHandler } from "nitro";
import { handlePersonalHermesConversations } from "#server/domains/works/personal-hermes-conversations";

export default defineHandler((event) => handlePersonalHermesConversations(event.req, "turn", event.context.params?.conversationId));
