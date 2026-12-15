import { defineControlRoute } from "#server/http/control-route";
import { ownerFilterForCapability } from "#server/authorization/authorization-context";
import { jsonResponse } from "#server/http/responses";
import { getRuntimeInventoryService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const service = await getRuntimeInventoryService(event.req);
  return jsonResponse(await service.list(
    ownerFilterForCapability(
      event.req,
      "CAP_AGENT_INSTANCE_CONFIG_VIEW",
    ),
  ));
});
