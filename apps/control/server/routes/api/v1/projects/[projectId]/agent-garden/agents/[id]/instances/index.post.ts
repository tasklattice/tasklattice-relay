import { defineControlRoute } from "#server/infra/http/control-route";
import {
  K8S_DNS_LABEL_MAX_LENGTH,
  createK8sResourceNameSchema,
} from "@tali/contracts";
import { ResourceOperationService } from "#server/domains/projects/resource-operation-service";
import { z } from "zod";
import { jsonResponse } from "#server/infra/http/responses";
import {
  getAgentGardenService,
  requireProjectRole,
} from "#server/services";

export default defineControlRoute(async ({ event, actorId }) => {
  await requireProjectRole(event.req, ["admin", "developer"]);
  const id = decodeURIComponent(event.context.params?.id ?? "");
  const input = z.object({
    versionId: z.string().uuid().optional(),
    name: createK8sResourceNameSchema(2, K8S_DNS_LABEL_MAX_LENGTH).optional(),
  }).strict()
    .parse(await event.req.json());
  const service = await getAgentGardenService(event.req);
  const accepted = await new ResourceOperationService().enqueue(
    service.store.projectId,
    actorId,
    "instantiate",
    {
      id,
      ...(input.versionId ? { versionId: input.versionId } : {}),
      ...(input.name ? { name: input.name } : {}),
    },
  );
  return jsonResponse(accepted, { status: 202, headers: { location: accepted.statusUrl } });
});
