import { defineControlRoute } from "#server/http/control-route";
import { expertAgentTryInputSchema } from "@tali/contracts";
import { ExpertAgentTestService } from "#server/expert-agents/expert-agent-validation-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  const projectId = decodeURIComponent(event.context.params?.projectId ?? "");
  const { message } = expertAgentTryInputSchema.parse(await event.req.json());
  return jsonResponse(await new ExpertAgentTestService(projectId).runDeveloperTry({
    agentId: decodeURIComponent(event.context.params?.agentId ?? ""),
    actorId,
    message,
  }));
});
