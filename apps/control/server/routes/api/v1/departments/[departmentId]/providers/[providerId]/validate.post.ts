import { defineControlRoute } from "#server/http/control-route";
import { getDepartmentInferenceServices } from "#server/departments/department-inference-service";
import { jsonResponse, problemResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(auth, event.context.params?.departmentId ?? "", true);
  const result = await services.provider.revalidateAccount(decodeURIComponent(event.context.params?.providerId ?? ""));
  return result ? jsonResponse(result) : problemResponse(404, "Saved Provider not found.");
});
