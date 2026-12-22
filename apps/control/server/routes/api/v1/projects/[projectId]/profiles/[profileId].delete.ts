import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const profileId = event.context.params?.profileId ?? "";
  const service = await getResourceCatalogService(event.req);
  const deleted = await service.deleteProfile(profileId);
  if (!deleted) {
    return problemResponse(404, `Agent Profile ${profileId} was not found.`);
  }
  return jsonResponse({ message: "Agent Profile removed." }, { status: 200 });
});
