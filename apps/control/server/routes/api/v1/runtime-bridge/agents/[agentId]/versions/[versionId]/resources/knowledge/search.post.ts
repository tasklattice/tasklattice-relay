import { defineHandler } from "nitro";
import { errorResponse, jsonResponse, problemResponse } from "#server/infra/http/responses";
import { requireProjectRuntimeBridge, requireProjectRuntimeExpertAgent } from "#server/domains/runtime-bridge/project-runtime-bridge-auth";
import { ExpertAgentRuntimeResourceService } from "#server/domains/runtime-bridge/expert-agent-runtime-resource-service";

export default defineHandler(async (event) => {
  const agentId = decodeURIComponent(event.context.params?.agentId ?? "");
  const versionId = decodeURIComponent(event.context.params?.versionId ?? "");
  let identity;
  try {
    const bridge = await requireProjectRuntimeBridge(event.req);
    identity = await requireProjectRuntimeExpertAgent(event.req, bridge, { agentId, versionId });
  } catch (error) { return problemResponse(401, error instanceof Error ? error.message : "Unauthorized."); }
  try { return jsonResponse({ result: await new ExpertAgentRuntimeResourceService(identity).searchKnowledge(await event.req.json()) }); }
  catch (error) { return errorResponse(error); }
});
