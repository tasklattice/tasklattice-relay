import { defineControlRoute } from "#server/infra/http/control-route";
import { uploadSkillBundleSchema } from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event, auth: principal }) => {
  await requireProjectRole(event.req, ["admin"]);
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
});
