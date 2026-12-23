import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { SelfHostedMcpService } from "#server/domains/mcp/self-hosted-mcp-service";
import { requireProjectRole } from "#server/services";

export default defineControlRoute(async ({ event }) => {
  await requireProjectRole(event.req, ["admin", "developer", "user", "reviewer", "auditor"]);
  const projectId = decodeURIComponent(event.context.params?.projectId ?? "").trim();
  const id = decodeURIComponent(event.context.params?.id ?? "").trim();
  const status = await new SelfHostedMcpService().inspect(projectId, id);
  return jsonResponse(status);
});
