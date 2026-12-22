import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { getAgentGardenService } from "#server/services";
import { saveAgentCardSchema } from "#server/domains/agent-garden/managed-agent-card-schemas";

export default defineControlRoute(async ({ event, auth: session }) => {
  const body = saveAgentCardSchema.parse(await event.req.json().catch(() => null));
  const service = await getAgentGardenService(event.req);
  const saved = await service.saveManagedAgentCard(
    {
      ...body,
      owner: body.owner || session.user.displayName || session.user.username || "Agent Developer",
    },
    session.user.id,
  );
  return jsonResponse(saved, { status: 201 });
});
