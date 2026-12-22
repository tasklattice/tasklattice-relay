import { defineControlRoute } from "#server/infra/http/control-route";
import { z } from "zod";
import { jsonResponse } from "#server/infra/http/responses";
import {
  getInstanceService,
  requireProjectRole,
} from "#server/services";

const updateSkillsBodySchema = z.object({
  skillIds: z.array(z.string().trim().min(1).max(160)).max(64),
}).strict();

export default defineControlRoute(async ({ event, auth }) => {
  await requireProjectRole(event.req, ["admin", "developer"]);
  const input = updateSkillsBodySchema.parse(await event.req.json());
  return jsonResponse(
    await (
      await getInstanceService(event.req)
    ).updateSkills(
      decodeURIComponent(event.context.params?.instanceId ?? ""),
      input.skillIds,
      auth.user.displayName || auth.user.username,
    ),
  );
});
