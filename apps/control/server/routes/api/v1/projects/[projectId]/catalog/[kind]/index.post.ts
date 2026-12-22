import { defineControlRoute } from "#server/infra/http/control-route";
import {
  createVectorDatabaseDefinitionSchema,
  createMcpServerDefinitionSchema,
  createSkillDefinitionSchema,
  resourceKindSchema,
} from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const kind = resourceKindSchema.parse(event.context.params?.kind);
  const body = await event.req.json();
  const service = await getResourceCatalogService(event.req);
  const created = await (kind === "skills"
    ? service.createSkill(createSkillDefinitionSchema.parse(body))
    : kind === "mcp-servers"
      ? service.createMcpServer(createMcpServerDefinitionSchema.parse(body))
      : service.createKnowledgeSource(createVectorDatabaseDefinitionSchema.parse(body)));
  return jsonResponse(created, {
    status: 201,
    headers: { location: `/api/v1/projects/${encodeURIComponent(event.context.params?.projectId ?? "")}/catalog/${kind}/${created.id}` },
  });
});
