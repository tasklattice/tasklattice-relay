import { defineControlRoute } from "#server/infra/http/control-route";
import { createVectorFolderSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const databaseId = decodeURIComponent(event.context.params?.id ?? "");
  const input = createVectorFolderSchema.parse(await event.req.json());
  return jsonResponse(
    await (await getResourceCatalogService(event.req)).createVectorFolder(databaseId, input),
    { status: 201 },
  );
});
