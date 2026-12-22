import { defineControlRoute } from "#server/infra/http/control-route";
import { createTerminalSessionInputSchema } from "@tali/contracts";
import { instanceParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getInstanceService } from "#server/services";
import { createTerminalSession } from "#server/domains/terminal/terminal-sessions";
import { primaryTerminalTargetId } from "#server/domains/terminal/terminal-targets";
import { runtimeStatusFromHealth } from "#server/domains/runtime/runtime-status";

export default defineControlRoute(async ({ event }) => {
  const { instanceId: id } = instanceParamsSchema.parse(event.context.params);
  const input = createTerminalSessionInputSchema.parse(await event.req.json());
  const service = await getInstanceService(event.req);
  const instance = await service.get(id);
  if (!instance) return problemResponse(404, "Instance not found.");
  if (instance.status !== "READY") {
    return problemResponse(409, "Terminal is available only when the NemoClaw sandbox is ready.");
  }
  const runtime = runtimeStatusFromHealth(await service.runner.getHealth());
  if (!runtime.terminal.available)
    return problemResponse(
      409,
      runtime.terminal.reason ?? "The active runtime cannot launch the NemoClaw TUI.",
    );
  if (input.targetId !== primaryTerminalTargetId) {
    return problemResponse(409, "The requested terminal target is not available.");
  }
  return jsonResponse(
    createTerminalSession(
      service.store.projectId,
      id,
      instance.sandboxName,
      instance.agentPlatform,
      input.targetId,
    ),
    {
      status: 201,
    },
  );
});
