import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { ProjectService } from "#server/projects/project-service";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(await new ProjectService().list(auth));
});
