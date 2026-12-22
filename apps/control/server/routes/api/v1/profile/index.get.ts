import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { PersonalProfileService } from "#server/domains/profiles/personal-profile-service";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(await new PersonalProfileService().get(auth));
});
