import { defineControlRoute } from "#server/http/control-route";
import { getDepartmentInferenceServices } from "#server/departments/department-inference-service";
import { jsonResponse, problemResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(auth, event.context.params?.departmentId ?? "");
  const routing = await services.modelRoutings.get(decodeURIComponent(event.context.params?.routingId ?? ""));
  return routing ? jsonResponse(routing) : problemResponse(404, "Routing not found.");
});
