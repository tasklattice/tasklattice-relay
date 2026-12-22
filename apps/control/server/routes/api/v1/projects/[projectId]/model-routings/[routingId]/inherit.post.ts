import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getProjectStore } from "#server/services";

export default defineControlRoute(async ({ event, auth }) => {
  const routing = await (await getProjectStore(event.req)).inheritDepartmentRouting(
    decodeURIComponent(event.context.params?.routingId ?? ""),
    auth.user.id,
  );
  return jsonResponse(routing, { status: 201 });
});
