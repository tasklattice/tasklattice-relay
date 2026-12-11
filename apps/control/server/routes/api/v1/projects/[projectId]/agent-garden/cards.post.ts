import { agentBudgetConfigurationSchema } from "@tali/contracts";
import { defineHandler } from "nitro";
import { z } from "zod";
import {
  requireAuth,
  unauthorizedResponse,
} from "../../../../../../auth/auth";
import {
  errorResponse,
  jsonResponse,
} from "../../../../../../http/responses";
import { getAgentGardenService } from "../../../../../../services";

const saveAgentCardSchema = z.object({
  id: z.string().trim().min(2).max(120).optional(),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().min(10).max(2_000),
  agentPlatform: z.enum(["hermes", "openclaw", "codex", "claude"]),
  servingMode: z.enum(["interactive", "service", "hybrid"]).default("service"),
  category: z.string().trim().min(2).max(80).optional(),
  owner: z.string().trim().min(1).max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
  icon: z.string().trim().max(80).optional(),
  specializationId: z.string().trim().max(64).nullable().optional(),
  systemPrompt: z.string().max(32_000).optional(),
  skillIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  mcpServerIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  knowledgeSourceIds: z.array(z.string().trim().min(1).max(160)).max(64).optional(),
  accessPolicyIds: z.array(z.string().trim().min(1).max(160)).max(32).optional(),
  policyId: z.string().trim().max(160).nullable().optional(),
  guardrailIds: z.array(z.string().trim().min(1).max(160)).max(32).optional(),
  modelRoutingId: z.string().trim().max(160).nullable().optional(),
  durableMemoryId: z.string().trim().max(160).nullable().optional(),
  evaluationSuiteId: z.string().trim().max(160).nullable().optional(),
  budget: agentBudgetConfigurationSchema.nullable().optional(),
});

export default defineHandler(async (event) => {
  let session;
  try {
    session = await requireAuth(event.req);
  } catch (error) {
    return unauthorizedResponse(error);
  }

  try {
    const body = saveAgentCardSchema.parse(await event.req.json().catch(() => null));
    const service = await getAgentGardenService(event.req);
    const saved = await service.saveManagedAgentCard(
      {
        ...body,
        owner: body.owner || session.user.displayName || session.user.username || "Agent Developer",
      },
      session.user.id,
    );
    return jsonResponse(saved, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
});
