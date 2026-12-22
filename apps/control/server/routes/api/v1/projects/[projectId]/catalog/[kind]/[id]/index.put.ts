import { defineControlRoute } from "#server/infra/http/control-route";
import {
  resourceKindSchema,
  updateVectorDatabaseDefinitionSchema,
  updateMcpServerDefinitionSchema,
  updateSkillDefinitionSchema,
} from "@tali/contracts";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const kind = resourceKindSchema.parse(event.context.params?.kind);
  const id = decodeURIComponent(event.context.params?.id ?? "");
  const body = await event.req.json();
  const service = await getResourceCatalogService(event.req);
  const updated = await (kind === "skills"
    ? service.updateSkill(id, updateSkillDefinitionSchema.parse(body))
    : kind === "mcp-servers"
      ? service.updateMcpServer(id, updateMcpServerDefinitionSchema.parse(body))
      : service.updateKnowledgeSource(id, updateVectorDatabaseDefinitionSchema.parse(body)));
  return jsonResponse(updated);
});
