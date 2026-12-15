import { defineControlRoute } from "#server/http/control-route";
import { getDepartmentInferenceServices } from "#server/departments/department-inference-service";
import { jsonResponse, problemResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(auth, event.context.params?.departmentId ?? "", true);
  const removed = await services.provider.deleteModelDeployment(decodeURIComponent(event.context.params?.modelId ?? ""));
  return removed ? jsonResponse({ message: "Model deployment removed." }) : problemResponse(404, "Model deployment not found.");
});
