import { defineControlRoute } from "#server/http/control-route";
import { getDepartmentInferenceServices } from "#server/departments/department-inference-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(
    auth,
    event.context.params?.departmentId ?? "",
    true,
  );
  await services.assignments.unassign(
    "ROUTING",
    decodeURIComponent(event.context.params?.routingId ?? ""),
    decodeURIComponent(event.context.params?.projectId ?? ""),
  );
  return jsonResponse({ message: "Department Routing assignment removed." });
});
