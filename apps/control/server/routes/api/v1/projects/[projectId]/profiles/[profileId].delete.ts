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
    const service = await getResourceCatalogService(event.req);
    const deleted = await service.deleteProfile(profileId);
    if (!deleted) {
      return problemResponse(404, `Agent Profile ${profileId} was not found.`);
    }
    return jsonResponse({ message: "Agent Profile removed." }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
});
