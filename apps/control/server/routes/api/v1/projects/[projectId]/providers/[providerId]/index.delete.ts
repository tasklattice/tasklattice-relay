import { defineControlRoute } from "#server/infra/http/control-route";
import { providerParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getProviderService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const { providerId } = providerParamsSchema.parse(event.context.params);
  const deleted = await (await getProviderService(event.req)).deleteAccount(providerId);
  return deleted
    ? jsonResponse({ message: "Provider Account deleted." })
    : problemResponse(404, "Provider Account not found.");
});
