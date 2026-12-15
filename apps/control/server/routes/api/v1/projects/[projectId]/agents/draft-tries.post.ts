import { defineControlRoute } from "#server/http/control-route";
import { expertAgentDraftTryInputSchema } from "@tali/contracts";
import { ExpertAgentDraftTryService } from "#server/expert-agents/expert-agent-draft-try-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, actorId }) => {
  return jsonResponse(await new ExpertAgentDraftTryService().run({
    actorId,
    projectId: decodeURIComponent(event.context.params?.projectId ?? ""),
    value: expertAgentDraftTryInputSchema.parse(await event.req.json()),
  }));
});
