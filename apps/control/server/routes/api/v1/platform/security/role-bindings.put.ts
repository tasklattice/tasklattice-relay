import { defineControlRoute } from "#server/http/control-route";
import { replaceExternalRoleBindingsSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { ExternalRoleBindingService } from "#server/auth/external-role-bindings";
import { jsonResponse } from "#server/http/responses";

export default defineControlRoute(async ({ event }) => {
  const principal = await requirePlatformAdministrator(
    event.req,
    "CAP_PLATFORM_SECURITY_UPDATE",
  );
  const input = replaceExternalRoleBindingsSchema.parse(await event.req.json());
  return jsonResponse(
    await new ExternalRoleBindingService().replace(
      input,
      principal.user.username,
    ),
  );
});
