import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getAccessPolicyService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  return jsonResponse({
    data: await (await getAccessPolicyService(event.req)).versions(
      decodeURIComponent(event.context.params?.policyId ?? ""),
    ),
  });
});
