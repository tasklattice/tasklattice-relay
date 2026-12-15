import { defineControlRoute } from "#server/http/control-route";
import { instanceParamsSchema } from "#server/api-contracts/schemas";
import { instanceInteractionAccess } from "#server/instances/instance-http-view";
import { jsonResponse, problemResponse } from "#server/http/responses";
import { getInstanceService } from "#server/services";
import { agentUiUrl } from "#server/agent-ui/access";

export default defineControlRoute(async ({ event }) => {
  const { instanceId: id } = instanceParamsSchema.parse(event.context.params);
  const service = await getInstanceService(event.req);
  const instance = await service.get(id);
  const httpEndpoint =
    instance?.status === "READY" && instance.httpEndpoint?.status === "READY"
      ? {
          ...instance.httpEndpoint,
          url:
            instance.httpEndpoint.kind === "codex-app-server"
              ? `/api/v1/projects/${encodeURIComponent(service.store.projectId)}/instances/${encodeURIComponent(instance.id)}/service`
              : agentUiUrl(service.store.projectId, instance.id),
        }
      : instance?.httpEndpoint;
  return instance
    ? jsonResponse(instanceInteractionAccess(instance, httpEndpoint), {
        headers: { "cache-control": "no-store" },
      })
    : problemResponse(404, "Instance not found.");
});
