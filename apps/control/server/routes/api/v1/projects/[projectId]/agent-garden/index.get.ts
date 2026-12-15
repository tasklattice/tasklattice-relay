import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getAgentGardenService } from "#server/services";
import { ownerFilterForCapability } from "#server/authorization/authorization-context";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(
    await (await getAgentGardenService(event.req)).snapshot(
      ownerFilterForCapability(event.req, "CAP_AGENT_REGISTRATION_VIEW"),
    ),
  );
});
