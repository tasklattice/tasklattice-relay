import { defineControlRoute } from "#server/http/control-route";
import { requireAuth } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { ExpertAgentTraceRepository } from "#server/traces/expert-agent-trace-repository";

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
