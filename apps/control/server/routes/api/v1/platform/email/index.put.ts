import { defineControlRoute } from "#server/http/control-route";
import { updatePlatformEmailSettingsSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { PlatformSettingsService } from "#server/platform/platform-settings-service";

export default defineControlRoute(async ({ event }) => {
  const principal = await requirePlatformAdministrator(
    event.req,
    "CAP_PLATFORM_EMAIL_UPDATE",
  );
  const input = updatePlatformEmailSettingsSchema.parse(await event.req.json());
  return jsonResponse(
    await new PlatformSettingsService().updateEmail(
      input,
      principal.user.username,
    ),
  );
});
