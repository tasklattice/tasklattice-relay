import { defineControlRoute } from "#server/http/control-route";
import { updateModelRoutingSchema } from "@tali/contracts";
import { getDepartmentInferenceServices } from "#server/departments/department-inference-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const services = await getDepartmentInferenceServices(auth, event.context.params?.departmentId ?? "", true);
  return jsonResponse(await services.modelRoutings.update(
    decodeURIComponent(event.context.params?.routingId ?? ""),
    updateModelRoutingSchema.parse(await event.req.json()),
  ));
});
