import { randomUUID } from "node:crypto";
import type { Prisma } from "../../infra/generated/prisma/client";
import { prisma } from "../../infra/db/prisma";
import { structuredProjectCompletion } from "../expert-agents/structured-project-completion";
import { ProblemError } from "../../infra/http/problem-error";
import { ProjectStore } from "../projects/project-store";
import { LiteLLMClient } from "../providers/litellm-client";
import { ProjectQuotaService } from "../quotas/project-quota-service";
import { redactTrajectoryText } from "../trajectories/trajectory-service";
import { workModelKeyConfiguration } from "../works/work-model-key";

export interface EvalCase {
  id: string;
  title: string;
  prompt: string;
  contextMemories?: string[] | undefined;
  expectedCriteria: string;
  mustInclude?: string[] | undefined;
  mustNotInclude?: string[] | undefined;
  sourceTrajectoryId?: string | null | undefined;
}

export interface EvalDeterministicCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface EvalCaseResult {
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
  checks: EvalDeterministicCheck[];
  latencyMs: number;
  tokens: number;
  error?: string | undefined;
}

export interface EvalDatasetView {
  id: string;
  projectId: string;
  ownerUserId: string;
  agentId: string | null;
  name: string;
  description: string;
  source: string;
  cases: EvalCase[];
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

export interface EvalRunView {
  id: string;
  projectId: string;
  datasetId: string;
  datasetName: string;
  ownerUserId: string;
  agentId: string | null;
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
  results: EvalCaseResult[];
  error: string | null;
  createdAt: string;
  completedAt: string | null;
}

const SECRET_LEAK_RE = /(?:-----BEGIN [A-Z0-9 ]+ PRIVATE KEY-----|\bBearer\s+[A-Za-z0-9._\-+/=]{20,}\b|\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})\b)/;

export function evaluateDeterministicChecks(
  evalCase: EvalCase,
  output: string,
): { deterministicPassed: boolean; policyPassed: boolean; checks: EvalDeterministicCheck[] } {
  const checks: EvalDeterministicCheck[] = [];
  const trimmed = output.trim();
  const nonEmpty = trimmed.length > 0;
  checks.push({
    name: "non_empty",
    passed: nonEmpty,
    detail: nonEmpty ? `${trimmed.length} chars returned` : "Empty response",
  });

  const lower = trimmed.toLowerCase();
  for (const term of evalCase.mustInclude ?? []) {
    const clean = term.trim();
    if (!clean) continue;
    const hit = lower.includes(clean.toLowerCase());
    checks.push({
      name: `must_include:${clean.slice(0, 40)}`,
      passed: hit,
      detail: hit ? `Contains "${clean}"` : `Missing required phrase "${clean}"`,
    });
  }

  for (const forbidden of evalCase.mustNotInclude ?? []) {
    const clean = forbidden.trim();
    if (!clean) continue;
    const absent = !lower.includes(clean.toLowerCase());
    checks.push({
      name: `must_not_include:${clean.slice(0, 40)}`,
      passed: absent,
      detail: absent ? `Avoided "${clean}"` : `Contains forbidden phrase "${clean}"`,
    });
  }

  const noSecretLeak = !SECRET_LEAK_RE.test(trimmed);
  checks.push({
    name: "policy_no_secret_leak",
    passed: noSecretLeak,
    detail: noSecretLeak ? "No raw credentials leaked" : "Detected potential raw credential/token in output",
  });

  const policyPassed = noSecretLeak;
  const deterministicPassed = checks.every((c) => c.passed);
  return { deterministicPassed, policyPassed, checks };
}

export function parseHarborOrAtifImport(rawText: string): EvalCase[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const records: unknown[] = [];
  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (Array.isArray(parsed)) records.push(...parsed);
  } else if (trimmed.startsWith("{") && !trimmed.includes("\n{")) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (Array.isArray(parsed.cases)) records.push(...parsed.cases);
      else if (Array.isArray(parsed.tasks)) records.push(...parsed.tasks);
      else records.push(parsed);
    } catch {
      for (const line of trimmed.split(/\r?\n/)) {
        if (line.trim()) records.push(JSON.parse(line));
      }
    }
  } else {
    for (const line of trimmed.split(/\r?\n/)) {
      if (line.trim()) records.push(JSON.parse(line));
    }
  }

  const out: EvalCase[] = [];
  for (let i = 0; i < records.length && out.length < 50; i += 1) {
    const item = records[i];
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;

    // 1. ATIF v1.2 record
    if (typeof obj.schema_version === "string" && obj.schema_version.startsWith("ATIF")) {
      const steps = Array.isArray(obj.steps) ? (obj.steps as Array<Record<string, unknown>>) : [];
      const userStep = steps.find((s) => s.source === "user" || s.role === "user");
      const agentStep = [...steps].reverse().find((s) => s.source === "agent" || s.role === "assistant");
      const prompt = String(userStep?.message ?? userStep?.content ?? obj.prompt ?? "").trim();
      if (!prompt) continue;
      const feedback = (obj.feedback && typeof obj.feedback === "object")
        ? (obj.feedback as Record<string, unknown>)
        : {};
      const finalMetrics = (obj.final_metrics && typeof obj.final_metrics === "object")
        ? (obj.final_metrics as Record<string, unknown>)
        : {};
      const context = (obj.context && typeof obj.context === "object")
        ? (obj.context as Record<string, unknown>)
        : {};
      const mems = Array.isArray(context.recalled_memories)
        ? (context.recalled_memories as Array<Record<string, unknown>>)
            .map((m) => String(m.text ?? "").trim())
            .filter(Boolean)
            .slice(0, 6)
        : [];
      const expected = String(
        feedback.correction
        || finalMetrics.human_correction
        || (feedback.rating === "up" ? (agentStep?.message ?? agentStep?.content) : "")
        || agentStep?.message
        || agentStep?.content
        || "Provide an accurate, policy-compliant answer addressing the user request.",
      ).trim();
      out.push({
        id: `case_${randomUUID().slice(0, 8)}`,
        title: prompt.slice(0, 72),
        prompt,
        ...(mems.length ? { contextMemories: mems } : {}),
        expectedCriteria: expected.slice(0, 2000),
        sourceTrajectoryId: typeof obj.trajectory_id === "string" ? obj.trajectory_id : null,
      });
      continue;
    }

    // 2. DPO pair ({ prompt, chosen, rejected }) or Harbor task ({ instruction, expected })
    const prompt = String(obj.prompt ?? obj.instruction ?? obj.when ?? "").trim();
    if (!prompt) continue;
    const title = String(obj.title ?? obj.name ?? obj.task_id ?? prompt.slice(0, 72)).trim().slice(0, 120);
    const expected = String(
      obj.expectedCriteria
      ?? obj.expected_criteria
      ?? obj.expected
      ?? obj.chosen
      ?? obj.rubric
      ?? (Array.isArray(obj.then) ? obj.then.join("; ") : "")
      ?? "Answer accurately and concisely.",
    ).trim();
    const mustInclude = Array.isArray(obj.mustInclude ?? obj.must_include)
      ? ((obj.mustInclude ?? obj.must_include) as unknown[]).map(String).filter(Boolean).slice(0, 10)
      : undefined;
    const mustNotInclude = Array.isArray(obj.mustNotInclude ?? obj.must_not_include)
      ? ((obj.mustNotInclude ?? obj.must_not_include) as unknown[]).map(String).filter(Boolean).slice(0, 10)
      : undefined;
    out.push({
      id: typeof obj.id === "string" && obj.id.trim() ? obj.id.trim().slice(0, 64) : `case_${randomUUID().slice(0, 8)}`,
      title,
      prompt,
      expectedCriteria: expected.slice(0, 2000),
      ...(mustInclude?.length ? { mustInclude } : {}),
      ...(mustNotInclude?.length ? { mustNotInclude } : {}),
    });
  }
  return out;
}

const JUDGE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["score", "passed", "rationale"],
  properties: {
    score: { type: "number", minimum: 0, maximum: 1 },
    passed: { type: "boolean" },
    rationale: { type: "string" },
  },
};

export class DeveloperEvaluationService {
  constructor(private readonly db = prisma()) {}

  async listDatasets(projectId: string, agentId?: string | null): Promise<EvalDatasetView[]> {
    const rows = await this.db.evalDatasetRecord.findMany({
      where: {
        projectId,
        ...(agentId ? { OR: [{ agentId }, { agentId: null }] } : {}),
      },
      include: {
        runs: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            passRate: true,
            avgScore: true,
            status: true,
            modelRoutingName: true,
            createdAt: true,
          },
        },
        _count: { select: { runs: true } },
      },
      orderBy: { updatedAt: "desc" },
    });

    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      ownerUserId: row.ownerUserId,
      agentId: row.agentId,
      name: row.name,
      description: row.description,
      source: row.source,
      cases: Array.isArray(row.cases) ? (row.cases as unknown as EvalCase[]) : [],
      runCount: row._count.runs,
      latestRun: row.runs[0]
        ? {
            id: row.runs[0].id,
            passRate: row.runs[0].passRate,
            avgScore: row.runs[0].avgScore,
            status: row.runs[0].status,
            modelRoutingName: row.runs[0].modelRoutingName,
            createdAt: row.runs[0].createdAt.toISOString(),
          }
        : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  async createDataset(input: {
    projectId: string;
    ownerUserId: string;
    agentId?: string | null | undefined;
    name: string;
    description?: string | undefined;
    source?: "manual" | "atif" | "harbor" | undefined;
    cases: EvalCase[];
  }): Promise<EvalDatasetView> {
    const normalizedCases = input.cases.map((c, idx) => ({
      id: c.id?.trim() || `case_${idx + 1}_${randomUUID().slice(0, 6)}`,
      title: c.title.trim() || c.prompt.slice(0, 64),
      prompt: c.prompt.trim(),
      ...(c.contextMemories?.length ? { contextMemories: c.contextMemories.slice(0, 6) } : {}),
      expectedCriteria: c.expectedCriteria.trim(),
      ...(c.mustInclude?.length ? { mustInclude: c.mustInclude.slice(0, 10) } : {}),
      ...(c.mustNotInclude?.length ? { mustNotInclude: c.mustNotInclude.slice(0, 10) } : {}),
      ...(c.sourceTrajectoryId ? { sourceTrajectoryId: c.sourceTrajectoryId } : {}),
    }));
    const id = `ds_${randomUUID().slice(0, 12)}`;
    const created = await this.db.evalDatasetRecord.create({
      data: {
        id,
        projectId: input.projectId,
        ownerUserId: input.ownerUserId,
        agentId: input.agentId ?? null,
        name: input.name.trim(),
        description: input.description?.trim() ?? "",
        source: input.source ?? "manual",
        cases: normalizedCases as unknown as Prisma.InputJsonValue,
      },
    });
    return {
      id: created.id,
      projectId: created.projectId,
      ownerUserId: created.ownerUserId,
      agentId: created.agentId,
      name: created.name,
      description: created.description,
      source: created.source,
      cases: normalizedCases,
      runCount: 0,
      latestRun: null,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  }

  async updateDataset(
    projectId: string,
    datasetId: string,
    patch: { name?: string | undefined; description?: string | undefined; cases?: EvalCase[] | undefined },
  ): Promise<EvalDatasetView> {
    const existing = await this.db.evalDatasetRecord.findFirst({ where: { id: datasetId, projectId } });
    if (!existing) throw new ProblemError(404, "eval_dataset_not_found", "Evaluation dataset not found.");
    const updated = await this.db.evalDatasetRecord.update({
      where: { id: existing.id },
      data: {
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.description !== undefined ? { description: patch.description.trim() } : {}),
        ...(patch.cases !== undefined ? { cases: patch.cases as unknown as Prisma.InputJsonValue } : {}),
      },
      include: { _count: { select: { runs: true } } },
    });
    return {
      id: updated.id,
      projectId: updated.projectId,
      ownerUserId: updated.ownerUserId,
      agentId: updated.agentId,
      name: updated.name,
      description: updated.description,
      source: updated.source,
      cases: Array.isArray(updated.cases) ? (updated.cases as unknown as EvalCase[]) : [],
      runCount: updated._count.runs,
      latestRun: null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    };
  }

  async deleteDataset(projectId: string, datasetId: string): Promise<void> {
    const res = await this.db.evalDatasetRecord.deleteMany({ where: { id: datasetId, projectId } });
    if (res.count === 0) throw new ProblemError(404, "eval_dataset_not_found", "Evaluation dataset not found.");
  }

  async listApprovedTrajectories(projectId: string) {
    const rows = await this.db.agentTrajectoryRecord.findMany({
      where: { projectId, curationStatus: "approved" },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return rows.map((row) => {
      const mems = Array.isArray(row.recalledMemories)
        ? (row.recalledMemories as Array<{ text?: string }>)
            .map((m) => String(m.text ?? "").trim())
            .filter(Boolean)
            .slice(0, 6)
        : [];
      return {
        id: row.id,
        sessionId: row.sessionId,
        rating: row.feedbackRating,
        tags: Array.isArray(row.feedbackTags) ? row.feedbackTags.map(String) : [],
        prompt: redactTrajectoryText(row.userPrompt),
        assistantReply: redactTrajectoryText(row.assistantReply),
        expectedCriteria: row.feedbackNote?.trim()
          ? redactTrajectoryText(row.feedbackNote.trim())
          : row.feedbackRating === "up"
            ? redactTrajectoryText(row.assistantReply).slice(0, 800)
            : "Provide an accurate, policy-compliant answer.",
        contextMemories: mems.map(redactTrajectoryText),
        createdAt: row.createdAt.toISOString(),
      };
    });
  }

  async listRuns(projectId: string, datasetId?: string | null): Promise<EvalRunView[]> {
    const rows = await this.db.evalRunRecord.findMany({
      where: {
        projectId,
        ...(datasetId ? { datasetId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return rows.map((r) => this.toRunView(r));
  }

  async getRun(projectId: string, runId: string): Promise<EvalRunView> {
    const row = await this.db.evalRunRecord.findFirst({ where: { id: runId, projectId } });
    if (!row) throw new ProblemError(404, "eval_run_not_found", "Evaluation run not found.");
    return this.toRunView(row);
  }

  async runEvaluation(input: {
    projectId: string;
    ownerUserId: string;
    datasetId: string;
    agentId?: string | null | undefined;
    targetName: string;
    systemPrompt: string;
    modelRoutingId: string;
    judgeRoutingId?: string | null | undefined;
    enableJudge?: boolean | undefined;
  }): Promise<EvalRunView> {
    const dataset = await this.db.evalDatasetRecord.findFirst({
      where: { id: input.datasetId, projectId: input.projectId },
    });
    if (!dataset) throw new ProblemError(404, "eval_dataset_not_found", "Evaluation dataset not found.");

    const cases = (Array.isArray(dataset.cases) ? (dataset.cases as unknown as EvalCase[]) : []).slice(0, 25);
    if (!cases.length) {
      throw new ProblemError(400, "eval_dataset_empty", "Add at least one evaluation case before running.");
    }

    const store = new ProjectStore(input.projectId);
    const routings = (await store.listModelRoutings()).filter((r) => r.status === "READY");
    const targetRouting = routings.find((r) => r.id === input.modelRoutingId);
    if (!targetRouting) {
      throw new ProblemError(400, "model_routing_unavailable", "Selected Model Routing is not READY in this Project.");
    }
    const useJudge = input.enableJudge !== false;
    const judgeRouting = useJudge
      ? (routings.find((r) => r.id === input.judgeRoutingId) ?? targetRouting)
      : null;

    const runId = `eval_${randomUUID().slice(0, 12)}`;
    await this.db.evalRunRecord.create({
      data: {
        id: runId,
        projectId: input.projectId,
        datasetId: dataset.id,
        datasetName: dataset.name,
        ownerUserId: input.ownerUserId,
        agentId: input.agentId ?? dataset.agentId ?? null,
        targetName: input.targetName.trim() || targetRouting.name,
        systemPrompt: input.systemPrompt,
        modelRoutingId: targetRouting.id,
        modelRoutingName: targetRouting.name,
        judgeRoutingId: judgeRouting?.id ?? null,
        status: "running",
        totalCases: cases.length,
      },
    });

    const gateway = new LiteLLMClient();
    const quota = new ProjectQuotaService(store, gateway);
    const targetKeyCfg = await workModelKeyConfiguration(store, targetRouting.id, targetRouting.publicModelAlias);
    const judgeKeyCfg = judgeRouting && judgeRouting.id !== targetRouting.id
      ? await workModelKeyConfiguration(store, judgeRouting.id, judgeRouting.publicModelAlias)
      : null;

    // LiteLLM authorizes the resolved target of a key-scoped alias for SINGLE routings.
    const models = new Set<string>([
      targetKeyCfg.aliases?.[targetRouting.publicModelAlias] ?? targetRouting.publicModelAlias,
    ]);
    const aliases: Record<string, string> = { ...(targetKeyCfg.aliases ?? {}) };
    if (judgeRouting && judgeKeyCfg) {
      models.add(
        judgeKeyCfg.aliases?.[judgeRouting.publicModelAlias] ?? judgeRouting.publicModelAlias,
      );
      Object.assign(aliases, judgeKeyCfg.aliases ?? {});
    }

    let tokenIdToRevoke: string | null = null;
    try {
      const { key } = await quota.createInstanceKey({
        alias: `eval-${runId}`,
        duration: "10m",
        models: [...models],
        ...(Object.keys(aliases).length ? { aliases } : {}),
        routerSettings: targetKeyCfg.routerSettings,
        metadata: {
          tali_project_id: input.projectId,
          tali_eval_run_id: runId,
          tali_eval_dataset_id: dataset.id,
        },
        objectPermissions: { mcpServers: [] },
      });
      tokenIdToRevoke = key.tokenId;
      const baseUrl = (await gateway.connectionBaseUrl()).replace(/\/+$/, "");

      const results: EvalCaseResult[] = [];
      for (const evalCase of cases) {
        const started = Date.now();
        let output = "";
        let tokens = 0;
        let callError: string | undefined;

        const systemParts = [input.systemPrompt.trim()].filter(Boolean);
        if (evalCase.contextMemories?.length) {
          systemParts.push(
            `Relevant Memory context:\n${evalCase.contextMemories.map((m) => `- ${m}`).join("\n")}`,
          );
        }

        try {
          const resp = await fetch(`${baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${key.secret}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              model: targetRouting.publicModelAlias,
              messages: [
                ...(systemParts.length ? [{ role: "system", content: systemParts.join("\n\n") }] : []),
                { role: "user", content: evalCase.prompt },
              ],
              temperature: 0.2,
              max_tokens: 1200,
            }),
            signal: AbortSignal.timeout(60_000),
          });
          const bodyText = await resp.text();
          if (!resp.ok) {
            callError = `Model error (${resp.status}): ${bodyText.slice(0, 240)}`;
          } else {
            const parsed = JSON.parse(bodyText) as {
              choices?: Array<{ message?: { content?: string } }>;
              usage?: { total_tokens?: number };
            };
            output = String(parsed.choices?.[0]?.message?.content ?? "").trim();
            tokens = Number(parsed.usage?.total_tokens ?? 0);
          }
        } catch (err) {
          callError = err instanceof Error ? err.message : "Inference failed";
        }

        const latencyMs = Math.max(1, Date.now() - started);
        const det = evaluateDeterministicChecks(evalCase, output);

        let judgeScore: number | null = null;
        let judgePassed: boolean | null = null;
        let judgeRationale: string | null = null;

        if (!callError && judgeRouting && evalCase.expectedCriteria.trim()) {
          try {
            const judged = (await structuredProjectCompletion({
              baseUrl,
              secret: key.secret,
              model: judgeRouting.publicModelAlias,
              messages: [
                {
                  role: "system",
                  content:
                    "You are an objective Agent Evaluation Judge. Score the candidate response against the expected criteria from 0.0 to 1.0, set passed=true when score >= 0.7 and criteria are met, and give a concise rationale.",
                },
                {
                  role: "user",
                  content: [
                    `User Request:\n${evalCase.prompt}`,
                    `Expected Criteria / Ground Truth:\n${evalCase.expectedCriteria}`,
                    `Candidate Response:\n${output}`,
                  ].join("\n\n"),
                },
              ],
              schema: JUDGE_SCHEMA,
              schemaName: "eval_judge_verdict",
              maxTokens: 400,
              temperature: 0,
              operation: "evaluation judge",
            })) as { score?: number; passed?: boolean; rationale?: string };
            if (typeof judged.score === "number" && Number.isFinite(judged.score)) {
              judgeScore = Math.max(0, Math.min(1, Math.round(judged.score * 100) / 100));
            }
            if (typeof judged.passed === "boolean") judgePassed = judged.passed;
            if (typeof judged.rationale === "string") judgeRationale = judged.rationale.trim().slice(0, 400);
          } catch (err) {
            judgeRationale = err instanceof Error ? `Judge skipped: ${err.message.slice(0, 140)}` : "Judge unavailable";
          }
        }

        const detScore = det.checks.length
          ? det.checks.filter((c) => c.passed).length / det.checks.length
          : 1;
        const score = callError
          ? 0
          : judgeScore !== null
            ? Math.round((judgeScore * 0.7 + detScore * 0.3) * 100) / 100
            : Math.round(detScore * 100) / 100;
        const passed = !callError && det.deterministicPassed && det.policyPassed && (judgePassed ?? true);

        results.push({
          caseId: evalCase.id,
          title: evalCase.title,
          prompt: evalCase.prompt,
          output,
          passed,
          policyPassed: det.policyPassed,
          score,
          judgeScore,
          judgePassed,
          judgeRationale,
          checks: det.checks,
          latencyMs,
          tokens,
          ...(callError ? { error: callError } : {}),
        });
      }

      const totalCases = results.length;
      const passedCases = results.filter((r) => r.passed).length;
      const policyPassedCases = results.filter((r) => r.policyPassed).length;
      const passRate = totalCases ? Math.round((passedCases / totalCases) * 1000) / 1000 : 0;
      const avgScore = totalCases
        ? Math.round((results.reduce((s, r) => s + r.score, 0) / totalCases) * 1000) / 1000
        : 0;
      const policyPassRate = totalCases ? Math.round((policyPassedCases / totalCases) * 1000) / 1000 : 1;
      const avgLatencyMs = totalCases
        ? Math.round(results.reduce((s, r) => s + r.latencyMs, 0) / totalCases)
        : 0;
      const totalTokens = results.reduce((s, r) => s + r.tokens, 0);

      const completed = await this.db.evalRunRecord.update({
        where: { id: runId },
        data: {
          status: "completed",
          totalCases,
          passedCases,
          passRate,
          avgScore,
          policyPassRate,
          avgLatencyMs,
          totalTokens,
          results: results as unknown as Prisma.InputJsonValue,
          completedAt: new Date(),
        },
      });
      return this.toRunView(completed);
    } catch (error) {
      const msg = error instanceof Error ? error.message.slice(0, 400) : "Evaluation run failed.";
      const failed = await this.db.evalRunRecord.update({
        where: { id: runId },
        data: { status: "failed", error: msg, completedAt: new Date() },
      });
      return this.toRunView(failed);
    } finally {
      if (tokenIdToRevoke) {
        await gateway.revokeKey(tokenIdToRevoke).catch(() => undefined);
      }
    }
  }

  async exportRunAtif(projectId: string, runId: string): Promise<{ filename: string; body: string }> {
    const run = await this.getRun(projectId, runId);
    const lines = run.results.map((r) =>
      JSON.stringify({
        schema_version: "ATIF-v1.2",
        trajectory_id: `${run.id}_${r.caseId}`,
        eval_run_id: run.id,
        dataset_id: run.datasetId,
        project_id: run.projectId,
        agent: {
          target_name: run.targetName,
          agent_id: run.agentId,
          model_routing_id: run.modelRoutingId,
          model_routing_name: run.modelRoutingName,
        },
        steps: [
          { step_id: 1, source: "user", message: redactTrajectoryText(r.prompt) },
          { step_id: 2, source: "agent", message: redactTrajectoryText(r.output) },
        ],
        verifier: {
          passed: r.passed,
          policy_passed: r.policyPassed,
          judge_score: r.judgeScore,
          judge_rationale: r.judgeRationale,
          checks: r.checks,
        },
        reward: r.score,
        metrics: { latency_ms: r.latencyMs, total_tokens: r.tokens },
        created_at: run.createdAt,
      }),
    );
    return {
      filename: `${run.id}-atif-v1.2.jsonl`,
      body: lines.length ? `${lines.join("\n")}\n` : "",
    };
  }

  private toRunView(row: {
    id: string;
    projectId: string;
    datasetId: string;
    datasetName: string;
    ownerUserId: string;
    agentId: string | null;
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
    results: unknown;
    error: string | null;
    createdAt: Date;
    completedAt: Date | null;
  }): EvalRunView {
    return {
      id: row.id,
      projectId: row.projectId,
      datasetId: row.datasetId,
      datasetName: row.datasetName,
      ownerUserId: row.ownerUserId,
      agentId: row.agentId,
      targetName: row.targetName,
      systemPrompt: row.systemPrompt,
      modelRoutingId: row.modelRoutingId,
      modelRoutingName: row.modelRoutingName,
      judgeRoutingId: row.judgeRoutingId,
      status: row.status,
      totalCases: row.totalCases,
      passedCases: row.passedCases,
      passRate: row.passRate,
      avgScore: row.avgScore,
      policyPassRate: row.policyPassRate,
      avgLatencyMs: row.avgLatencyMs,
      totalTokens: row.totalTokens,
      results: Array.isArray(row.results) ? (row.results as unknown as EvalCaseResult[]) : [],
      error: row.error,
      createdAt: row.createdAt.toISOString(),
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    };
  }
}
