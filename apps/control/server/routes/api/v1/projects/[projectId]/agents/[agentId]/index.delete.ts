import { defineControlRoute } from "#server/infra/http/control-route";
import { ExpertAgentLifecycleService } from "#server/domains/expert-agents/expert-agent-lifecycle-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  return jsonResponse(await new ExpertAgentLifecycleService().deleteAgent({
    projectId: decodeURIComponent(event.context.params?.projectId ?? ""),
    agentId: decodeURIComponent(event.context.params?.agentId ?? ""),
    actorId,
  }));
});
