import { defineControlRoute } from "#server/http/control-route";
import { createSandboxPolicySchema } from "@tali/contracts";
import { jsonResponse } from "#server/http/responses";
import { getRuntimePolicyService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const input = createSandboxPolicySchema.parse(await event.req.json());
  const policy = await (await getRuntimePolicyService(event.req)).create(input);
  return jsonResponse(policy, {
    status: 201,
    headers: { location: `/api/v1/projects/${encodeURIComponent(event.context.params?.projectId ?? "")}/runtime-policies/${policy.id}` },
  });
});
