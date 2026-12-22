import { defineControlRoute } from "#server/infra/http/control-route";
import { createModelRoutingSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getModelRoutingService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const profile = await (await getModelRoutingService(event.req)).create(createModelRoutingSchema.parse(await event.req.json()));
  return jsonResponse(profile, { status: 201, headers: { location: `/api/v1/projects/${encodeURIComponent(event.context.params?.projectId ?? "")}/model-routings/${profile.id}` } });
});
