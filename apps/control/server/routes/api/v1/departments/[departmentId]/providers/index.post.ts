import { defineControlRoute } from "#server/http/control-route";
import { createProviderConnectionSchema } from "@tali/contracts";
import { getDepartmentInferenceServices } from "#server/departments/department-inference-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const departmentId = event.context.params?.departmentId ?? "";
  const services = await getDepartmentInferenceServices(auth, departmentId, true);
  const result = await services.provider.createConnection(createProviderConnectionSchema.parse(await event.req.json()));
  return jsonResponse(result, { status: 201, headers: { location: `/api/v1/departments/${encodeURIComponent(departmentId)}/providers/${result.account.id}` } });
});
