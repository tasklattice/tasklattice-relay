import { defineControlRoute } from "#server/infra/http/control-route";
import { requirePlatformAdministrator } from "#server/infra/auth/auth";
import { RoleCatalogService } from "#server/infra/authorization/role-catalog";
import { jsonResponse } from "#server/infra/http/responses";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_ROLE_VIEW");
  return jsonResponse(await new RoleCatalogService().catalog());
});
