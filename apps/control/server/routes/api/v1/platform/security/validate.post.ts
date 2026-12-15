import { defineControlRoute } from "#server/http/control-route";
import { validatePlatformSsoSettingsSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { PlatformSettingsService } from "#server/platform/platform-settings-service";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_SECURITY_UPDATE");
  const input = validatePlatformSsoSettingsSchema.parse(await event.req.json());
  return jsonResponse(
    await new PlatformSettingsService().validateSecurity(input),
  );
});
