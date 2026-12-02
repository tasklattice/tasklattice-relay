import { z } from "zod";
import { defineHandler } from "nitro";
import {
  requireAuth,
  unauthorizedResponse,
} from "../../../../../../../auth/auth";
import {
  errorResponse,
  jsonResponse,
} from "../../../../../../../http/responses";
import {
  getInstanceService,
  requireProjectRole,
} from "../../../../../../../services";

const updateCapabilitiesBodySchema = z.object({
  skillIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  mcpServerIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  knowledgeSourceIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  durableMemoryId: z.string().uuid().nullable().optional(),
}).strict();

export default defineHandler(async (event) => {
  let auth;
  try {
    auth = await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    await requireProjectRole(event.req, ["admin", "developer"]);
    const input = updateCapabilitiesBodySchema.parse(await event.req.json());
    return jsonResponse(
      await (
        await getInstanceService(event.req)
      ).updateCapabilities(
        decodeURIComponent(event.context.params?.instanceId ?? ""),
        {
          ...(input.skillIds !== undefined ? { skillIds: input.skillIds } : {}),
          ...(input.mcpServerIds !== undefined ? { mcpServerIds: input.mcpServerIds } : {}),
          ...(input.knowledgeSourceIds !== undefined
            ? { knowledgeSourceIds: input.knowledgeSourceIds }
            : {}),
          ...(input.durableMemoryId !== undefined
            ? { durableMemoryId: input.durableMemoryId }
            : {}),
        },
        auth.user.displayName || auth.user.username,
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
});
