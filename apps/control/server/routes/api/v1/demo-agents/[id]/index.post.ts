import { defineHandler } from "nitro";
import { runDemoAgentMessage } from "#server/agent-garden/demo-agent-runtime";
import {
  errorResponse,
  jsonResponse,
} from "#server/http/responses";

export default defineHandler(async (event) => {
  try {
    const id = decodeURIComponent(event.context.params?.id ?? "");
    return jsonResponse(
      await runDemoAgentMessage(id, await event.req.json()),
    );
  } catch (error) {
    return errorResponse(error);
  }
});
