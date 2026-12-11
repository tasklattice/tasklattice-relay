import { z } from "zod";

const evalCaseSchema = z.object({
  id: z.string().trim().max(80).optional(),
  title: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(8000),
  contextMemories: z.array(z.string().trim().min(1).max(1000)).max(6).optional(),
  expectedCriteria: z.string().trim().max(4000).default(""),
  mustInclude: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
  mustNotInclude: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
  sourceTrajectoryId: z.string().trim().max(120).nullable().optional(),
});

export const createDatasetSchema = z.object({
  name: z.string().trim().min(1).max(140),
  description: z.string().trim().max(1000).optional(),
  agentId: z.string().trim().max(120).nullable().optional(),
  source: z.enum(["manual", "atif", "harbor"]).optional(),
  cases: z.array(evalCaseSchema).max(50).optional(),
  importText: z.string().max(500_000).optional(),
}).strict();

export const updateDatasetSchema = z.object({
  name: z.string().trim().min(1).max(140).optional(),
  description: z.string().trim().max(1000).optional(),
  cases: z.array(evalCaseSchema).max(50).optional(),
}).strict();

export const runEvalSchema = z.object({
  datasetId: z.string().trim().min(1).max(120),
  agentId: z.string().trim().max(120).nullable().optional(),
  targetName: z.string().trim().min(1).max(160),
  systemPrompt: z.string().max(16_000).default(""),
  modelRoutingId: z.string().trim().min(1).max(120),
  judgeRoutingId: z.string().trim().max(120).nullable().optional(),
  enableJudge: z.boolean().optional(),
}).strict();
