import { defineControlRoute } from "#server/infra/http/control-route";
import { discoverProviderModelsSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getProviderService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const input = discoverProviderModelsSchema.parse(await event.req.json());
  return jsonResponse(await (await getProviderService(event.req)).discover(input));
});
