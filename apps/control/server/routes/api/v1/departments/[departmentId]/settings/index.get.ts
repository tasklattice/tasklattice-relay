import { defineControlRoute } from "#server/infra/http/control-route";
import { DepartmentSettingsService } from "#server/domains/departments/department-settings-service";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(
    await new DepartmentSettingsService().get(
      auth,
      event.context.params?.departmentId ?? "",
    ),
  );
});
