import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getProviderService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const providerId = event.context.params?.providerId;
  if (!providerId)
    return problemResponse(400, "Provider id is required.");
  const connection = await (
    await getProviderService(event.req)
  ).revalidateAccount(providerId);
  if (!connection)
    return problemResponse(404, "Saved Provider not found.");
  return jsonResponse(connection);
});
