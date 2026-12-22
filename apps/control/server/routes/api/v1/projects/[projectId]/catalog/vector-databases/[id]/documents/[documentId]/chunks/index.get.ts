import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin", "auditor", "developer"]);
  const databaseId = decodeURIComponent(event.context.params?.id ?? "");
  const documentId = decodeURIComponent(event.context.params?.documentId ?? "");
  return jsonResponse(
    await (await getResourceCatalogService(event.req)).vectorDocumentChunks(databaseId, documentId),
  );
});
