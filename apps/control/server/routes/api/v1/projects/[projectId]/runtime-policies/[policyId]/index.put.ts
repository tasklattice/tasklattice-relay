import { defineControlRoute } from "#server/infra/http/control-route";
import { updateSandboxPolicySchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getRuntimePolicyService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const policyId = decodeURIComponent(event.context.params?.policyId ?? "");
  const input = updateSandboxPolicySchema.parse(await event.req.json());
  return jsonResponse(await (await getRuntimePolicyService(event.req)).update(policyId, input));
});
