import { defineControlRoute } from "#server/infra/http/control-route";
import { modelParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getProviderService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const { modelId } = modelParamsSchema.parse(event.context.params);
  const deleted = await (
    await getProviderService(event.req)
  ).deleteModelDeployment(modelId);
  return deleted
    ? jsonResponse({ message: "Model deployment removed." })
    : problemResponse(404, "Model deployment not found.");
});
