import { defineControlRoute } from "#server/infra/http/control-route";
import { validatePlatformSsoSettingsSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/infra/auth/auth";
import { jsonResponse } from "#server/infra/http/responses";
import { PlatformSettingsService } from "#server/domains/platform/platform-settings-service";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_SECURITY_UPDATE");
  const input = validatePlatformSsoSettingsSchema.parse(await event.req.json());
  return jsonResponse(
    await new PlatformSettingsService().validateSecurity(input),
  );
});
