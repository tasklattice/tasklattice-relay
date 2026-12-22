import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import {
  getInstanceService,
  requireProjectRole,
} from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin", "developer", "auditor"]);
  return jsonResponse(
    await (await getInstanceService(event.req)).getProjectWorkloadIdentity(),
  );
});
