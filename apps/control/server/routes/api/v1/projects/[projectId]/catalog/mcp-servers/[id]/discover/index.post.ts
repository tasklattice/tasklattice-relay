import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import {
  getResourceCatalogService,
  requireProjectRole,
} from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const id = decodeURIComponent(event.context.params?.id ?? "");
  const service = await getResourceCatalogService(event.req);
  return jsonResponse(await service.discoverMcpServer(id));
});
