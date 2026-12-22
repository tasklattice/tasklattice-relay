import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getModelRoutingService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const consumers = await (await getModelRoutingService(event.req)).consumers(decodeURIComponent(event.context.params?.routingId ?? ""));
  return jsonResponse({ data: consumers.map(({ liteLLMTokenId: _secretIdentifier, ...consumer }) => consumer) });
});
