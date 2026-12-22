import { defineControlRoute } from "#server/infra/http/control-route";
import { getProjectMcpRegistryServerVersion } from "#server/domains/catalog/mcp-registry";
import { jsonResponse, problemResponse } from "#server/infra/http/responses";
import { getResourceCatalogService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const projectId = event.context.params?.projectId ?? "";
  const serverName = decodeURIComponent(event.context.params?.serverName ?? "");
  const version = decodeURIComponent(event.context.params?.version ?? "latest");
  const service = await getResourceCatalogService(event.req);
  const catalog = await service.catalog();
  const entry = getProjectMcpRegistryServerVersion(
    catalog.mcpServers,
    serverName,
    version,
    projectId,
  );
  if (!entry) {
    return problemResponse(404, `MCP Registry server ${serverName}@${version} was not found.`);
  }
  return jsonResponse(entry, { status: 200 });
});
