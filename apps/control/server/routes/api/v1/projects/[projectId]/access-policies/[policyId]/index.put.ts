import { defineControlRoute } from "#server/infra/http/control-route";
import { updateAccessPolicySchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getAccessPolicyService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event, auth }) => {
  await requireProjectRole(event.req, ["admin"]);
  return jsonResponse(await (await getAccessPolicyService(event.req)).update(
    decodeURIComponent(event.context.params?.policyId ?? ""),
    updateAccessPolicySchema.parse(await event.req.json()),
    auth.user.displayName || auth.user.username,
  ));
});
