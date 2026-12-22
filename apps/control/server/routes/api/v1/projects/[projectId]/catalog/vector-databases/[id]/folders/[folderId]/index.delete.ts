import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const databaseId = decodeURIComponent(event.context.params?.id ?? "");
  const folderId = decodeURIComponent(event.context.params?.folderId ?? "");
  const impact = await (await getResourceCatalogService(event.req))
    .deleteVectorFolder(databaseId, folderId);
  if (!impact) return problemResponse(404, "Vector Folder was not found.");
  return jsonResponse(impact);
});
