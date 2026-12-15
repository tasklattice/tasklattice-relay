import { defineControlRoute } from "#server/http/control-route";
import { updateInstanceAccessPoliciesSchema } from "@tali/contracts";
import { jsonResponse } from "#server/http/responses";
import {
  getInstanceService,
  requireProjectRole,
} from "#server/services";

export default defineControlRoute(async ({ event, auth }) => {
  await requireProjectRole(event.req, ["admin"]);
  const input = updateInstanceAccessPoliciesSchema.parse(
    await event.req.json(),
  );
  return jsonResponse(
    await (
      await getInstanceService(event.req)
    ).updateAccessPolicies(
      decodeURIComponent(event.context.params?.instanceId ?? ""),
      input.accessPolicyIds,
      auth.user.displayName || auth.user.username,
    ),
  );
});
