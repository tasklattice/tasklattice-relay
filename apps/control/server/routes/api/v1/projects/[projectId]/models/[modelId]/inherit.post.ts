import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getProjectStore } from "#server/services";

export default defineControlRoute(async ({ event, auth }) => {
  const model = await (await getProjectStore(event.req)).inheritDepartmentModel(
    decodeURIComponent(event.context.params?.modelId ?? ""),
    auth.user.id,
  );
  return jsonResponse(model, { status: 201 });
});
