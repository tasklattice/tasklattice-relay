import { defineControlRoute } from "#server/http/control-route";
import { updateDepartmentSettingsSchema } from "@tali/contracts";
import { DepartmentSettingsService } from "#server/departments/department-settings-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const input = updateDepartmentSettingsSchema.parse(await event.req.json());
  return jsonResponse(
    await new DepartmentSettingsService().update(
      auth,
      event.context.params?.departmentId ?? "",
      input,
    ),
  );
});
