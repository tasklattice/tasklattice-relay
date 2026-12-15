import { defineControlRoute } from "#server/http/control-route";
import { getDepartmentInferenceServices } from "#server/departments/department-inference-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(auth, event.context.params?.departmentId ?? "", true);
  await services.modelRoutings.delete(decodeURIComponent(event.context.params?.routingId ?? ""));
  return jsonResponse({ message: "Routing deleted." });
});
