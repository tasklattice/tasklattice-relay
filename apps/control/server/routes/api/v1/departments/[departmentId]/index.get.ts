import { defineControlRoute } from "#server/infra/http/control-route";
import { DepartmentService } from "#server/domains/departments/department-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(
    await new DepartmentService().get(
      auth,
      event.context.params?.departmentId ?? "",
    ),
  );
});
