import { defineControlRoute } from "#server/infra/http/control-route";
import { expertAgentDraftTryInputSchema } from "@tali/contracts";
import { ExpertAgentDraftTryService } from "#server/domains/expert-agents/expert-agent-draft-try-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  return jsonResponse(await new ExpertAgentDraftTryService().run({
    actorId,
    projectId: decodeURIComponent(event.context.params?.projectId ?? ""),
    value: expertAgentDraftTryInputSchema.parse(await event.req.json()),
  }));
});
