import { AccessContextService } from "#server/auth/access-context-service";
import { defineControlRoute } from "#server/http/control-route";

export default defineControlRoute(({ auth }) => new AccessContextService().get(auth));
