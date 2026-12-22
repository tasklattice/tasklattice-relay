import { defineControlRoute } from "#server/infra/http/control-route";
import { requirePlatformAdministrator } from "#server/infra/auth/auth";
import { jsonResponse } from "#server/infra/http/responses";
import { PlatformOrganizationService } from "#server/domains/platform/platform-organization-service";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_DEPARTMENT_VIEW");
  return jsonResponse(await new PlatformOrganizationService().get());
});
