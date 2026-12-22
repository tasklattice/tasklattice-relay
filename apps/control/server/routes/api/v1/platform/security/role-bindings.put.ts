import { defineControlRoute } from "#server/infra/http/control-route";
import { replaceExternalRoleBindingsSchema } from "@tali/contracts";
import { requirePlatformAdministrator } from "#server/infra/auth/auth";
import { ExternalRoleBindingService } from "#server/infra/auth/external-role-bindings";
import { jsonResponse } from "#server/infra/http/responses";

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
