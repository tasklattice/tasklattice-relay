import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { SelfHostedMcpService } from "#server/domains/mcp/self-hosted-mcp-service";
import { requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin", "developer", "user", "reviewer", "auditor"]);
  const projectId = decodeURIComponent(event.context.params?.projectId ?? "").trim();
  const id = decodeURIComponent(event.context.params?.id ?? "").trim();
  const url = new URL(event.req.url);
  const rawTail = Number(url.searchParams.get("tailLines") ?? "200");
  const tailLines = Number.isFinite(rawTail) ? Math.min(Math.max(Math.trunc(rawTail), 1), 1000) : 200;
  const previous = url.searchParams.get("previous") === "true";
  const logs = await new SelfHostedMcpService().readLogs(projectId, id, { tailLines, previous });
  return jsonResponse(logs);
});
