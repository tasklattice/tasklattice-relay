import { defineControlRoute } from "#server/infra/http/control-route";
import { createProjectInputSchema } from "#server/infra/api-contracts/schemas";
import { requirePlatformAdministrator } from "#server/infra/auth/auth";
import { jsonResponse } from "#server/infra/http/responses";
import { ProjectService } from "#server/domains/projects/project-service";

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
