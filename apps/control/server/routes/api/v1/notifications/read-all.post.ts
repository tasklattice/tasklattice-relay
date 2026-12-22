import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { NotificationService } from "#server/domains/notifications/notification-service";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(await new NotificationService().markAllRead(auth));
});
