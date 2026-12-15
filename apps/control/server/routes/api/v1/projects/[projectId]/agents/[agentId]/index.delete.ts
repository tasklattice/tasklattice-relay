import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "#server/auth/auth";
import { ExpertAgentLifecycleService } from "#server/expert-agents/expert-agent-lifecycle-service";
import { errorResponse, jsonResponse } from "#server/http/responses";

export default defineHandler(async (event) => {
  let actorId: string;
  try { actorId = (await requireAuth(event.req)).user.id; } catch (error) { return unauthorizedResponse(error); }
  try {
    return jsonResponse(await new ExpertAgentLifecycleService().deleteAgent({
      projectId: decodeURIComponent(event.context.params?.projectId ?? ""),
      agentId: decodeURIComponent(event.context.params?.agentId ?? ""),
      actorId,
    }));
  } catch (error) { return errorResponse(error); }
});
