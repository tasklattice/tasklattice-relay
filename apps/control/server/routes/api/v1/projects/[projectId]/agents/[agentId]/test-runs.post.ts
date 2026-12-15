import { defineControlRoute } from "#server/http/control-route";
import { ExpertAgentTestService } from "#server/expert-agents/expert-agent-validation-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  const projectId = decodeURIComponent(event.context.params?.projectId ?? "");
  return jsonResponse(await new ExpertAgentTestService(projectId).runPublishTest({
    agentId: decodeURIComponent(event.context.params?.agentId ?? ""),
    actorId,
  }), { status: 201 });
});
