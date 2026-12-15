import { defineControlRoute } from "#server/http/control-route";
import { DepartmentSettingsService } from "#server/departments/department-settings-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(
    await new DepartmentSettingsService().get(
      auth,
      event.context.params?.departmentId ?? "",
    ),
  );
});
