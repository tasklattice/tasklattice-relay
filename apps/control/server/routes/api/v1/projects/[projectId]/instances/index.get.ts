import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getInstanceService } from "#server/services";
import { ownerFilterForCapability } from "#server/authorization/authorization-context";
import { instanceConfigurationView } from "#server/instances/instance-http-view";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse({
    data: (await (await getInstanceService(event.req)).list(
      ownerFilterForCapability(event.req, "CAP_AGENT_INSTANCE_CONFIG_VIEW"),
    )).map(instanceConfigurationView),
  });
});
