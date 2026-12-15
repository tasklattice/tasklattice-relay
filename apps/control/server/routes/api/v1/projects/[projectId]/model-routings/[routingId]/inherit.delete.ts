import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getProjectStore } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await (await getProjectStore(event.req)).removeDepartmentRoutingInheritance(
    decodeURIComponent(event.context.params?.routingId ?? ""),
  );
  return jsonResponse({ message: "Routing inheritance removed." });
});
