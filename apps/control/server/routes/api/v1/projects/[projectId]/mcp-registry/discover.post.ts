import { discoverMcpRegistryInputSchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../auth/auth";
import { fetchExternalMcpRegistry } from "../../../../../../catalog/mcp-registry";
import { errorResponse, jsonResponse } from "../../../../../../http/responses";
import { requireProjectRole } from "../../../../../../services";

export default defineHandler(async (event) => {
  try {
    await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }
  try {
    await requireProjectRole(event.req, ["admin"]);
    const body = discoverMcpRegistryInputSchema.parse(await event.req.json());
    const listing = await fetchExternalMcpRegistry(body);
    return jsonResponse(listing, { status: 200 });
  } catch (error) {
    return errorResponse(error);
  }
});
