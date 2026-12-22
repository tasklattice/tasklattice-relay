import { defineControlRoute } from "#server/infra/http/control-route";
import { ExpertAgentDeveloperService } from "#server/domains/expert-agents/expert-agent-developer-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  return jsonResponse({ data: await new ExpertAgentDeveloperService().availableResources(
    decodeURIComponent(event.context.params?.projectId ?? ""),
    decodeURIComponent(event.context.params?.agentId ?? ""),
    actorId,
  ) });
});
