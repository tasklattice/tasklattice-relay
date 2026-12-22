import { defineControlRoute } from "#server/infra/http/control-route";
import { requirePlatformAdministrator } from "#server/infra/auth/auth";
import { jsonResponse } from "#server/infra/http/responses";
import { PlatformSettingsService } from "#server/domains/platform/platform-settings-service";
import { NemoClawRunnerClient } from "#server/domains/runtime/nemoclaw-runner-client";

export default defineControlRoute(async ({ event }) => {
  await requirePlatformAdministrator(event.req, "CAP_PLATFORM_SETTINGS_VIEW");
  const health = await new NemoClawRunnerClient().getHealth().catch(() => undefined);
  return jsonResponse(await new PlatformSettingsService().get(health));
});
