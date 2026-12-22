import { defineControlRoute } from "#server/infra/http/control-route";
import { notificationInputSchema, notificationParamsSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse } from "#server/infra/http/responses";
import { NotificationService } from "#server/domains/notifications/notification-service";

export default defineControlRoute(async ({ event, auth }) => {
  const { notificationId } = notificationParamsSchema.parse(event.context.params);
  const input = notificationInputSchema.parse(await event.req.json());
  return jsonResponse(
    await new NotificationService().setRead(
      auth,
      notificationId,
      input.read,
    ),
  );
});
