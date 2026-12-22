import { defineControlRoute } from "#server/infra/http/control-route";
import { mcpRegistryServerSchema } from "@tali/contracts";
import {
  registryServerToCreateInput,
  toMcpRegistryServerResponse,
} from "#server/domains/catalog/mcp-registry";
import { jsonResponse } from "#server/infra/http/responses";
import { getResourceCatalogService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const projectId = event.context.params?.projectId ?? "";
  const manifest = mcpRegistryServerSchema.parse(await event.req.json());
  const input = registryServerToCreateInput(manifest);
  const service = await getResourceCatalogService(event.req);
  const created = await service.createMcpServer(input);
  return jsonResponse(toMcpRegistryServerResponse(created, projectId), {
    status: 201,
  });
});
