import { defineControlRoute } from "#server/http/control-route";
import { validatePlatformInfrastructureSettingsSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { PlatformSettingsService } from "#server/platform/platform-settings-service";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_SETTINGS_UPDATE");
  const input = validatePlatformInfrastructureSettingsSchema.parse(
    await event.req.json(),
  );
  return jsonResponse(
    await new PlatformSettingsService().validateInfrastructure(input),
  );
});
