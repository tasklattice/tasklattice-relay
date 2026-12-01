import { importSkillsFromRegistrySchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../http/responses";
import { getResourceCatalogService, requireProjectRole } from "../../../../../../services";

export default defineHandler(async (event) => {
  let principal;
  try {
    principal = await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    await requireProjectRole(event.req, ["admin", "developer"]);
    const body = importSkillsFromRegistrySchema.parse(await event.req.json());
    const service = await getResourceCatalogService(event.req);
    const result = await service.importSkillsFromRegistry(body, {
      owner: principal.user.displayName || principal.user.email || "Project Developer",
    });
    return jsonResponse(result, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
});
