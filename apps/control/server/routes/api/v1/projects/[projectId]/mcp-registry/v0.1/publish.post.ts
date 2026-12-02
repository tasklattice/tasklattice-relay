import { mcpRegistryServerSchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../../auth/auth";
import {
  registryServerToCreateInput,
  toMcpRegistryServerResponse,
} from "../../../../../../../catalog/mcp-registry";
import { errorResponse, jsonResponse } from "../../../../../../../http/responses";
import { getResourceCatalogService, requireProjectRole } from "../../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    await requireProjectRole(event.req, ["admin"]);
    const projectId = event.context.params?.projectId ?? "";
    const manifest = mcpRegistryServerSchema.parse(await event.req.json());
    const input = registryServerToCreateInput(manifest);
    const service = await getResourceCatalogService(event.req);
    const created = await service.createMcpServer(input);
    return jsonResponse(toMcpRegistryServerResponse(created, projectId), {
      status: 201,
    });
  } catch (error) {
    return errorResponse(error);
  }
});
