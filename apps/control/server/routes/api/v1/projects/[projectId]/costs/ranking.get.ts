import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { parseCostQuery, parseGroupBy, parseLimit } from "#server/domains/providers/cost-request";
import { getCostService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getCostService(event.req)).ranking(
    parseCostQuery(event.req),
    parseGroupBy(event.req),
    parseLimit(event.req, "limit", 5, 100),
  ));
});
