import { defineControlRoute } from "#server/infra/http/control-route";
import { instanceOperationParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getInstanceService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const { instanceId, operationId } = instanceOperationParamsSchema.parse(
    event.context.params,
  );
  const service = await getInstanceService(event.req);
  const operation = await service.lifecycle.get(operationId);
  return operation?.instanceId === instanceId
    ? jsonResponse(operation, {
        headers: { "cache-control": "no-store" },
      })
    : problemResponse(404, "Instance lifecycle operation not found.");
});
