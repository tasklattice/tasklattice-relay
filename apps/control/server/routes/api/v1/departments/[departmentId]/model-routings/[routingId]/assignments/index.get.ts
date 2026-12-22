import { defineControlRoute } from "#server/infra/http/control-route";
import { getDepartmentInferenceServices } from "#server/domains/departments/department-inference-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(
    auth,
    event.context.params?.departmentId ?? "",
  );
  return jsonResponse(await services.assignments.list(
    "ROUTING",
    decodeURIComponent(event.context.params?.routingId ?? ""),
  ));
});
