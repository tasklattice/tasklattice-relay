import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getRuntimePolicyService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const policyId = decodeURIComponent(event.context.params?.policyId ?? "");
  const deleted = await (await getRuntimePolicyService(event.req)).delete(policyId);
  if (!deleted) return problemResponse(404, "Runtime policy was not found.");
  return jsonResponse({ message: "Runtime policy deleted." });
});
