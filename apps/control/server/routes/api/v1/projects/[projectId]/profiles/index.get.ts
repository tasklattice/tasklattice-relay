import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const service = await getResourceCatalogService(event.req);
  const profiles = await service.listProfiles();
  return jsonResponse({ data: profiles }, { status: 200 });
});
