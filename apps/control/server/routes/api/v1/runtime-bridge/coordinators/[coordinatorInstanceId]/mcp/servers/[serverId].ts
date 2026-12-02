import { defineHandler } from "nitro";
import {
  errorResponse,
  problemResponse,
} from "../../../../../../../../http/responses";
import {
  requireProjectRuntimeBridge,
  requireProjectRuntimeCoordinator,
} from "../../../../../../../../runtime-bridge/project-runtime-bridge-auth";
import { ProjectMcpGatewayService } from "../../../../../../../../runtime-bridge/project-mcp-gateway-service";

export default defineHandler(async (event) => {
  let projectId: string;
  const coordinatorInstanceId = decodeURIComponent(
    event.context.params?.coordinatorInstanceId ?? "",
  );
  const serverId = decodeURIComponent(event.context.params?.serverId ?? "");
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
    return await new ProjectMcpGatewayService(projectId).proxyRequest(
      coordinatorInstanceId,
      serverId,
      event.req,
    );
  } catch (error) {
    return errorResponse(error);
  }
});
