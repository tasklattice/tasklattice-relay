import { defineControlRoute } from "#server/infra/http/control-route";
import { listProjectMcpRegistryServers } from "#server/domains/catalog/mcp-registry";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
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
});
