import { uploadSkillBundleSchema } from "@tali/contracts";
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
    const projectId = decodeURIComponent(event.context.params?.projectId ?? "");
    const body = uploadSkillBundleSchema.parse(await event.req.json());
    const service = await getResourceCatalogService(event.req);
    const origin = new URL(event.req.url).origin;
    const artifactBaseUrl = `${origin}/api/v1/projects/${encodeURIComponent(projectId)}/skills`;
    const created = await service.uploadSkillBundle(body, {
      owner: principal.user.displayName || principal.user.email || "Project Developer",
      artifactBaseUrl,
    });
    return jsonResponse(created, {
      status: 201,
      headers: {
        location: `/api/v1/projects/${encodeURIComponent(projectId)}/skills/${encodeURIComponent(created.id)}/versions/${encodeURIComponent(created.version)}/artifact`,
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
});
