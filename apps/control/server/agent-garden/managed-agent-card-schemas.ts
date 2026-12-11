import { agentBudgetConfigurationSchema } from "@tali/contracts";

import { z } from "zod";

export const saveAgentCardSchema = z.object({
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

export const publishInstanceCardSchema = z.object({
  instanceId: z.string().trim().min(1).max(120),
  id: z.string().trim().min(2).max(120).optional(),
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().min(10).max(2_000),
  category: z.string().trim().min(2).max(80).optional(),
  owner: z.string().trim().min(1).max(120).optional(),
  tags: z.array(z.string().trim().min(1).max(80)).max(32).optional(),
  icon: z.string().trim().max(80).optional(),
  evaluationSuiteId: z.string().trim().max(120).nullable().optional(),
});
