import { defineControlRoute } from "#server/infra/http/control-route";
import {
  createAuditLogCsv,
  parseAuditLogQuery,
} from "#server/domains/audit-logs/audit-log-http";
import {
  getAuditLogService,
  requireProjectRole,
} from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin"]);
  const query = parseAuditLogQuery(event.req);
  const events = await (await getAuditLogService(event.req)).listForExport(query);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(createAuditLogCsv(events), {
    headers: {
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="audit-logs-${date}.csv"`,
      "content-type": "text/csv; charset=utf-8",
    },
  });
});
