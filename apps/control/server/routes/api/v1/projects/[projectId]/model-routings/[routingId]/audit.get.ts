import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getModelRoutingService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse({ data: await (await getModelRoutingService(event.req)).auditEvents(decodeURIComponent(event.context.params?.routingId ?? "")) });
});
