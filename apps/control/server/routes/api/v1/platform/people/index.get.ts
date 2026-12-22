import { defineControlRoute } from "#server/infra/http/control-route";
import { platformPeopleQuerySchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/infra/auth/auth";
import { jsonResponse } from "#server/infra/http/responses";
import { PlatformOrganizationService } from "#server/domains/platform/platform-organization-service";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_PEOPLE_VIEW");
  const searchParams = Object.fromEntries(new URL(event.req.url).searchParams);
  const query = platformPeopleQuerySchema.parse(searchParams);
  return jsonResponse(await new PlatformOrganizationService().listPeople(query));
});
