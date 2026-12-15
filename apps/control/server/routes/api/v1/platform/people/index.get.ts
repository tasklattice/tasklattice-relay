import { defineControlRoute } from "#server/http/control-route";
import { platformPeopleQuerySchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { PlatformOrganizationService } from "#server/platform/platform-organization-service";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_PEOPLE_VIEW");
  const searchParams = Object.fromEntries(new URL(event.req.url).searchParams);
  const query = platformPeopleQuerySchema.parse(searchParams);
  return jsonResponse(await new PlatformOrganizationService().listPeople(query));
});
