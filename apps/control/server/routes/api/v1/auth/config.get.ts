import { defineHandler } from "nitro";
import { publicAuthConfig } from "#server/auth/auth";
import { jsonResponse, problemResponse } from "#server/http/responses";

export default defineHandler(async () => {
  try {
    return jsonResponse(await publicAuthConfig());
  } catch (error) {
    return problemResponse(
      500,
      error instanceof Error ? error.message : "Invalid auth configuration.",
      { code: "auth_configuration_error" },
    );
  }
});
