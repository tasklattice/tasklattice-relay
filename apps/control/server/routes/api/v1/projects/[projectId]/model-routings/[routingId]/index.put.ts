import { defineControlRoute } from "#server/infra/http/control-route";
import { updateModelRoutingSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getModelRoutingService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const id = decodeURIComponent(event.context.params?.routingId ?? "");
  return jsonResponse(await (await getModelRoutingService(event.req)).update(id, updateModelRoutingSchema.parse(await event.req.json())));
});
