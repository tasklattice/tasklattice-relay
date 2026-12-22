import { defineControlRoute } from "#server/infra/http/control-route";
import { validatePlatformInfrastructureSettingsSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/infra/auth/auth";
import { jsonResponse } from "#server/infra/http/responses";
import { PlatformSettingsService } from "#server/domains/platform/platform-settings-service";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_SETTINGS_UPDATE");
  const input = validatePlatformInfrastructureSettingsSchema.parse(
    await event.req.json(),
  );
  return jsonResponse(
    await new PlatformSettingsService().validateInfrastructure(input),
  );
});
