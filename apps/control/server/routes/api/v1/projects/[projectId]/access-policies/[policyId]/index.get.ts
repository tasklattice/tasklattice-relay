import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getAccessPolicyService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getAccessPolicyService(event.req)).get(
    decodeURIComponent(event.context.params?.policyId ?? ""),
  ));
});
