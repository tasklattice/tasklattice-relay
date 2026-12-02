import { defineHandler } from "nitro";
import { isControlPlaneMcpAuthorized } from "../../../../../catalog/control-plane-mcp-auth";
import { handleControlPlaneMcpRequest } from "../../../../../catalog/control-plane-mcp-server";
import { prisma } from "../../../../../db/prisma";
import { problemResponse } from "../../../../../http/responses";

export default defineHandler(async (event) => {
  const projectId = decodeURIComponent(event.context.params?.projectId ?? "").trim();
  if (!projectId) {
    return problemResponse(400, "Project ID is required.", { code: "invalid_request" });
  }
  if (!isControlPlaneMcpAuthorized(projectId, event.req.headers.get("authorization"))) {
    return problemResponse(401, "Control Plane MCP authentication required.", {
      code: "authentication_required",
    });
  }
  const project = await prisma().project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: { id: true },
  });
  if (!project) {
    return problemResponse(404, "Project not found.", { code: "resource_not_found" });
  }
  return handleControlPlaneMcpRequest(project.id, event.req);
});
