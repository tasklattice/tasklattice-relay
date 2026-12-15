import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { NotificationService } from "#server/notifications/notification-service";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(await new NotificationService().markAllRead(auth));
});
