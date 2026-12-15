import { defineControlRoute } from "#server/http/control-route";
import { createProviderConnectionSchema } from "@tali/contracts";
import { jsonResponse } from "#server/http/responses";
import { getProviderService, requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const input = createProviderConnectionSchema.parse(await event.req.json());
  const result = await (await getProviderService(event.req)).createConnection(input);
  return jsonResponse(result, {
    status: 201,
    headers: { location: `/api/v1/projects/${encodeURIComponent(event.context.params?.projectId ?? "")}/providers/${result.account.id}` },
  });
});
