import { defineControlRoute } from "#server/infra/http/control-route";
import { instanceParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getAgentInstanceDetailService } from "#server/services";
import { a2aInstanceConfigurationView, agentServiceInstanceConfigurationView, instanceConfigurationView } from "#server/domains/instances/instance-http-view";

export default defineControlRoute(async ({ event }) => {
  const { instanceId } = instanceParamsSchema.parse(event.context.params);
  const detail = await (
    await getAgentInstanceDetailService(event.req)
  ).get(instanceId);
  const response = detail?.kind === "SUPERVISOR"
    ? { ...detail, instance: instanceConfigurationView(detail.instance) }
    : detail?.kind === "A2A"
      ? { ...detail, instance: a2aInstanceConfigurationView(detail.instance) }
      : detail?.kind === "PROJECT_AGENT"
        ? {
            ...detail,
            instance: agentServiceInstanceConfigurationView(detail.instance),
          }
      : detail;
  return response
    ? jsonResponse(response)
    : problemResponse(404, "Instance not found.");
});
