import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import {
  parseCostQuery,
  parseGroupBy,
  parseLimit,
  parseTrendGranularity,
} from "#server/providers/cost-request";
import { getCostService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getCostService(event.req)).trend(
    parseCostQuery(event.req),
    parseGroupBy(event.req),
    parseTrendGranularity(event.req),
    parseLimit(event.req, "top_n", 5, 20),
  ));
});
