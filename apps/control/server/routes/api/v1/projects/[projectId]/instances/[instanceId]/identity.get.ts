import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import {
  getInstanceService,
  requireProjectRole,
} from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin", "developer", "auditor"]);
  const instanceId = decodeURIComponent(event.context.params?.instanceId ?? "");
  return jsonResponse(
    await (await getInstanceService(event.req)).getWorkloadIdentity(instanceId),
  );
});
