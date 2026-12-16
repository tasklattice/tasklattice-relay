import { requireSuccessfulResponse } from "@/i18n/request-problem";

export interface EvalCaseItem {
  id: string;
  title: string;
  prompt: string;
  contextMemories?: string[] | undefined;
  expectedCriteria: string;
  mustInclude?: string[] | undefined;
  mustNotInclude?: string[] | undefined;
  sourceTrajectoryId?: string | null | undefined;
}

export interface EvalDatasetItem {
  id: string;
  projectId: string;
  ownerUserId: string;
  agentId: string | null;
  name: string;
  description: string;
  source: string;
  cases: EvalCaseItem[];
  runCount: number;
  latestRun: {
    id: string;
    passRate: number;
    avgScore: number;
    status: string;
    modelRoutingName: string;
    createdAt: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovedTrajectoryForEval {
  id: string;
  sessionId: string;
  rating: string | null;
  tags: string[];
  prompt: string;
  assistantReply: string;
  expectedCriteria: string;
  contextMemories: string[];
  createdAt: string;
}

export interface DatasetsResponse {
  datasets: EvalDatasetItem[];
  approvedTrajectories: ApprovedTrajectoryForEval[];
  modelRoutings: Array<{ id: string; name: string; mode: string; isDefault: boolean }>;
  personas: Array<{ id: string; name: string; roleLabel: string; systemPrompt: string }>;
}

export interface EvalCaseResultItem {
  caseId: string;
  title: string;
  prompt: string;
  output: string;
  passed: boolean;
  policyPassed: boolean;
  score: number;
  judgeScore: number | null;
  judgePassed: boolean | null;
  judgeRationale: string | null;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  latencyMs: number;
  tokens: number;
  error?: string;
}

export interface EvalRunItem {
  id: string;
  projectId: string;
  datasetId: string;
  datasetName: string;
  targetName: string;
  systemPrompt: string;
  modelRoutingId: string;
  modelRoutingName: string;
  judgeRoutingId: string | null;
  status: string;
  totalCases: number;
  passedCases: number;
  passRate: number;
  avgScore: number;
  policyPassRate: number;
  avgLatencyMs: number;
  totalTokens: number;
  results: EvalCaseResultItem[];
  error: string | null;
  createdAt: string;
  completedAt: string | null;
}

export type RowFilter = "all" | "failures" | "changed";

export interface EvalMatrixRow {
  evalCase: EvalCaseItem;
  index: number;
  cells: Array<EvalCaseResultItem | undefined>;
  hasFailure: boolean;
  hasChanged: boolean;
}

export interface InspectCellState {
  evalCase: EvalCaseItem;
  run: EvalRunItem;
  result: EvalCaseResultItem;
  prevRun?: EvalRunItem | undefined;
  prevResult?: EvalCaseResultItem | undefined;
}

export interface RunEvaluationDraft {
  baseRun: EvalRunItem | null;
  targetName: string;
  systemPrompt: string;
  routingId: string;
  judgeRoutingId: string;
}

export interface RunEvaluationPayload {
  targetName: string;
  systemPrompt: string;
  modelRoutingId: string;
  enableJudge: boolean;
  judgeRoutingId: string;
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init });
  await requireSuccessfulResponse(res);
  return (await res.json()) as T;
}

export function splitCsv(raw: string): string[] {
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

export function formatCheckLabel(name: string): string {
  if (name === "policy_no_secret_leak") return "no_secret_leak";
  if (name.startsWith("must_include:")) return `+${name.slice("must_include:".length)}`;
  if (name.startsWith("must_not_include:")) return `-${name.slice("must_not_include:".length)}`;
  return name;
}
