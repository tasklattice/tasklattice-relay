import { defineControlRoute } from "#server/http/control-route";
import { discoverMcpRegistryInputSchema } from "@tali/contracts";
import { fetchExternalMcpRegistry } from "#server/catalog/mcp-registry";
import { jsonResponse } from "#server/http/responses";
import { requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const body = discoverMcpRegistryInputSchema.parse(await event.req.json());
  const listing = await fetchExternalMcpRegistry(body);
  return jsonResponse(listing, { status: 200 });
});
