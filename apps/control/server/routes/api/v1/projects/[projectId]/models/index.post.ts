import { defineControlRoute } from "#server/infra/http/control-route";
import { createModelDeploymentSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getProviderService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const input = createModelDeploymentSchema.parse(await event.req.json());
  const model = await (await getProviderService(event.req)).registerModel(input);
  return jsonResponse(model, { status: 201 });
});
