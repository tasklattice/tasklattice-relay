import { defineControlRoute } from "#server/http/control-route";
import { modelParamsSchema } from "#server/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/http/responses";
import { getProviderService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const { modelId } = modelParamsSchema.parse(event.context.params);
  const impact = await (await getProviderService(event.req))
    .modelRemovalImpact(modelId);
  return impact
    ? jsonResponse(impact)
    : problemResponse(404, "Model deployment not found.");
});
