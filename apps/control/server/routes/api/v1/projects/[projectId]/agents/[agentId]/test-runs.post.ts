import { defineControlRoute } from "#server/infra/http/control-route";
import { ExpertAgentTestService } from "#server/domains/expert-agents/expert-agent-validation-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  const projectId = decodeURIComponent(event.context.params?.projectId ?? "");
  return jsonResponse(await new ExpertAgentTestService(projectId).runPublishTest({
    agentId: decodeURIComponent(event.context.params?.agentId ?? ""),
    actorId,
  }), { status: 201 });
});
