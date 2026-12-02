import { createAgentProfileSchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../http/responses";
import { getResourceCatalogService, requireProjectRole } from "../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    await requireProjectRole(event.req, ["admin"]);
    const input = createAgentProfileSchema.parse(await event.req.json());
    const service = await getResourceCatalogService(event.req);
    const profile = await service.createProfile(input);
    return jsonResponse(profile, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
});
