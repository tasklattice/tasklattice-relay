import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "#server/infra/auth/auth";
import { errorResponse, jsonResponse } from "#server/infra/http/responses";
import { builtinProjectRoles } from "#server/infra/authorization/builtin-roles";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
    return jsonResponse({ data: await builtinProjectRoles() });
  } catch (error) {
    if (error instanceof Error && /authentication/i.test(error.message)) {
      return unauthorizedResponse(error);
    }
    return errorResponse(error);
  }
});
