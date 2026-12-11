import { defineHandler } from "nitro";
import {
  requireAuth,
  unauthorizedResponse,
} from "../../../../../../auth/auth";
import {
  errorResponse,
  jsonResponse,
} from "../../../../../../http/responses";
import { getAgentGardenService } from "../../../../../../services";
import { publishInstanceCardSchema } from "../../../../../../agent-garden/managed-agent-card-schemas";

export default defineHandler(async (event) => {
  let session;
  try {
    session = await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }

  try {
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
  } catch (error) {
    return errorResponse(error);
  }
});
