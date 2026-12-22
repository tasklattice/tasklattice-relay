import { defineControlRoute } from "#server/infra/http/control-route";
import { requireAuth } from "#server/infra/auth/auth";
import { jsonResponse } from "#server/infra/http/responses";
import { ExpertAgentTraceRepository } from "#server/domains/traces/expert-agent-trace-repository";

export default defineControlRoute(async ({ event }) => {
  const auth = await requireAuth(event.req);
  const projectId = decodeURIComponent(event.context.params?.projectId ?? "");
  const repository = new ExpertAgentTraceRepository(
    projectId,
    auth.user.id,
    undefined,
    false,
  );
  return jsonResponse({ data: await repository.list(), source: "otel" });
});
