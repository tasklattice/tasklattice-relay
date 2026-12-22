import { defineControlRoute } from "#server/infra/http/control-route";
import { vectorDatabaseSearchInputSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin", "auditor", "developer"]);
  const databaseId = decodeURIComponent(event.context.params?.id ?? "");
  const input = vectorDatabaseSearchInputSchema.parse(await event.req.json());
  return jsonResponse(
    await (await getResourceCatalogService(event.req)).searchVectorDatabase(databaseId, input),
  );
});
