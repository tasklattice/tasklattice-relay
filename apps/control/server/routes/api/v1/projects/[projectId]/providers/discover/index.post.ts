import { defineControlRoute } from "#server/http/control-route";
import { discoverProviderModelsSchema } from "@tali/contracts";
import { jsonResponse } from "#server/http/responses";
import { getProviderService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const input = discoverProviderModelsSchema.parse(await event.req.json());
  return jsonResponse(await (await getProviderService(event.req)).discover(input));
});
