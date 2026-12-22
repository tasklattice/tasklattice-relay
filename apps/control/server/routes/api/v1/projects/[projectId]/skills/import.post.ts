import { defineControlRoute } from "#server/infra/http/control-route";
import { importSkillsFromRegistrySchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event, auth: principal }) => {
  await requireProjectRole(event.req, ["admin"]);
  const body = importSkillsFromRegistrySchema.parse(await event.req.json());
  const service = await getResourceCatalogService(event.req);
  const result = await service.importSkillsFromRegistry(body, {
    owner: principal.user.displayName || principal.user.email || "Project Developer",
  });
  return jsonResponse(result, { status: 200 });
});
