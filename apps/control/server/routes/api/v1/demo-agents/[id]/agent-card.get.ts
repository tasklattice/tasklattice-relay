import { defineHandler } from "nitro";
import { demoAgentCard } from "#server/agent-garden/demo-agent-runtime";
import {
  errorResponse,
  jsonResponse,
} from "#server/http/responses";

export default defineHandler((event) => {
  try {
    const id = decodeURIComponent(event.context.params?.id ?? "");
    return jsonResponse(demoAgentCard(id));
  } catch (error) {
    return errorResponse(error);
  }
});
