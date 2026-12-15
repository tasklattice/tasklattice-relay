import { defineControlRoute } from "#server/http/control-route";
import { createAgentProfileSchema } from "@tali/contracts";
import { jsonResponse } from "#server/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const input = createAgentProfileSchema.parse(await event.req.json());
  const service = await getResourceCatalogService(event.req);
  const profile = await service.createProfile(input);
  return jsonResponse(profile, { status: 201 });
});
