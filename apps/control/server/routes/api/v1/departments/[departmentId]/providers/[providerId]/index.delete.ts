import { defineControlRoute } from "#server/infra/http/control-route";
import { getDepartmentInferenceServices } from "#server/domains/departments/department-inference-service";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(auth, event.context.params?.departmentId ?? "", true);
  const removed = await services.provider.deleteAccount(decodeURIComponent(event.context.params?.providerId ?? ""));
  return removed ? jsonResponse({ message: "Saved Provider removed." }) : problemResponse(404, "Saved Provider not found.");
});
