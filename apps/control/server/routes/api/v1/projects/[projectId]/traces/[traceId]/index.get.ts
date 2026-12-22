import { defineControlRoute } from "#server/infra/http/control-route";
import { requireAuth } from "#server/infra/auth/auth";
import { traceParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { ExpertAgentTraceRepository } from "#server/domains/traces/expert-agent-trace-repository";

export default defineControlRoute(async ({ event }) => {
  const auth = await requireAuth(event.req);
  const { traceId } = traceParamsSchema.parse(event.context.params);
  const repository = new ExpertAgentTraceRepository(
    decodeURIComponent(event.context.params?.projectId ?? ""),
    auth.user.id,
    undefined,
    false,
  );
  const trace = await repository.getById(traceId);
  return trace
    ? jsonResponse(trace)
    : problemResponse(404, "Trace not found.");
});
