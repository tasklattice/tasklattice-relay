import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import {
  getInstanceService,
  requireProjectRole,
} from "#server/services";

export default defineControlRoute(async ({ event, auth }) => {
  await requireProjectRole(event.req, ["admin", "developer"]);
  return jsonResponse(
    await (
      await getInstanceService(event.req)
    ).reloadSkills(
      decodeURIComponent(event.context.params?.instanceId ?? ""),
      auth.user.displayName || auth.user.username,
    ),
  );
});
