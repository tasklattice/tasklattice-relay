import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getInstanceService } from "#server/services";
import { runtimeStatusFromHealth } from "#server/runtime/runtime-status";

export default defineControlRoute(async ({ event }) => {
  const service = await getInstanceService(event.req);
  return jsonResponse(
    runtimeStatusFromHealth(await service.runner.getHealth()),
  );
});
