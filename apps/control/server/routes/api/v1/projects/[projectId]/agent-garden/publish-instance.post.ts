import { defineHandler } from "nitro";
import { z } from "zod";
import {
  requireAuth,
  unauthorizedResponse,
} from "../../../../../../auth/auth";
import {
  errorResponse,
  jsonResponse,
} from "../../../../../../http/responses";
import { getAgentGardenService } from "../../../../../../services";

const publishInstanceCardSchema = z.object({
  instanceId: z.string().trim().min(1).max(120),
  id: z.string().trim().min(2).max(120).optional(),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().min(10).max(2_000),
  category: z.string().trim().min(2).max(80).optional(),
  owner: z.string().trim().min(1).max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
  icon: z.string().trim().max(80).optional(),
  evaluationSuiteId: z.string().trim().max(120).nullable().optional(),
});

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
