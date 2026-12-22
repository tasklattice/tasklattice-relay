import { defineControlRoute } from "#server/infra/http/control-route";
import { ResourceOperationService } from "#server/domains/projects/resource-operation-service";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import {
  getAgentGardenService,
  requireProjectRole,
} from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  await requireProjectRole(event.req, ["admin"]);
  const id = decodeURIComponent(event.context.params?.id ?? "");
  const service = await getAgentGardenService(event.req);
  const accepted = await new ResourceOperationService().enqueue(service.store.projectId, actorId, "removeInstance", { id });
  return jsonResponse(accepted, { status: 202, headers: { location: accepted.statusUrl } });
});
