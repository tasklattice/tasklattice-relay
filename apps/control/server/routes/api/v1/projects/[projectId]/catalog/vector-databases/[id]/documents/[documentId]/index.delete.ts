import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const databaseId = decodeURIComponent(event.context.params?.id ?? "");
  const documentId = decodeURIComponent(event.context.params?.documentId ?? "");
  const deleted = await (await getResourceCatalogService(event.req))
    .deleteVectorDocument(databaseId, documentId);
  if (!deleted) return problemResponse(404, "Vector Document was not found.");
  return jsonResponse({ message: "Vector Document deleted." });
});
