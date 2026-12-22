import { defineControlRoute } from "#server/infra/http/control-route";
import { getDepartmentInferenceServices } from "#server/domains/departments/department-inference-service";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(
    auth,
    event.context.params?.departmentId ?? "",
    true,
  );
  const impact = await services.provider.modelRemovalImpact(
    decodeURIComponent(event.context.params?.modelId ?? ""),
  );
  return impact
    ? jsonResponse(impact)
    : problemResponse(404, "Model deployment not found.");
});
