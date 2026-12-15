import { defineControlRoute } from "#server/http/control-route";
import { expertAgentDefinitionInputSchema } from "@tali/contracts";
import { ExpertAgentLifecycleService } from "#server/expert-agents/expert-agent-lifecycle-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  const agent = await new ExpertAgentLifecycleService().updateAgent({
    projectId: decodeURIComponent(event.context.params?.projectId ?? ""),
    agentId: decodeURIComponent(event.context.params?.agentId ?? ""),
    actorId,
    definition: expertAgentDefinitionInputSchema.parse(await event.req.json()),
  });
  return jsonResponse(agent);
});
