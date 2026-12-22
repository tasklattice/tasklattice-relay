import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getModelRoutingService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  await (await getModelRoutingService(event.req)).delete(decodeURIComponent(event.context.params?.routingId ?? ""));
  return jsonResponse({ message: "Routing deleted." });
});
