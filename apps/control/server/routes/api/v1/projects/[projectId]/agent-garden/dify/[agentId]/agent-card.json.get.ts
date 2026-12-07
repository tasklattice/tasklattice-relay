import { defineHandler } from "nitro";
import { requireAuth, unauthorizedResponse } from "../../../../../../../../auth/auth";
import { errorResponse, jsonResponse } from "../../../../../../../../http/responses";
import { ProblemError } from "../../../../../../../../http/problem-error";
import { getAgentGardenService } from "../../../../../../../../services";
import { buildDifyAgentCard, difyBridgePaths } from "../../../../../../../../agent-garden/dify-bridge";
import { getControlConfig } from "../../../../../../../../config/control-config";

export default defineHandler(async (event) => {
  try { await requireAuth(event.req); } catch (error) { return unauthorizedResponse(error); }
  try {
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
  } catch (error) {
    return errorResponse(error);
  }
});
