import { defineControlRoute } from "#server/http/control-route";
import { noContentResponse } from "#server/http/responses";
import { getAccessPolicyService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  await (await getAccessPolicyService(event.req)).delete(
    decodeURIComponent(event.context.params?.policyId ?? ""),
  );
  return noContentResponse();
});
