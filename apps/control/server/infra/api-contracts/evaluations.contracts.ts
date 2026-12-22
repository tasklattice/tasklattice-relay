import { z } from "zod";
import { createDatasetSchema, runEvalSchema, updateDatasetSchema } from "../../domains/evaluations/evaluation-schemas";
import { defineContracts } from "./contract";
import { projectRoute, response } from "./helpers";
import { openObjectSchema, projectParamsSchema } from "./schemas";

const tags = ["Evaluations"];
const datasetParams = projectParamsSchema.extend({ datasetId: z.string().min(1) });
const runParams = projectParamsSchema.extend({ runId: z.string().min(1) });
const dataset = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  ownerUserId: z.string(),
  agentId: z.string().nullable(),
  name: z.string(),
  description: z.string(),
  source: z.string(),
  cases: z.array(openObjectSchema),
  runCount: z.number().int(),
  latestRun: openObjectSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
const run = z.looseObject({
  id: z.string(),
  datasetId: z.string(),
  modelRoutingId: z.string(),
  status: z.string(),
  totalCases: z.number().int(),
  passedCases: z.number().int(),
  passRate: z.number(),
  avgScore: z.number(),
  results: z.array(openObjectSchema),
});
export const evaluationContracts = defineContracts([
  projectRoute({
    method: "get", path: "/evaluations/datasets", operationId: "listEvaluationDatasets",
    summary: "List Agent Evaluation datasets and available inputs", tags,
    request: { query: z.object({ agentId: z.string().optional() }) },
    responses: { 200: response("Datasets, candidate trajectories, model routings, and personas", z.object({
      datasets: z.array(dataset),
      approvedTrajectories: z.array(openObjectSchema),
      modelRoutings: z.array(z.object({
        id: z.string(), name: z.string(), mode: z.string(), isDefault: z.boolean(),
      })),
      personas: z.array(z.object({
        id: z.string(), name: z.string(), roleLabel: z.string(), systemPrompt: z.string(),
      })),
    })) },
  }),
  projectRoute({
    method: "post", path: "/evaluations/datasets", operationId: "createEvaluationDataset",
    summary: "Create or import an Agent Evaluation dataset", tags,
    request: { body: createDatasetSchema },
    responses: { 201: response("Created Evaluation dataset", dataset) },
  }),
  projectRoute({
    method: "patch", path: "/evaluations/datasets/{datasetId}", operationId: "updateEvaluationDataset",
    summary: "Update an Agent Evaluation dataset", tags,
    request: { params: datasetParams, body: updateDatasetSchema },
    responses: { 200: response("Updated Evaluation dataset", dataset) },
  }),
  projectRoute({
    method: "delete", path: "/evaluations/datasets/{datasetId}", operationId: "deleteEvaluationDataset",
    summary: "Delete an Agent Evaluation dataset", tags,
    request: { params: datasetParams },
    responses: { 200: response("Dataset deleted", z.object({ id: z.string(), deleted: z.literal(true) })) },
  }),
  projectRoute({
    method: "get", path: "/evaluations/runs", operationId: "listEvaluationRuns",
    summary: "List Agent Evaluation runs", tags,
    request: { query: z.object({ datasetId: z.string().optional() }) },
    responses: { 200: response("Evaluation runs", z.object({ runs: z.array(run) })) },
  }),
  projectRoute({
    method: "post", path: "/evaluations/runs", operationId: "runEvaluation",
    summary: "Run an Agent Evaluation against a dataset", tags,
    request: { body: runEvalSchema },
    responses: { 201: response("Completed Evaluation run and case results", run) },
  }),
  projectRoute({
    method: "get", path: "/evaluations/runs/{runId}/export", operationId: "exportEvaluationRun",
    summary: "Export an Agent Evaluation run as ATIF JSON Lines", tags,
    request: { params: runParams },
    responses: { 200: response("ATIF Evaluation export", z.string(), "application/x-ndjson") },
  }),
]);
