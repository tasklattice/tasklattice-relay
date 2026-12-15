import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import {
  getAuditLogService,
  requireProjectRole,
} from "#server/services";
import { parseAuditLogQuery } from "#server/audit-logs/audit-log-http";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin", "auditor"]);
  const includeSensitiveContent = new URL(event.req.url).searchParams.get(
    "include_sensitive",
  ) === "true";
  const data = await (await getAuditLogService(event.req)).list(
    parseAuditLogQuery(event.req),
    { includeSensitiveContent },
  );
  return jsonResponse(data, includeSensitiveContent
    ? { headers: { "cache-control": "no-store" } }
    : {});
});
