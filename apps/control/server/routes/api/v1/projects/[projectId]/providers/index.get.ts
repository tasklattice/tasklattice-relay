import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getProviderService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse({
    data: await (await getProviderService(event.req)).listAccounts(),
  });
});
