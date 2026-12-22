import { defineControlRoute } from "#server/infra/http/control-route";
import { updateVectorFolderSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const databaseId = decodeURIComponent(event.context.params?.id ?? "");
  const folderId = decodeURIComponent(event.context.params?.folderId ?? "");
  const input = updateVectorFolderSchema.parse(await event.req.json());
  return jsonResponse(
    await (await getResourceCatalogService(event.req)).updateVectorFolder(databaseId, folderId, input),
  );
});
