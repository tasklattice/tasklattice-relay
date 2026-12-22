import { defineControlRoute } from "#server/infra/http/control-route";
import { createProjectInputSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse } from "#server/infra/http/responses";
import { ProjectService } from "#server/domains/projects/project-service";
import { requireProjectCreateCapability } from "#server/services";

export default defineControlRoute(async ({ event, auth }) => {
  const input = createProjectInputSchema.parse(await event.req.json());
  await requireProjectCreateCapability(event.req, input.departmentId);
  const service = new ProjectService();
  return jsonResponse(
    await service.create(
      auth,
      input.departmentId,
      input.name,
      input.invitations,
      "department",
    ),
    { status: 201 },
  );
});
