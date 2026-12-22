import { defineControlRoute } from "#server/infra/http/control-route";
import { z } from "zod";
import { ExpertAgentContractDraftService } from "#server/domains/expert-agents/expert-agent-contract-draft-service";
import { jsonResponse } from "#server/infra/http/responses";

const schema = z.object({ intention: z.string().trim().min(20).max(12_000) }).strict();

export default defineControlRoute(async ({ event, actorId }) => {
  const { intention } = schema.parse(await event.req.json());
  return jsonResponse(await new ExpertAgentContractDraftService().draft({
    actorId,
    projectId: decodeURIComponent(event.context.params?.projectId ?? ""),
    intention,
  }));
});
