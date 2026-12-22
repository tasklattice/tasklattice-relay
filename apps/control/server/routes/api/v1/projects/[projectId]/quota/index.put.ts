import { updateProjectQuotaSchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "#server/infra/auth/auth";
import { errorResponse, jsonResponse } from "#server/infra/http/responses";
import { getProjectQuotaService, requireProjectRole } from "#server/services";

export default defineHandler(async (event) => {
  let actor: string;
  try { actor = (await requireAuth(event.req)).user.username; } catch (error) { return unauthorizedResponse(error); }
  try {
    await requireProjectRole(event.req, ["admin"]);
    const input = updateProjectQuotaSchema.parse(await event.req.json());
    return jsonResponse(await (await getProjectQuotaService(event.req)).update(input, actor));
  } catch (error) {
    return errorResponse(error);
  }
});
