import { projectCapabilityCatalog } from "@tali/contracts";
import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "#server/auth/auth";
import { errorResponse, jsonResponse } from "#server/http/responses";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
    return jsonResponse({ data: projectCapabilityCatalog });
  } catch (error) {
    if (error instanceof Error && /authentication/i.test(error.message)) {
      return unauthorizedResponse(error);
    }
    return errorResponse(error);
  }
});
