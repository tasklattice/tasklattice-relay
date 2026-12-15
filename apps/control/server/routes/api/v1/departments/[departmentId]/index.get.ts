import { defineControlRoute } from "#server/http/control-route";
import { DepartmentService } from "#server/departments/department-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(
    await new DepartmentService().get(
      auth,
      event.context.params?.departmentId ?? "",
    ),
  );
});
