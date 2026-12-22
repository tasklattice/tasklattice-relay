import { defineControlRoute } from "#server/infra/http/control-route";
import { createPlatformDepartmentSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/infra/auth/auth";
import { jsonResponse } from "#server/infra/http/responses";
import { PlatformOrganizationService } from "#server/domains/platform/platform-organization-service";

export default defineControlRoute(async ({ event }) => {
  const principal = await requirePlatformAdministrator(
    event.req,
    "CAP_PLATFORM_DEPARTMENT_CREATE",
  );
  const input = createPlatformDepartmentSchema.parse(await event.req.json());
  return jsonResponse(
    await new PlatformOrganizationService().createDepartment(
      input,
      principal.user.id,
    ),
    { status: 201 },
  );
});
