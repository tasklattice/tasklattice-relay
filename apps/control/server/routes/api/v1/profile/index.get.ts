import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { PersonalProfileService } from "#server/profiles/personal-profile-service";

export default defineControlRoute(async ({ event, auth }) => {
  return jsonResponse(await new PersonalProfileService().get(auth));
});
