import { defineControlRoute } from "#server/http/control-route";
import { z } from "zod";
import { ExpertAgentContractDraftService } from "#server/expert-agents/expert-agent-contract-draft-service";
import { jsonResponse } from "#server/http/responses";

const schema = z.object({ intention: z.string().trim().min(20).max(12_000) }).strict();

export default defineControlRoute(async ({ event, actorId }) => {
  const { intention } = schema.parse(await event.req.json());
  return jsonResponse(await new ExpertAgentContractDraftService().draft({
    actorId,
    projectId: decodeURIComponent(event.context.params?.projectId ?? ""),
    intention,
  }));
});
