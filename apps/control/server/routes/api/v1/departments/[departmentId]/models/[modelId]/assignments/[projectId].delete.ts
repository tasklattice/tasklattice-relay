import { defineControlRoute } from "#server/infra/http/control-route";
import { getDepartmentInferenceServices } from "#server/domains/departments/department-inference-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(
    auth,
    event.context.params?.departmentId ?? "",
    true,
  );
  await services.assignments.unassign(
    "MODEL",
    decodeURIComponent(event.context.params?.modelId ?? ""),
    decodeURIComponent(event.context.params?.projectId ?? ""),
  );
  return jsonResponse({ message: "Department Model assignment removed." });
});
