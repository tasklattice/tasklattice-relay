import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { parseCostQuery } from "#server/providers/cost-request";
import { getCostService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getCostService(event.req)).dataQuality(parseCostQuery(event.req)));
});
