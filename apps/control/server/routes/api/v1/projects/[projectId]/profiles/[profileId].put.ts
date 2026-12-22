import { defineControlRoute } from "#server/infra/http/control-route";
import { updateAgentProfileSchema } from "@tali/contracts";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const profileId = event.context.params?.profileId ?? "";
  const input = updateAgentProfileSchema.parse(await event.req.json());
  const service = await getResourceCatalogService(event.req);
  const updated = await service.updateProfile(profileId, input);
  if (!updated) {
    return problemResponse(404, `Agent Profile ${profileId} was not found.`);
  }
  return jsonResponse(updated, { status: 200 });
});
