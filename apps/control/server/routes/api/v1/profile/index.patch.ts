import { defineControlRoute } from "#server/http/control-route";
import { profileInputSchema } from "#server/api-contracts/schemas";
import { jsonResponse } from "#server/http/responses";
import { PersonalProfileService } from "#server/profiles/personal-profile-service";

export default defineControlRoute(async ({ event, auth }) => {
  const input = profileInputSchema.parse(await event.req.json());
  return jsonResponse(await new PersonalProfileService().update(auth, input));
});
