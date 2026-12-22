import { defineControlRoute } from "#server/infra/http/control-route";
import { expertAgentDefinitionInputSchema, expertAgentExecutionModes } from "@tali/contracts";
import { z } from "zod";
import { ExpertAgentLifecycleService } from "#server/domains/expert-agents/expert-agent-lifecycle-service";
import { jsonResponse } from "#server/infra/http/responses";

const inputSchema = z.object({
  slug: z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/).max(120),
  executionMode: z.enum(expertAgentExecutionModes),
  definition: expertAgentDefinitionInputSchema,
}).strict();

export default defineControlRoute(async ({ event, actorId }) => {
  const projectId = decodeURIComponent(event.context.params?.projectId ?? "");
  const input = inputSchema.parse(await event.req.json());
  const agent = await new ExpertAgentLifecycleService().createAgent({ projectId, actorId, ...input });
  return jsonResponse(agent, { status: 201 });
});
