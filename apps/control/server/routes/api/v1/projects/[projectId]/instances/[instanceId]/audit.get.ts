import { defineControlRoute } from "#server/infra/http/control-route";
import { instanceParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getInstanceService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const { instanceId } = instanceParamsSchema.parse(event.context.params);
  const events = await (await getInstanceService(event.req)).getAudit(instanceId);
  if (!events) return problemResponse(404, "Instance not found.");
  return jsonResponse(
    { data: events },
    { headers: { "cache-control": "no-store" } },
  );
});
