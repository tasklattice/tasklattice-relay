import { defineControlRoute } from "#server/http/control-route";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { RoleCatalogService } from "#server/authorization/role-catalog";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_ROLE_VIEW");
  return jsonResponse(await new RoleCatalogService().catalog());
});
