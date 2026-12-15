import { defineControlRoute } from "#server/http/control-route";
import { createProjectInputSchema } from "#server/api-contracts/schemas";
import { requirePlatformAdministrator } from "#server/auth/auth";
import { jsonResponse } from "#server/http/responses";
import { ProjectService } from "#server/projects/project-service";

export default defineControlRoute(async ({ event }) => {
  const auth = await requirePlatformAdministrator(
    event.req,
    "CAP_PLATFORM_PROJECT_CREATE",
  );
  const input = createProjectInputSchema.parse(await event.req.json());
  return jsonResponse(
    await new ProjectService().create(
      auth,
      input.departmentId,
      input.name,
      input.invitations,
      "platform",
    ),
    { status: 201 },
  );
});
