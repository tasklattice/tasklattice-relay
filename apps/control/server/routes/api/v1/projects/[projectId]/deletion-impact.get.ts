import { defineHandler } from "nitro";
import { unauthorizedResponse } from "#server/infra/auth/auth";
import { errorResponse, jsonResponse } from "#server/infra/http/responses";
import { ProjectService } from "#server/domains/projects/project-service";

export default defineHandler(async (event) => {
  const service = new ProjectService();
  try {
    const { userId } = await service.authenticate(event.req);
    return jsonResponse(
      await service.deletionImpact(
        decodeURIComponent(event.context.params?.projectId ?? ""),
        userId,
      ),
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes("authentication")) {
      return unauthorizedResponse(error);
    }
    return errorResponse(error);
  }
});
