import { defineControlRoute } from "#server/http/control-route";
import { createPlatformDepartmentSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { PlatformOrganizationService } from "#server/platform/platform-organization-service";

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
