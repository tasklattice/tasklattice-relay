import { defineControlRoute } from "#server/http/control-route";
import { projectOverviewQuerySchema } from "#server/api-contracts/schemas";
import { jsonResponse } from "#server/http/responses";
import { getProjectOverviewService } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  const url = new URL(event.req.url);
  const query = projectOverviewQuerySchema.parse({
    range: url.searchParams.get("range") ?? undefined,
    timezone: url.searchParams.get("timezone") ?? undefined,
  });
  return jsonResponse(
    await (await getProjectOverviewService(event.req)).overview(query.range, query.timezone),
  );
});
