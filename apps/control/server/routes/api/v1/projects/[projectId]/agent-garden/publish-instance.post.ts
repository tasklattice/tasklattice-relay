import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getAgentGardenService } from "#server/services";
import { publishInstanceCardSchema } from "#server/domains/agent-garden/managed-agent-card-schemas";

export default defineControlRoute(async ({ event, auth: session }) => {
  const body = publishInstanceCardSchema.parse(await event.req.json().catch(() => null));
  const service = await getAgentGardenService(event.req);
  const created = await service.publishManagedInstanceCard(
    {
      ...body,
      owner: body.owner || session.user.displayName || session.user.username || "Agent Developer",
    },
    session.user.id,
  );
  return jsonResponse(created, { status: 201 });
});
