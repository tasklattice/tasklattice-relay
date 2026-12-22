import { defineControlRoute } from "#server/infra/http/control-route";
import { createModelRoutingSchema } from "@tali/contracts";
import { getDepartmentInferenceServices } from "#server/domains/departments/department-inference-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const departmentId = event.context.params?.departmentId ?? "";
  const services = await getDepartmentInferenceServices(auth, departmentId, true);
  const routing = await services.modelRoutings.create(createModelRoutingSchema.parse(await event.req.json()));
  return jsonResponse(routing, { status: 201, headers: { location: `/api/v1/departments/${encodeURIComponent(departmentId)}/model-routings/${routing.id}` } });
});
