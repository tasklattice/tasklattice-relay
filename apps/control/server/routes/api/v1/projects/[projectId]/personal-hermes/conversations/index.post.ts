import { defineHandler } from "nitro";
import { handlePersonalHermesConversations } from "../../../../../../../works/personal-hermes-conversations";

export default defineHandler((event) => handlePersonalHermesConversations(event.req, "create"));
