import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getProviderService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse({
    data: await (await getProviderService(event.req)).listAccounts(),
  });
});
