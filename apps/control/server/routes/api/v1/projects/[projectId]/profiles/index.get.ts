import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../http/responses";
import { getResourceCatalogService } from "../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    const service = await getResourceCatalogService(event.req);
    const profiles = await service.listProfiles();
    return jsonResponse({ data: profiles }, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
});
