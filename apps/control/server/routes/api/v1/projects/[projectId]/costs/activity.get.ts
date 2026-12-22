import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import {
  parseActivityGranularity,
  parseCostQuery,
  parseGroupBy,
} from "#server/domains/providers/cost-request";
import { getCostService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getCostService(event.req)).activity(
    parseCostQuery(event.req),
    parseGroupBy(event.req),
    parseActivityGranularity(event.req),
  ));
});
