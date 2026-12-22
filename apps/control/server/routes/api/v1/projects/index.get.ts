import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { ProjectService } from "#server/domains/projects/project-service";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(await new ProjectService().list(auth));
});
