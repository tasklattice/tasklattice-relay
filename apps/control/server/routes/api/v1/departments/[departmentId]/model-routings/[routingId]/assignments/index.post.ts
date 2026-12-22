import { defineControlRoute } from "#server/infra/http/control-route";
import { assignDepartmentInferenceResourceSchema } from "@tali/contracts";
import { getDepartmentInferenceServices } from "#server/domains/departments/department-inference-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(
    auth,
    event.context.params?.departmentId ?? "",
    true,
  );
  const result = await services.assignments.assign(
    "ROUTING",
    decodeURIComponent(event.context.params?.routingId ?? ""),
    assignDepartmentInferenceResourceSchema.parse(await event.req.json()),
    auth.user.id,
  );
  return jsonResponse(result);
});
