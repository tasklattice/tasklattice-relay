import { defineControlRoute } from "#server/http/control-route";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { PlatformOrganizationService } from "#server/platform/platform-organization-service";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_DEPARTMENT_VIEW");
  return jsonResponse(await new PlatformOrganizationService().get());
});
