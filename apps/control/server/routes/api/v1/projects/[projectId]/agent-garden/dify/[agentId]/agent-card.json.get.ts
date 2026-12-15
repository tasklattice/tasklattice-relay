import { defineControlRoute } from "#server/http/control-route";
import { jsonResponse } from "#server/http/responses";
import { ProblemError } from "#server/http/problem-error";
import { getAgentGardenService } from "#server/services";
import { buildDifyAgentCard, difyBridgePaths } from "#server/agent-garden/dify-bridge";
import { getControlConfig } from "#server/config/control-config";

export default defineControlRoute(async ({ event }) => {
  const projectId = event.context.params?.projectId ?? "";
  const agentId = event.context.params?.agentId ?? "";
  const service = await getAgentGardenService(event.req);
  const agent = await service.store.getAgent(agentId);
  if (!agent || agent.configuration.onboardingSource !== "DIFY_WORKFLOW") {
    throw new ProblemError(404, "dify_agent_not_found", "Dify Workflow Agent was not found.");
  }
  const server = getControlConfig().server;
  const reqOrigin = (() => {
    try {
      return new URL(event.req.url).origin;
    } catch {
      return undefined;
    }
  })();
  const baseOrigin = (reqOrigin ?? server.internal_url ?? server.public_urls[0] ?? "http://localhost:38080").replace(/\/+$/, "");
  const { a2aPath } = difyBridgePaths(projectId, agent.id);
  return jsonResponse(buildDifyAgentCard({
    agent,
    a2aEndpointUrl: `${baseOrigin}${a2aPath}`,
  }));
});
