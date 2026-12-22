import { defineControlRoute } from "#server/infra/http/control-route";
import { instanceParamsSchema } from "#server/infra/api-contracts/schemas";
import { a2aInstanceRuntimeLogView, instanceRuntimeLogView } from "#server/domains/instances/instance-http-view";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getAgentInstanceDetailService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const { instanceId } = instanceParamsSchema.parse(event.context.params);
  const detail = await (await getAgentInstanceDetailService(event.req)).get(instanceId);
  const logs = detail?.kind === "SUPERVISOR"
    ? instanceRuntimeLogView(detail.instance)
    : detail?.kind === "A2A"
      ? a2aInstanceRuntimeLogView(detail.instance)
      : detail?.kind === "PROJECT_AGENT"
        ? a2aInstanceRuntimeLogView(detail.instance)
      : undefined;
  return logs
    ? jsonResponse(logs, {
        headers: { "cache-control": "no-store" },
      })
    : problemResponse(404, "Instance not found.");
});
