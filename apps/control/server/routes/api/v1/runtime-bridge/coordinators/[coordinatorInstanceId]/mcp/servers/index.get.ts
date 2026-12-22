import { defineHandler } from "nitro";
import {
  errorResponse,
  jsonResponse,
  problemResponse,
} from "#server/infra/http/responses";
import {
  requireProjectRuntimeBridge,
  requireProjectRuntimeCoordinator,
} from "#server/domains/runtime-bridge/project-runtime-bridge-auth";
import { ProjectMcpGatewayService } from "#server/domains/runtime-bridge/project-mcp-gateway-service";

export default defineHandler(async (event) => {
  let projectId: string;
  const coordinatorInstanceId = decodeURIComponent(
    event.context.params?.coordinatorInstanceId ?? "",
  );
  try {
    const bridge = await requireProjectRuntimeBridge(event.req);
    await requireProjectRuntimeCoordinator(
      event.req,
      bridge,
      coordinatorInstanceId,
    );
    projectId = bridge.projectId;
  } catch (error) {
    return problemResponse(
      401,
      error instanceof Error ? error.message : "Unauthorized.",
    );
  }
  try {
    return jsonResponse({
      data: await new ProjectMcpGatewayService(projectId).listBoundServers(
        coordinatorInstanceId,
      ),
    });
  } catch (error) {
    return errorResponse(error);
  }
});
