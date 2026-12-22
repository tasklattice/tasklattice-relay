import { definePlugin } from "nitro";
import { ensureInitialPlatformAdministrator } from "../infra/auth/better-auth";
import { ensurePlatformRuntimeSettings } from "../domains/platform/platform-runtime-config";

export default definePlugin(async () => {
  await ensurePlatformRuntimeSettings();
  await ensureInitialPlatformAdministrator();
});
