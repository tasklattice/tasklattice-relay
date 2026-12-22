import { defineControlRoute } from "#server/infra/http/control-route";
import { updateDepartmentInputSchema } from "#server/infra/api-contracts/schemas";
import { DepartmentService } from "#server/domains/departments/department-service";
import { jsonResponse } from "#server/infra/http/responses";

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
