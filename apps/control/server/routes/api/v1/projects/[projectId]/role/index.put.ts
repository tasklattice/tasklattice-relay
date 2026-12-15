import { defineHandler } from "nitro";
import { projectRoleInputSchema } from "#server/api-contracts/schemas";
import { unauthorizedResponse } from "#server/auth/auth";
import { errorResponse, jsonResponse } from "#server/http/responses";
import { ProjectService } from "#server/projects/project-service";

export default defineHandler(async (event) => {
  const projects = new ProjectService();
  try {
    const { userId } = await projects.authenticate(event.req);
    const input = projectRoleInputSchema.parse(await event.req.json());
    return jsonResponse(await projects.switchRole(
      decodeURIComponent(event.context.params?.projectId ?? ""),
      userId,
      input.role,
    ));
  } catch (error) {
    if (error instanceof Error && error.message.includes("authentication")) {
      return unauthorizedResponse(error);
    }
    return errorResponse(error);
  }
});
