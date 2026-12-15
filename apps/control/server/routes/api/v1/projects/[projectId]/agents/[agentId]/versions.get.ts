import { defineControlRoute } from "#server/http/control-route";
import { ExpertAgentDeveloperService } from "#server/expert-agents/expert-agent-developer-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  const detail = await new ExpertAgentDeveloperService().detail(
    decodeURIComponent(event.context.params?.projectId ?? ""),
    decodeURIComponent(event.context.params?.agentId ?? ""),
    actorId,
  );
  return jsonResponse({ data: detail.versions });
});
