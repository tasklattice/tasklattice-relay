import { accessContextInputSchema } from "#server/api-contracts/schemas";
import { AccessContextService } from "#server/auth/access-context-service";
import { defineControlRoute } from "#server/http/control-route";

export default defineControlRoute(async ({ req, auth }) => {
  const input = accessContextInputSchema.parse(await req.json());
  return new AccessContextService().select(auth, input);
});
