import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const id = decodeURIComponent(event.context.params?.id ?? "");
  const service = await getResourceCatalogService(event.req);
  return jsonResponse(await service.verifySkillArtifact(id));
});
