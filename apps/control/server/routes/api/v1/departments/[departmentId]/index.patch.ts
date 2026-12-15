import { defineControlRoute } from "#server/http/control-route";
import { updateDepartmentInputSchema } from "#server/api-contracts/schemas";
import { DepartmentService } from "#server/departments/department-service";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event, auth }) => {
  const input = updateDepartmentInputSchema.parse(await event.req.json());
  return jsonResponse(
    await new DepartmentService().update(
      auth,
      event.context.params?.departmentId ?? "",
      input,
    ),
  );
});
