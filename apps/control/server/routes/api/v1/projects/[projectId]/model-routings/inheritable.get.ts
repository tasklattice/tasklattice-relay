import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { getProjectStore } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const availability = await (await getProjectStore(event.req)).departmentInferenceAvailability();
  return jsonResponse({
    departmentId: availability.departmentId,
    departmentName: availability.departmentName,
    routings: availability.routings,
  });
});
