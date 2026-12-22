import { defineControlRoute } from "#server/infra/http/control-route";
import { instanceParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { runtimeStatusFromHealth } from "#server/domains/runtime/runtime-status";
import { getInstanceService } from "#server/services";
import { terminalTargetsForAgent } from "#server/domains/terminal/terminal-targets";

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
