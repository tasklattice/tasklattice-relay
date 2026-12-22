import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getProviderService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const accountId = new URL(event.req.url).searchParams.get("providerAccountId") ?? undefined;
  return jsonResponse({ data: await (await getProviderService(event.req)).listModels(accountId) });
});
