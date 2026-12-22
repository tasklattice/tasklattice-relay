import { defineControlRoute } from "#server/infra/http/control-route";
import { projectOverviewQuerySchema } from "#server/infra/api-contracts/schemas";
import { jsonResponse } from "#server/infra/http/responses";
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
