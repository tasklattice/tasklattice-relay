import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getRuntimePolicyService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const catalog = await (await getRuntimePolicyService(event.req)).list();
  return jsonResponse({
    defaultPolicyId: catalog.defaultPolicyId,
    templatePolicyYaml: catalog.templatePolicyYaml,
    data: catalog.policies,
  });
});
