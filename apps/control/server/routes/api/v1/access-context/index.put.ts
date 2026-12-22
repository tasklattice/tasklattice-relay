import { accessContextInputSchema } from "#server/infra/api-contracts/schemas";
import { AccessContextService } from "#server/infra/auth/access-context-service";
import { defineControlRoute } from "#server/infra/http/control-route";

export default defineControlRoute(async ({ req, auth }) => {
  const input = accessContextInputSchema.parse(await req.json());
  return new AccessContextService().select(auth, input);
});
