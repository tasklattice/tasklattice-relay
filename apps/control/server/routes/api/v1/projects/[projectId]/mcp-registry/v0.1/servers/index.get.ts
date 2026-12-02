import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../../../auth/auth";
import { listProjectMcpRegistryServers } from "../../../../../../../../catalog/mcp-registry";
import { errorResponse, jsonResponse } from "../../../../../../../../http/responses";
import { getResourceCatalogService } from "../../../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    const projectId = event.context.params?.projectId ?? "";
    const url = new URL(event.req.url);
    const limitParam = url.searchParams.get("limit");
    const parsedLimit = limitParam ? Number.parseInt(limitParam, 10) : undefined;
    const service = await getResourceCatalogService(event.req);
    const catalog = await service.catalog();
    const result = listProjectMcpRegistryServers(
      catalog.mcpServers,
      {
        ...(url.searchParams.get("search") ? { search: url.searchParams.get("search")! } : {}),
        ...(url.searchParams.get("version") ? { version: url.searchParams.get("version")! } : {}),
        ...(url.searchParams.get("updated_since")
          ? { updated_since: url.searchParams.get("updated_since")! }
          : {}),
        ...(parsedLimit && !Number.isNaN(parsedLimit) ? { limit: parsedLimit } : {}),
        ...(url.searchParams.get("cursor") ? { cursor: url.searchParams.get("cursor")! } : {}),
      },
      projectId,
    );
    return jsonResponse(result, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
});
