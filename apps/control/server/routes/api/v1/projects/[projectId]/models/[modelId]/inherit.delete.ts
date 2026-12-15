import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getProjectStore } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await (await getProjectStore(event.req)).removeDepartmentModelInheritance(
    decodeURIComponent(event.context.params?.modelId ?? ""),
  );
  return jsonResponse({ message: "Model inheritance removed." });
});
