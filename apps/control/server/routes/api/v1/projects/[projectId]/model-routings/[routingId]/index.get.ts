import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getModelRoutingService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const routing = await (await getModelRoutingService(event.req)).get(decodeURIComponent(event.context.params?.routingId ?? ""));
  return routing ? jsonResponse(routing) : problemResponse(404, "Model routing not found.");
});
