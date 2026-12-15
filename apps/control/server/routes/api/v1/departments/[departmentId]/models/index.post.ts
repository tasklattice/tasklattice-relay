import { defineControlRoute } from "#server/http/control-route";
import { createModelDeploymentSchema } from "@tali/contracts";
import { getDepartmentInferenceServices } from "#server/departments/department-inference-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(auth, event.context.params?.departmentId ?? "", true);
  const model = await services.provider.registerModel(createModelDeploymentSchema.parse(await event.req.json()));
  return jsonResponse(model, { status: 201 });
});
