import { defineControlRoute } from "#server/infra/http/control-route";
import { discoverProviderModelsSchema } from "@tali/contracts";
import { getDepartmentInferenceServices } from "#server/domains/departments/department-inference-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(auth, event.context.params?.departmentId ?? "", true);
  return jsonResponse(await services.provider.discover(discoverProviderModelsSchema.parse(await event.req.json())));
});
