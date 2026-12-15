import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "#server/auth/auth";
import { ExpertAgentDeveloperService } from "#server/expert-agents/expert-agent-developer-service";
import { errorResponse, jsonResponse } from "#server/http/responses";

export default defineHandler(async (event) => {
  let actorId: string;
  try { actorId = (await requireAuth(event.req)).user.id; } catch (error) { return unauthorizedResponse(error); }
  try {
    return jsonResponse({ data: await new ExpertAgentDeveloperService().availableResources(
      decodeURIComponent(event.context.params?.projectId ?? ""),
      decodeURIComponent(event.context.params?.agentId ?? ""),
      actorId,
    ) });
  } catch (error) { return errorResponse(error); }
});
