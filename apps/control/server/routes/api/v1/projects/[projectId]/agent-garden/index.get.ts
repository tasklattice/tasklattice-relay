import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getAgentGardenService } from "#server/services";
import { ownerFilterForCapability } from "#server/infra/authorization/authorization-context";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(
    await (await getAgentGardenService(event.req)).snapshot(
      ownerFilterForCapability(event.req, "CAP_AGENT_REGISTRATION_VIEW"),
    ),
  );
});
