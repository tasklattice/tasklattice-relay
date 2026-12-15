import { defineControlRoute } from "#server/http/control-route";
import { updatePlatformSettingsSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { PlatformSettingsService } from "#server/platform/platform-settings-service";
import { NemoClawRunnerClient } from "#server/runtime/nemoclaw-runner-client";

export default defineControlRoute(async ({ event }) => {
  const principal = await requirePlatformAdministrator(
    event.req,
    "CAP_PLATFORM_SETTINGS_UPDATE",
  );
  const input = updatePlatformSettingsSchema.parse(await event.req.json());
  const health = await new NemoClawRunnerClient().getHealth().catch(() => undefined);
  return jsonResponse(
    await new PlatformSettingsService().update(
      input,
      principal.user.username,
      health,
    ),
  );
});
