import { defineControlRoute } from "#server/infra/http/control-route";
import { z } from "zod";
import { jsonResponse } from "#server/infra/http/responses";
import {
  getInstanceService,
  requireProjectRole,
} from "#server/services";

const updateCapabilitiesBodySchema = z.object({
  skillIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  mcpServerIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  knowledgeSourceIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  durableMemoryId: z.string().uuid().nullable().optional(),
}).strict();

export default defineControlRoute(async ({ event, auth }) => {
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
});
