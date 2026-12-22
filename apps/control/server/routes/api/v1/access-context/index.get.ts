import { AccessContextService } from "#server/infra/auth/access-context-service";
import { defineControlRoute } from "#server/infra/http/control-route";

export default defineControlRoute(({ auth }) => new AccessContextService().get(auth));
