import { defineControlRoute } from "#server/http/control-route";
import { ExpertAgentLifecycleService } from "#server/expert-agents/expert-agent-lifecycle-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  return jsonResponse(await new ExpertAgentLifecycleService().deleteAgent({
    projectId: decodeURIComponent(event.context.params?.projectId ?? ""),
    agentId: decodeURIComponent(event.context.params?.agentId ?? ""),
    actorId,
  }));
});
