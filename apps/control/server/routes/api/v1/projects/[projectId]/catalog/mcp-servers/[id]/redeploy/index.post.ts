import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const id = decodeURIComponent(event.context.params?.id ?? "").trim();
  const service = await getResourceCatalogService(event.req);
  const updated = await service.redeploySelfHostedMcpServer(id);
  return jsonResponse(updated, { status: 202 });
});
