import { defineControlRoute } from "#server/infra/http/control-route";
import { createAccessPolicySchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getAccessPolicyService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event, auth }) => {
  await requireProjectRole(event.req, ["admin"]);
  const policy = await (await getAccessPolicyService(event.req)).create(
    createAccessPolicySchema.parse(await event.req.json()),
    auth.user.displayName || auth.user.username,
  );
  return jsonResponse(policy, {
    status: 201,
    headers: {
      location: `/api/v1/projects/${encodeURIComponent(event.context.params?.projectId ?? "")}/access-policies/${policy.id}`,
    },
  });
});
