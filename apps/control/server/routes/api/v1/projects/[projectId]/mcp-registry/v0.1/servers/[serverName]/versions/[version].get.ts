import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../../../../../auth/auth";
import { getProjectMcpRegistryServerVersion } from "../../../../../../../../../../catalog/mcp-registry";
import { errorResponse, jsonResponse, problemResponse } from "../../../../../../../../../../http/responses";
import { getResourceCatalogService } from "../../../../../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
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
  } catch (error) {
    return errorResponse(error);
  }
});
