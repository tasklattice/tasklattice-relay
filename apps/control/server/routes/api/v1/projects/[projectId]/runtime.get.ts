import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getInstanceService } from "#server/services";
import { runtimeStatusFromHealth } from "#server/domains/runtime/runtime-status";

export default defineControlRoute(async ({ event }) => {
  const service = await getInstanceService(event.req);
  return jsonResponse(
    runtimeStatusFromHealth(await service.runner.getHealth()),
  );
});
