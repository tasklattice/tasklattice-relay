import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getModelRoutingService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  return jsonResponse(await (await getModelRoutingService(event.req)).refresh(
    decodeURIComponent(event.context.params?.routingId ?? ""),
  ));
});
