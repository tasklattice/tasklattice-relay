import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getAccessPolicyService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse(await (await getAccessPolicyService(event.req)).get(
    decodeURIComponent(event.context.params?.policyId ?? ""),
  ));
});
