import { defineControlRoute } from "#server/infra/http/control-route";
import { profileInputSchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse } from "#server/infra/http/responses";
import { PersonalProfileService } from "#server/domains/profiles/personal-profile-service";

export default defineControlRoute(async ({ event, auth }) => {
  const input = profileInputSchema.parse(await event.req.json());
  return jsonResponse(await new PersonalProfileService().update(auth, input));
});
