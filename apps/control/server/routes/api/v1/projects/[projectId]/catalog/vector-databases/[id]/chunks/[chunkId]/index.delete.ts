import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const databaseId = decodeURIComponent(event.context.params?.id ?? "");
  const chunkId = decodeURIComponent(event.context.params?.chunkId ?? "");
  const deleted = await (await getResourceCatalogService(event.req))
    .deleteVectorChunk(databaseId, chunkId);
  if (!deleted) return problemResponse(404, "Vector chunk was not found.");
  return jsonResponse({ message: "Vector chunk deleted." });
});
