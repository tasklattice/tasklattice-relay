import { defineControlRoute } from "#server/infra/http/control-route";
import { resourceKindSchema } from "@tali/contracts";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const kind = resourceKindSchema.parse(event.context.params?.kind);
  const id = decodeURIComponent(event.context.params?.id ?? "");
  const deleted = await (await getResourceCatalogService(event.req)).delete(kind, id);
  if (!deleted) return problemResponse(404, "Resource was not found.");
  return jsonResponse({ message: "Resource deleted." });
});
