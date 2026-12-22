import { defineControlRoute } from "#server/infra/http/control-route";
import { jsonResponse } from "#server/infra/http/responses";
import { ProblemError } from "#server/infra/http/problem-error";
import { getAgentGardenService } from "#server/services";
import { handleDifyA2aJsonRpc } from "#server/domains/agent-garden/dify-bridge";

export default defineControlRoute(async ({ event, auth: principal }) => {
  const agentId = event.context.params?.agentId ?? "";
  const service = await getAgentGardenService(event.req);
  const agent = await service.store.getAgent(agentId);
  if (!agent || agent.configuration.onboardingSource !== "DIFY_WORKFLOW") {
    throw new ProblemError(404, "dify_agent_not_found", "Dify Workflow Agent was not found.");
  }
  const difyBaseUrl = agent.configuration.difyBaseUrl;
  if (!difyBaseUrl || !agent.authReference) {
    throw new ProblemError(409, "dify_agent_misconfigured", "Dify Workflow credentials or URL are missing.");
  }
  const apiKey = await service.secrets.get(agent.authReference);
  const rpcBody = await event.req.json().catch(() => null);
  const result = await handleDifyA2aJsonRpc({
    rpcBody,
    difyBaseUrl,
    apiKey,
    appMode: agent.configuration.difyAppMode === "chatflow" ? "chatflow" : "workflow",
    inputKey: agent.configuration.difyInputKey || "query",
    ...(agent.configuration.difyOutputKey ? { outputKey: agent.configuration.difyOutputKey } : {}),
    userId: principal.user.id,
  });
  return jsonResponse(result);
});
