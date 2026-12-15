import { defineControlRoute } from "#server/http/control-route";
import { instanceParamsSchema } from "#server/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/http/responses";
import { runtimeStatusFromHealth } from "#server/runtime/runtime-status";
import { getInstanceService } from "#server/services";
import { terminalTargetsForAgent } from "#server/terminal/terminal-targets";

export default defineControlRoute(async ({ event }) => {
  const { instanceId: id } = instanceParamsSchema.parse(event.context.params);
  const service = await getInstanceService(event.req);
  const instance = await service.get(id);
  if (!instance) return problemResponse(404, "Instance not found.");
  const capability = runtimeStatusFromHealth(
    await service.runner.getHealth(),
  ).terminal;
  return jsonResponse({ data: terminalTargetsForAgent(instance, capability) });
});
