import { updateAgentProfileSchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../auth/auth";
import { errorResponse, jsonResponse, problemResponse } from "../../../../../../http/responses";
import { getResourceCatalogService, requireProjectRole } from "../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    await requireProjectRole(event.req, ["admin"]);
    const profileId = event.context.params?.profileId ?? "";
    const input = updateAgentProfileSchema.parse(await event.req.json());
    const service = await getResourceCatalogService(event.req);
    const updated = await service.updateProfile(profileId, input);
    if (!updated) {
      return problemResponse(404, `Agent Profile ${profileId} was not found.`);
    }
    return jsonResponse(updated, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
});
