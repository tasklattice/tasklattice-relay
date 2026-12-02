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

const updateSkillsBodySchema = z.object({
  skillIds: z.array(z.string().trim().min(1).max(160)).max(64),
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
  } catch (error) {
    return errorResponse(error);
  }
});
