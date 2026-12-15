import { defineControlRoute } from "#server/http/control-route";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { PlatformSettingsService } from "#server/platform/platform-settings-service";
import { NemoClawRunnerClient } from "#server/runtime/nemoclaw-runner-client";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_SETTINGS_VIEW");
  const health = await new NemoClawRunnerClient().getHealth().catch(() => undefined);
  return jsonResponse(await new PlatformSettingsService().get(health));
});
