import { defineControlRoute } from "#server/infra/http/control-route";
import { ResourceOperationService } from "#server/domains/projects/resource-operation-service";
import { onboardAgentSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import {
  getAgentGardenService,
  requireProjectRole,
} from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  await requireProjectRole(event.req, ["admin"]);
  const input = onboardAgentSchema.parse(await event.req.json());
  const service = await getAgentGardenService(event.req);
  const accepted = await new ResourceOperationService().enqueue(service.store.projectId, actorId, "onboard", input);
  return jsonResponse(accepted, { status: 202, headers: { location: accepted.statusUrl } });
});
