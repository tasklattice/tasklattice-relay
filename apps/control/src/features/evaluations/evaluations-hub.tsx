import { RequestProblem, requireSuccessfulResponse, translateRequestProblem } from "@/i18n/request-problem";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useTranslation } from "react-i18next";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Brain,
  Check,
  CheckCircle2,
  CircleAlert,
  Download,
  FileCode2,
  FileUp,
  FlaskConical,
  GitBranch,
  LoaderCircle,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { cn } from "@/lib/utils";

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

interface DatasetsResponse {
  datasets: EvalDatasetItem[];
  approvedTrajectories: ApprovedTrajectoryForEval[];
  modelRoutings: Array<{ id: string; name: string; mode: string; isDefault: boolean }>;
  personas: Array<{ id: string; name: string; roleLabel: string; systemPrompt: string }>;
}

interface EvalCaseResultItem {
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

type RowFilter = "all" | "failures" | "changed";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...init });
  await requireSuccessfulResponse(res);
  return (await res.json()) as T;
}

function splitCsv(raw: string): string[] {
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function formatCheckLabel(name: string): string {
  if (name === "policy_no_secret_leak") return "no_secret_leak";
  if (name.startsWith("must_include:")) return `+${name.slice("must_include:".length)}`;
  if (name.startsWith("must_not_include:")) return `-${name.slice("must_not_include:".length)}`;
  return name;
}

export function DeveloperEvaluationsHub({ projectId }: { projectId: string }) {
  const { formatDateTime: formatPlatformDateTime, formatNumber } = usePlatformFormatting();
  const pct = (value: number) => formatNumber(value, { style: "percent", maximumFractionDigits: 0 });
  const fmtSec = (ms: number) => ms >= 1000
    ? formatNumber(ms / 1000, { style: "unit", unit: "second", maximumFractionDigits: 1 })
    : formatNumber(ms, { style: "unit", unit: "millisecond" });
  const score = (value: number) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const { t } = useTranslation("evaluations");
  const { t: tRequest } = useTranslation("common");
  const errorText = (error: unknown) => {
    if (error instanceof RequestProblem) {
      if (error.code === "eval_dataset_not_found") return t("datasetNotFound");
      if (error.code === "eval_run_not_found") return t("runNotFound");
      if (error.code === "eval_suite_required") return t("chooseSuite");
      if (error.code === "eval_dataset_empty") return t("datasetEmpty");
      if (error.code === "model_routing_unavailable") return t("routingUnavailable");
    }
    return translateRequestProblem(error, tRequest);
  };
  const queryClient = useQueryClient();
  const permissions = useProjectPermissions();
  const canEdit = permissions.canCreateAgents;
  const apiBase = `/api/v1/projects/${encodeURIComponent(projectId)}/evaluations`;

  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(null);
  const [rowFilter, setRowFilter] = useState<RowFilter>("all");
  const [notice, setNotice] = useState<string | null>(null);

  // Inspector drawers (right-side EntitySheet)
  const [inspectCell, setInspectCell] = useState<{
    evalCase: EvalCaseItem;
    run: EvalRunItem;
    result: EvalCaseResultItem;
    prevRun?: EvalRunItem | undefined;
    prevResult?: EvalCaseResultItem | undefined;
  } | null>(null);
  const [inspectRun, setInspectRun] = useState<EvalRunItem | null>(null);

  // Mutation drawers (all right-side EntitySheet)
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const [importOpen, setImportOpen] = useState(false);
  const [importName, setImportName] = useState("");
  const [importText, setImportText] = useState("");

  const [atifPickerOpen, setAtifPickerOpen] = useState(false);
  const [pickedTrajIds, setPickedTrajIds] = useState<string[]>([]);

  const [addCaseOpen, setAddCaseOpen] = useState(false);
  const [caseTitle, setCaseTitle] = useState("");
  const [casePrompt, setCasePrompt] = useState("");
  const [caseCriteria, setCaseCriteria] = useState("");
  const [caseMustInclude, setCaseMustInclude] = useState("");
  const [caseMustNotInclude, setCaseMustNotInclude] = useState("");

  const [deleteDatasetTarget, setDeleteDatasetTarget] = useState<EvalDatasetItem | null>(null);
  const [deleteCaseTarget, setDeleteCaseTarget] = useState<EvalCaseItem | null>(null);

  // Run Evaluation drawer
  const [runOpen, setRunOpen] = useState(false);
  const [runBaseRun, setRunBaseRun] = useState<EvalRunItem | null>(null);
  const [runTargetName, setRunTargetName] = useState("");
  const [runSystemPrompt, setRunSystemPrompt] = useState("");
  const [runRoutingId, setRunRoutingId] = useState("");
  const [runEnableJudge, setRunEnableJudge] = useState(true);
  const [runJudgeRoutingId, setRunJudgeRoutingId] = useState("");

  const datasetsQuery = useQuery({
    queryKey: ["developer-eval-datasets", projectId],
    queryFn: ({ signal }) => fetchJson<DatasetsResponse>(`${apiBase}/datasets`, { signal }),
  });

  const runsQuery = useQuery({
    queryKey: ["developer-eval-runs", projectId],
    queryFn: ({ signal }) => fetchJson<{ runs: EvalRunItem[] }>(`${apiBase}/runs`, { signal }),
  });

  const datasets = datasetsQuery.data?.datasets ?? [];
  const approvedTrajectories = datasetsQuery.data?.approvedTrajectories ?? [];
  const routings = datasetsQuery.data?.modelRoutings ?? [];
  const personas = datasetsQuery.data?.personas ?? [];
  const allRuns = runsQuery.data?.runs ?? [];

  const activeDataset = useMemo(
    () => datasets.find((d) => d.id === selectedDatasetId) ?? datasets[0] ?? null,
    [datasets, selectedDatasetId],
  );

  // Runs belonging to the active suite, ordered oldest -> newest left-to-right (up to last 6 columns)
  const suiteRuns = useMemo(() => {
    if (!activeDataset) return [];
    const matching = allRuns.filter((r) => r.datasetId === activeDataset.id);
    return [...matching].reverse().slice(-6);
  }, [allRuns, activeDataset]);

  // Quick lookup: runId -> Map<caseId, EvalCaseResultItem>
  const resultMapByRun = useMemo(() => {
    const outer = new Map<string, Map<string, EvalCaseResultItem>>();
    for (const run of suiteRuns) {
      const inner = new Map<string, EvalCaseResultItem>();
      for (const r of run.results) inner.set(r.caseId, r);
      outer.set(run.id, inner);
    }
    return outer;
  }, [suiteRuns]);

  // Compute per-row metadata for Failures & Changed filters
  const rowMeta = useMemo(() => {
    if (!activeDataset) return [];
    return activeDataset.cases.map((evalCase, index) => {
      const cells = suiteRuns.map((run) => resultMapByRun.get(run.id)?.get(evalCase.id));
      const hasFailure = cells.some((c) => c && !c.passed);
      let hasChanged = false;
      for (let i = 1; i < cells.length; i += 1) {
        const prev = cells[i - 1];
        const curr = cells[i];
        if (prev && curr && (prev.passed !== curr.passed || Math.abs(curr.score - prev.score) >= 0.05)) {
          hasChanged = true;
          break;
        }
      }
      return { evalCase, index, cells, hasFailure, hasChanged };
    });
  }, [activeDataset, suiteRuns, resultMapByRun]);

  const failureCount = useMemo(() => rowMeta.filter((r) => r.hasFailure).length, [rowMeta]);
  const changedCount = useMemo(() => rowMeta.filter((r) => r.hasChanged).length, [rowMeta]);

  const visibleRows = useMemo(() => {
    if (rowFilter === "failures") return rowMeta.filter((r) => r.hasFailure);
    if (rowFilter === "changed") return rowMeta.filter((r) => r.hasChanged);
    return rowMeta;
  }, [rowMeta, rowFilter]);

  // Summary delta between last two runs (when >= 2 runs exist)
  const latestDiff = useMemo(() => {
    if (suiteRuns.length < 2) return null;
    const prevRun = suiteRuns[suiteRuns.length - 2]!;
    const currRun = suiteRuns[suiteRuns.length - 1]!;
    const prevMap = resultMapByRun.get(prevRun.id);
    const currMap = resultMapByRun.get(currRun.id);
    let fixed = 0;
    let regressed = 0;
    for (const c of activeDataset?.cases ?? []) {
      const a = prevMap?.get(c.id);
      const b = currMap?.get(c.id);
      if (a && b) {
        if (!a.passed && b.passed) fixed += 1;
        if (a.passed && !b.passed) regressed += 1;
      }
    }
    return {
      prevRun,
      currRun,
      fixed,
      regressed,
      scoreDelta: currRun.avgScore - prevRun.avgScore,
    };
  }, [suiteRuns, resultMapByRun, activeDataset]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["developer-eval-datasets", projectId] });
    void queryClient.invalidateQueries({ queryKey: ["developer-eval-runs", projectId] });
  };

  const createDatasetMutation = useMutation({
    mutationFn: (payload: {
      name: string;
      description?: string;
      source?: "manual" | "atif" | "harbor";
      cases?: EvalCaseItem[];
      importText?: string;
    }) =>
      fetchJson<EvalDatasetItem>(`${apiBase}/datasets`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: (created) => {
      setSelectedDatasetId(created.id);
      setCreateOpen(false);
      setImportOpen(false);
      setNewName("");
      setNewDesc("");
      setImportName("");
      setImportText("");
      setNotice(t("createdSuiteCases", { value1: created.name, value2: created.cases.length }));
      invalidate();
    },
  });

  const updateDatasetMutation = useMutation({
    mutationFn: ({ datasetId, cases }: { datasetId: string; cases: EvalCaseItem[] }) =>
      fetchJson<EvalDatasetItem>(`${apiBase}/datasets/${encodeURIComponent(datasetId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cases }),
      }),
    onSuccess: () => {
      setAddCaseOpen(false);
      setAtifPickerOpen(false);
      setDeleteCaseTarget(null);
      setCaseTitle("");
      setCasePrompt("");
      setCaseCriteria("");
      setCaseMustInclude("");
      setCaseMustNotInclude("");
      setPickedTrajIds([]);
      invalidate();
    },
  });

  const deleteDatasetMutation = useMutation({
    mutationFn: (datasetId: string) =>
      fetchJson(`${apiBase}/datasets/${encodeURIComponent(datasetId)}`, { method: "DELETE" }),
    onSuccess: () => {
      setDeleteDatasetTarget(null);
      setSelectedDatasetId(null);
      setNotice(t("suiteDeleted"));
      invalidate();
    },
  });

  const runEvalMutation = useMutation({
    mutationFn: () => {
      if (!activeDataset) throw new RequestProblem(400, "eval_suite_required");
      const defaultRouting = routings.find((r) => r.isDefault) ?? routings[0];
      const chosenRouting = runRoutingId || defaultRouting?.id || "";
      if (!chosenRouting) throw new RequestProblem(400, "model_routing_unavailable");
      return fetchJson<EvalRunItem>(`${apiBase}/runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          datasetId: activeDataset.id,
          targetName: runTargetName.trim() || `Version #${suiteRuns.length + 1}`,
          systemPrompt: runSystemPrompt,
          modelRoutingId: chosenRouting,
          enableJudge: runEnableJudge,
          ...(runEnableJudge && runJudgeRoutingId ? { judgeRoutingId: runJudgeRoutingId } : {}),
        }),
      });
    },
    onSuccess: (run) => {
      setRunOpen(false);
      setRunBaseRun(null);
      setRowFilter("all");
      setNotice(t("addedColumnPassed", { value1: run.targetName, value2: run.passedCases, value3: run.totalCases, value4: pct(run.passRate) }));
      invalidate();
    },
  });

  function openRunDrawer(seedRun?: EvalRunItem) {
    runEvalMutation.reset();
    const defaultRouting = routings.find((r) => r.isDefault) ?? routings[0];
    if (seedRun) {
      setRunBaseRun(seedRun);
      setRunTargetName(`${seedRun.targetName} (v${suiteRuns.length + 1})`);
      setRunSystemPrompt(seedRun.systemPrompt);
      setRunRoutingId(seedRun.modelRoutingId || defaultRouting?.id || "");
      setRunJudgeRoutingId(seedRun.judgeRoutingId || defaultRouting?.id || "");
    } else {
      setRunBaseRun(null);
      const latest = suiteRuns[suiteRuns.length - 1];
      const defaultPersona = personas[0];
      setRunTargetName(latest ? `Revision #${suiteRuns.length + 1}` : defaultPersona?.name ?? "Version #1");
      setRunSystemPrompt(latest?.systemPrompt ?? defaultPersona?.systemPrompt ?? "");
      setRunRoutingId(latest?.modelRoutingId || defaultRouting?.id || "");
      setRunJudgeRoutingId(latest?.judgeRoutingId || defaultRouting?.id || "");
    }
    setInspectCell(null);
    setInspectRun(null);
    setRunOpen(true);
  }

  function handleImportApprovedTrajectories() {
    if (!activeDataset || !pickedTrajIds.length) return;
    const existingIds = new Set(activeDataset.cases.map((c) => c.sourceTrajectoryId).filter(Boolean));
    const additions: EvalCaseItem[] = approvedTrajectories
      .filter((t) => pickedTrajIds.includes(t.id) && !existingIds.has(t.id))
      .map((t) => ({
        id: `atif_${t.id.slice(0, 10)}`,
        title: t.prompt.slice(0, 72),
        prompt: t.prompt,
        ...(t.contextMemories.length ? { contextMemories: t.contextMemories } : {}),
        expectedCriteria: t.expectedCriteria,
        sourceTrajectoryId: t.id,
      }));
    if (!additions.length) {
      setAtifPickerOpen(false);
      return;
    }
    updateDatasetMutation.mutate({
      datasetId: activeDataset.id,
      cases: [...activeDataset.cases, ...additions].slice(0, 50),
    });
    setNotice(t("addedTestCaseSFromApproved", { value1: additions.length }));
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("evaluations")}
        actions={
          canEdit ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9 gap-1.5"
                onClick={() => {
                  createDatasetMutation.reset();
                  setCreateOpen(true);
                }}
              >
                <Plus className="size-3.5" />
                New suite
              </Button>
              {activeDataset ? (
                <Button
                  type="button"
                  size="sm"
                  className="h-9 gap-1.5"
                  disabled={activeDataset.cases.length === 0 || routings.length === 0}
                  onClick={() => openRunDrawer()}
                >
                  <Play className="size-3.5" />
                  Run new version
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />

      {notice ? (
        <div className="flex items-center justify-between rounded-lg border border-primary/25 bg-primary/5 px-3.5 py-2 text-xs text-foreground">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-muted-foreground hover:text-foreground">
            {t("dismiss")}
          </button>
        </div>
      ) : null}

      {datasetsQuery.isPending ? (
        <div className="flex items-center justify-center py-16 text-xs text-muted-foreground">
          <LoaderCircle className="mr-2 size-4 animate-spin" />
          {t("loadingEvaluationSuites")}
        </div>
      ) : datasets.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card py-16 text-center">
          <FlaskConical className="size-8 text-muted-foreground/50" />
          <div className="max-w-md space-y-1">
            <p className="text-sm font-semibold text-foreground">{t("noEvaluationSuitesYet")}</p>
            <p className="text-xs text-muted-foreground">
              {t("addTestCasesAsRowsRun")}
            </p>
          </div>
          {canEdit ? (
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="size-3.5" />
                {t("createSuite")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setImportName(`Harbor Suite ${new Date().toISOString().slice(0, 10)}`);
                  createDatasetMutation.reset();
                  setImportOpen(true);
                }}
              >
                <FileUp className="size-3.5" />
                {t("importHarborAtif")}
              </Button>
            </div>
          ) : null}
        </div>
      ) : activeDataset ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card">
          {/* Suite & Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/20 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                aria-label={t("selectEvaluationSuite")}
                value={activeDataset.id}
                onChange={(e) => {
                  setSelectedDatasetId(e.target.value);
                  setRowFilter("all");
                }}
                className="h-8 max-w-[22rem] rounded-md border border-input bg-background px-2.5 text-xs font-semibold text-foreground"
              >
                {datasets.map((ds) => (
                  <option key={ds.id} value={ds.id}>
                    {ds.name} ({ds.cases.length} {t("cases")} {ds.runCount} {t("runs")}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center rounded-md border border-border bg-background p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setRowFilter("all")}
                  className={cn(
                    "rounded px-2.5 py-1 font-medium transition-colors",
                    rowFilter === "all" ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("all")} <span className="ml-0.5 font-mono text-[11px]">{rowMeta.length}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRowFilter("failures")}
                  className={cn(
                    "rounded px-2.5 py-1 font-medium transition-colors",
                    rowFilter === "failures"
                      ? "bg-destructive/10 text-destructive"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("failures")} <span className="ml-0.5 font-mono text-[11px]">{failureCount}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRowFilter("changed")}
                  className={cn(
                    "rounded px-2.5 py-1 font-medium transition-colors",
                    rowFilter === "changed"
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("changed")} <span className="ml-0.5 font-mono text-[11px]">{changedCount}</span>
                </button>
              </div>

              {latestDiff ? (
                <div className="hidden items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1 font-mono text-[11px] xl:inline-flex">
                  {latestDiff.fixed > 0 ? (
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      +{latestDiff.fixed} {t("fixed")}
                    </span>
                  ) : null}
                  {latestDiff.regressed > 0 ? (
                    <span className="font-semibold text-destructive">
                      {latestDiff.regressed} {t("regressed")}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">{t("0Regressions")}</span>
                  )}
                  <span className="text-border">|</span>
                  <span
                    className={cn(
                      "font-semibold",
                      latestDiff.scoreDelta >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-destructive",
                    )}
                  >
                    {latestDiff.scoreDelta >= 0 ? "+" : ""}
                    {Math.round(latestDiff.scoreDelta * 100)}{t("score")}
                  </span>
                </div>
              ) : null}
            </div>

            {canEdit ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => {
                    updateDatasetMutation.reset();
                    setAtifPickerOpen(true);
                  }}
                >
                  <Sparkles className="size-3.5 text-primary" />
                  {t("importAtif")}{approvedTrajectories.length})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => {
                    setImportName(`${activeDataset.name} (Imported)`);
                    createDatasetMutation.reset();
                    setImportOpen(true);
                  }}
                >
                  <FileUp className="size-3.5" />
                  {t("harborJsonl")}
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 text-muted-foreground hover:text-destructive"
                  aria-label={t("deleteDataset", { value1: activeDataset.name })}
                  onClick={() => {
                    deleteDatasetMutation.reset();
                    setDeleteDatasetTarget(activeDataset);
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ) : null}
          </div>

          {/* Promptfoo / Braintrust-style 2D Matrix Table */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-border bg-muted/30 align-top">
                  {/* Sticky Test Case Column Header */}
                  <th className="sticky left-0 z-20 w-[21rem] min-w-[19rem] border-r border-border bg-muted/95 px-4 py-3 backdrop-blur">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                        {t("testCase")}
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {visibleRows.length}/{activeDataset.cases.length}
                      </span>
                    </div>
                  </th>

                  {/* One Column per Run */}
                  {suiteRuns.map((run, colIdx) => {
                    const prevRun = colIdx > 0 ? suiteRuns[colIdx - 1] : undefined;
                    const passDelta = prevRun ? Math.round((run.passRate - prevRun.passRate) * 100) : null;
                    return (
                      <th
                        key={run.id}
                        className="min-w-[20rem] max-w-[24rem] border-r border-border px-4 py-3 font-normal"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                                  #{colIdx + 1}
                                </span>
                                <span className="truncate text-xs font-semibold text-foreground" title={run.targetName}>
                                  {run.targetName}
                                </span>
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                                {run.modelRoutingName}
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono">
                              <div
                                className={cn(
                                  "text-xs font-semibold",
                                  run.passRate >= 0.8
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-destructive",
                                )}
                              >
                                {formatNumber(run.passedCases)}/{formatNumber(run.totalCases)} ({pct(run.passRate)})
                              </div>
                              {passDelta !== null && passDelta !== 0 ? (
                                <div
                                  className={cn(
                                    "text-[10px] font-semibold",
                                    passDelta > 0
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-destructive",
                                  )}
                                >
                                  {passDelta > 0 ? t("value", { value1: passDelta }) : t("value2", { value1: passDelta })}
                                </div>
                              ) : null}
                            </div>
                          </div>

                          {/* Pass Rate Bar */}
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all",
                                run.passRate >= 0.99
                                  ? "bg-emerald-500"
                                  : run.passRate >= 0.8
                                    ? "bg-amber-500"
                                    : "bg-destructive",
                              )}
                              style={{ width: `${Math.max(4, Math.round(run.passRate * 100))}%` }}
                            />
                          </div>

                          {/* Metrics + Column Actions */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <span className="font-mono text-[10px] text-muted-foreground">
                              {t("score2")} {score(run.avgScore)} · {fmtSec(run.avgLatencyMs)}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setInspectRun(run)}
                                className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                                title={t("inspectSystemPromptAndRunMetadata")}
                              >
                                <FileCode2 className="size-3" />
                                {t("prompt")}
                              </button>
                              {canEdit ? (
                                <button
                                  type="button"
                                  onClick={() => openRunDrawer(run)}
                                  className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/5 px-1.5 py-0.5 text-[10px] font-medium text-primary hover:bg-primary/10"
                                  title={t("iteratePromptFromThisVersion")}
                                >
                                  <GitBranch className="size-3" />
                                  {t("iterate")}
                                </button>
                              ) : null}
                              <a
                                href={`${apiBase}/runs/${encodeURIComponent(run.id)}/export`}
                                download
                                className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                                title={t("exportAtifV12Jsonl")}
                              >
                                <Download className="size-3" />
                                ATIF
                              </a>
                            </div>
                          </div>
                        </div>
                      </th>
                    );
                  })}

                  {/* Ghost "+ Run new version" column when editable */}
                  {canEdit ? (
                    <th className="w-[11rem] min-w-[11rem] px-3 py-3 text-center align-middle font-normal">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 gap-1.5 border-dashed text-xs"
                        disabled={activeDataset.cases.length === 0 || routings.length === 0}
                        onClick={() => openRunDrawer()}
                      >
                        <Plus className="size-3.5" />
                        {t("addRun")}
                      </Button>
                    </th>
                  ) : null}
                </tr>
              </thead>

              <tbody className="divide-y divide-border">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={suiteRuns.length + (canEdit ? 2 : 1)}
                      className="px-6 py-12 text-center text-xs text-muted-foreground"
                    >
                      {activeDataset.cases.length === 0
                        ? t("noTestCasesInThisSuite")
                        : t("noTestCasesMatchThisFilter")}
                    </td>
                  </tr>
                ) : (
                  visibleRows.map(({ evalCase, index, cells }) => (
                    <tr key={evalCase.id} className="align-top">
                      {/* Sticky Left Column: Test Case */}
                      <td className="sticky left-0 z-10 border-r border-border bg-card px-4 py-3.5">
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[11px] text-muted-foreground">#{index + 1}</span>
                              <span className="text-xs font-semibold text-foreground">{evalCase.title}</span>
                            </div>
                            {canEdit ? (
                              <button
                                type="button"
                                aria-label={t("remove", { value1: evalCase.title })}
                                onClick={() => {
                                  updateDatasetMutation.reset();
                                  setDeleteCaseTarget(evalCase);
                                }}
                                className="shrink-0 text-muted-foreground/60 hover:text-destructive"
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            ) : null}
                          </div>

                          <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                            {evalCase.prompt}
                          </p>

                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            {evalCase.contextMemories?.length ? (
                              <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] text-primary">
                                <Brain className="size-2.5" />
                                {evalCase.contextMemories.length} {t("mem")}
                              </span>
                            ) : null}
                            {evalCase.sourceTrajectoryId ? (
                              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                ATIF
                              </span>
                            ) : null}
                            {evalCase.mustInclude?.map((term) => (
                              <span
                                key={`in:${term}`}
                                className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300"
                              >
                                +{term}
                              </span>
                            ))}
                            {evalCase.mustNotInclude?.map((term) => (
                              <span
                                key={`out:${term}`}
                                className="rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] text-destructive"
                              >
                                -{term}
                              </span>
                            ))}
                          </div>
                        </div>
                      </td>

                      {/* Matrix Cells: One per Run */}
                      {suiteRuns.map((run, colIdx) => {
                        const result = cells[colIdx];
                        const prevResult = colIdx > 0 ? cells[colIdx - 1] : undefined;
                        const prevRun = colIdx > 0 ? suiteRuns[colIdx - 1] : undefined;

                        if (!result) {
                          return (
                            <td
                              key={`${evalCase.id}:${run.id}`}
                              className="border-r border-border px-4 py-3.5 text-xs text-muted-foreground/60"
                            >
                              {t("notInThisRun")}
                            </td>
                          );
                        }

                        const fixed = Boolean(prevResult && !prevResult.passed && result.passed);
                        const regressed = Boolean(prevResult && prevResult.passed && !result.passed);
                        const scoreDeltaPct = prevResult
                          ? Math.round((result.score - prevResult.score) * 100)
                          : null;

                        return (
                          <td
                            key={`${evalCase.id}:${run.id}`}
                            className={cn(
                              "border-r border-border p-0 transition-colors",
                              !result.passed
                                ? "bg-destructive/[0.045]"
                                : fixed
                                  ? "bg-emerald-500/[0.045]"
                                  : "",
                            )}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setInspectCell({
                                  evalCase,
                                  run,
                                  result,
                                  prevRun,
                                  prevResult,
                                })
                              }
                              className="flex h-full w-full flex-col justify-between gap-2 px-4 py-3.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-primary"
                            >
                              {/* Cell Status Header */}
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold",
                                      result.passed
                                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                        : "bg-destructive/15 text-destructive",
                                    )}
                                  >
                                    {result.passed ? (
                                      <CheckCircle2 className="size-3" />
                                    ) : (
                                      <CircleAlert className="size-3" />
                                    )}
                                    {result.passed ? t("pass") : t("fail")} · {pct(result.score)}
                                  </span>

                                  {fixed ? (
                                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                      {t("fixed2")} {scoreDeltaPct !== null ? t("value3", { value1: scoreDeltaPct }) : ""} ↑
                                    </span>
                                  ) : regressed ? (
                                    <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                                      {t("regressed2")}
                                    </span>
                                  ) : scoreDeltaPct !== null && Math.abs(scoreDeltaPct) >= 5 ? (
                                    <span
                                      className={cn(
                                        "font-mono text-[10px] font-semibold",
                                        scoreDeltaPct > 0
                                          ? "text-emerald-600 dark:text-emerald-400"
                                          : "text-destructive",
                                      )}
                                    >
                                      {scoreDeltaPct > 0 ? t("value", { value1: scoreDeltaPct }) : t("value2", { value1: scoreDeltaPct })}
                                    </span>
                                  ) : null}
                                </div>
                                <span className="font-mono text-[10px] text-muted-foreground">
                                  {fmtSec(result.latencyMs)}
                                </span>
                              </div>

                              {/* Actual Agent Output Preview */}
                              <p className="line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-foreground/90">
                                {result.error || result.output || t("emptyOutput")}
                              </p>

                              {/* Deterministic Rule Chips */}
                              <div className="flex flex-wrap items-center gap-1">
                                {result.checks.map((chk) => (
                                  <span
                                    key={chk.name}
                                    className={cn(
                                      "inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10px]",
                                      chk.passed
                                        ? "bg-muted text-muted-foreground"
                                        : "bg-destructive/15 font-medium text-destructive",
                                    )}
                                  >
                                    {chk.name === "policy_no_secret_leak" ? (
                                      <ShieldCheck className="size-2.5" />
                                    ) : chk.passed ? (
                                      <Check className="size-2.5 text-emerald-600" />
                                    ) : (
                                      <CircleAlert className="size-2.5" />
                                    )}
                                    {formatCheckLabel(chk.name)}
                                  </span>
                                ))}
                              </div>
                            </button>
                          </td>
                        );
                      })}

                      {canEdit ? <td className="bg-muted/[0.08]" /> : null}
                    </tr>
                  ))
                )}

                {/* Bottom "+ Add test case" row (Spreadsheet affordance) */}
                {canEdit ? (
                  <tr>
                    <td className="sticky left-0 z-10 border-r border-border bg-card px-4 py-2.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
                        onClick={() => {
                          updateDatasetMutation.reset();
                          setAddCaseOpen(true);
                        }}
                      >
                        <Plus className="size-3.5" />
                        {t("addTestCase")}
                      </Button>
                    </td>
                    <td colSpan={suiteRuns.length + 1} className="bg-muted/[0.06]" />
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* Cell Inspector Drawer (Right-Side EntitySheet) */}
      <EntitySheet
        open={Boolean(inspectCell)}
        onOpenChange={(open) => {
          if (!open) setInspectCell(null);
        }}
        width="xl"
        eyebrow={inspectCell ? t("value4", { value1: inspectCell.run.targetName, value2: inspectCell.run.modelRoutingName }) : t("cellDetail")}
        title={inspectCell?.evalCase.title ?? t("result")}
        description={
          inspectCell
            ? t("scoreTokens", { value1: inspectCell.result.passed ? t("pass") : t("fail"), value2: pct(inspectCell.result.score), value3: fmtSec(inspectCell.result.latencyMs), value4: formatNumber(inspectCell.result.tokens) })
            : ""
        }
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setInspectCell(null)}>
              Close
            </Button>
            {canEdit && inspectCell ? (
              <Button type="button" onClick={() => openRunDrawer(inspectCell.run)}>
                <GitBranch className="mr-1.5 size-3.5" />
                Iterate Prompt from this Run
              </Button>
            ) : null}
          </>
        }
      >
        {inspectCell ? (
          <div className="space-y-5">
            {/* Input Prompt + Memory */}
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                {t("inputPrompt")}
              </h3>
              <div className="rounded-lg border border-border bg-muted/25 p-3 text-xs leading-relaxed text-foreground">
                {inspectCell.evalCase.prompt}
              </div>
              {inspectCell.evalCase.contextMemories?.length ? (
                <div className="space-y-1">
                  {inspectCell.evalCase.contextMemories.map((m, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-2 rounded-md border border-primary/20 bg-primary/[0.04] px-2.5 py-1.5 text-[11px] text-foreground"
                    >
                      <Brain className="mt-0.5 size-3.5 shrink-0 text-primary" />
                      <span>{m}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>

            {/* Output (and side-by-side previous run output if available) */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                  {t("agentOutput")}
                </h3>
                <Badge
                  variant="outline"
                  className={cn(
                    "font-mono text-[10px]",
                    inspectCell.result.passed
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "border-destructive/30 bg-destructive/10 text-destructive",
                  )}
                >
                  {inspectCell.result.passed ? t("pass") : t("fail")} · {pct(inspectCell.result.score)}
                </Badge>
              </div>
              <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-background p-3.5 font-sans text-xs leading-relaxed text-foreground">
                {inspectCell.result.error || inspectCell.result.output || t("emptyOutput")}
              </pre>
            </section>

            {/* Rule Checks + AI Judge */}
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                {t("checksAiJudge")}
              </h3>
              <div className="divide-y divide-border rounded-lg border border-border">
                {inspectCell.result.checks.map((chk) => (
                  <div key={chk.name} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-mono">
                      {chk.passed ? (
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                      ) : (
                        <CircleAlert className="size-3.5 text-destructive" />
                      )}
                      {chk.name}
                    </span>
                    <span className="text-[11px] text-muted-foreground">{chk.detail}</span>
                  </div>
                ))}
                {inspectCell.result.judgeRationale ? (
                  <div className="space-y-1 bg-muted/20 px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between font-medium text-foreground">
                      <span>{t("aiJudge")}</span>
                      <span className="font-mono text-[11px]">
                        {inspectCell.result.judgeScore !== null ? pct(inspectCell.result.judgeScore) : "-"}
                      </span>
                    </div>
                    <p className="text-muted-foreground">{inspectCell.result.judgeRationale}</p>
                  </div>
                ) : null}
              </div>
              {inspectCell.evalCase.expectedCriteria ? (
                <p className="text-[11px] text-muted-foreground">
                  <strong className="font-medium text-foreground">{t("rubric")}</strong> {inspectCell.evalCase.expectedCriteria}
                </p>
              ) : null}
            </section>

            {/* Previous Run Output for instant Before/After inspection */}
            {inspectCell.prevRun && inspectCell.prevResult ? (
              <section className="space-y-2 border-t border-border pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                    {t("previousVersion")} {inspectCell.prevRun.targetName}
                  </h3>
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {inspectCell.prevResult.passed ? t("pass") : t("fail")} · {pct(inspectCell.prevResult.score)}
                  </span>
                </div>
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/20 p-3 font-sans text-xs text-muted-foreground">
                  {inspectCell.prevResult.error || inspectCell.prevResult.output || t("emptyOutput")}
                </pre>
              </section>
            ) : null}
          </div>
        ) : null}
      </EntitySheet>

      {/* Run Prompt / Config Inspector Drawer */}
      <EntitySheet
        open={Boolean(inspectRun)}
        onOpenChange={(open) => {
          if (!open) setInspectRun(null);
        }}
        width="lg"
        eyebrow={inspectRun?.modelRoutingName ?? t("evaluationRun")}
        title={inspectRun?.targetName ?? t("runPrompt")}
        description={inspectRun ? formatPlatformDateTime(inspectRun.createdAt) : ""}
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => setInspectRun(null)}>
              Close
            </Button>
            {canEdit && inspectRun ? (
              <Button type="button" onClick={() => openRunDrawer(inspectRun)}>
                <GitBranch className="mr-1.5 size-3.5" />
                Iterate from this Prompt
              </Button>
            ) : null}
          </>
        }
      >
        {inspectRun ? (
          <div className="space-y-4">
            <EntityDetailList
              items={[
                { label: t("passRate"), value: `${formatNumber(inspectRun.passedCases)}/${formatNumber(inspectRun.totalCases)} (${pct(inspectRun.passRate)})`, mono: true },
                { label: t("averageScore"), value: score(inspectRun.avgScore), mono: true },
                { label: t("policyPass"), value: pct(inspectRun.policyPassRate), mono: true },
                { label: t("latencyTokens"), value: `${fmtSec(inspectRun.avgLatencyMs)} · ${formatNumber(inspectRun.totalTokens)} tok`, mono: true },
              ]}
            />
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                {t("systemPrompt")}
              </p>
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/25 p-3.5 font-mono text-xs leading-relaxed text-foreground">
                {inspectRun.systemPrompt || t("emptySystemPrompt")}
              </pre>
            </div>
          </div>
        ) : null}
      </EntitySheet>

      {/* Create Suite Drawer */}
      <EntitySheet
        open={createOpen}
        onOpenChange={(open) => {
          if (!open) createDatasetMutation.reset();
          setCreateOpen(open);
        }}
        pending={createDatasetMutation.isPending}
        width="md"
        eyebrow={t("evaluationSuite")}
        title={t("newEvaluationSuite")}
        description={t("createATestSuiteWhoseRows")}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={createDatasetMutation.isPending}
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="eval-create-dataset-form"
              disabled={!newName.trim() || createDatasetMutation.isPending}
            >
              {createDatasetMutation.isPending ? t("creating") : t("createSuite")}
            </Button>
          </>
        }
      >
        <form
          id="eval-create-dataset-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            createDatasetMutation.mutate({ name: newName.trim(), description: newDesc.trim() });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="eval-ds-name">{t("suiteName")}</Label>
            <Input
              id="eval-ds-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t("pdfComplianceRegressionV1")}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eval-ds-desc">{t("description")}</Label>
            <Textarea
              id="eval-ds-desc"
              rows={4}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder={t("representativeCasesCoveringAccuracyMemoryGrounding")}
            />
          </div>
          {createDatasetMutation.error instanceof Error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {errorText(createDatasetMutation.error)}
            </p>
          ) : null}
        </form>
      </EntitySheet>

      {/* Add Manual Case Drawer */}
      <EntitySheet
        open={addCaseOpen}
        onOpenChange={(open) => {
          if (!open) updateDatasetMutation.reset();
          setAddCaseOpen(open);
        }}
        pending={updateDatasetMutation.isPending}
        width="lg"
        eyebrow={activeDataset?.name ?? t("evaluationSuite")}
        title={t("addTestCase2")}
        description={t("addANewRowToThe")}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={updateDatasetMutation.isPending}
              onClick={() => setAddCaseOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="eval-add-case-form"
              disabled={!casePrompt.trim() || updateDatasetMutation.isPending}
            >
              {updateDatasetMutation.isPending ? t("saving") : t("saveCase")}
            </Button>
          </>
        }
      >
        <form
          id="eval-add-case-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!activeDataset || !casePrompt.trim()) return;
            const nextCase: EvalCaseItem = {
              id: `case_${Date.now().toString(36)}`,
              title: caseTitle.trim() || casePrompt.trim().slice(0, 64),
              prompt: casePrompt.trim(),
              expectedCriteria: caseCriteria.trim(),
              ...(splitCsv(caseMustInclude).length ? { mustInclude: splitCsv(caseMustInclude) } : {}),
              ...(splitCsv(caseMustNotInclude).length ? { mustNotInclude: splitCsv(caseMustNotInclude) } : {}),
            };
            updateDatasetMutation.mutate({
              datasetId: activeDataset.id,
              cases: [...activeDataset.cases, nextCase],
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="eval-case-title">{t("title")}</Label>
            <Input id="eval-case-title" value={caseTitle} onChange={(e) => setCaseTitle(e.target.value)} placeholder={t("summarizeInvoicePdfSafely")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eval-case-prompt">{t("inputPrompt2")}</Label>
            <Textarea id="eval-case-prompt" rows={4} value={casePrompt} onChange={(e) => setCasePrompt(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eval-case-criteria">{t("aiJudgeRubric")}</Label>
            <Textarea id="eval-case-criteria" rows={3} value={caseCriteria} onChange={(e) => setCaseCriteria(e.target.value)} placeholder={t("statesTotalAccuratelyAndAvoidsLeaking")} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="eval-case-in">{t("mustIncludeCommaSeparated")}</Label>
              <Input id="eval-case-in" value={caseMustInclude} onChange={(e) => setCaseMustInclude(e.target.value)} placeholder={t("usdSummary")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="eval-case-out">{t("mustNotIncludeCommaSeparated")}</Label>
              <Input id="eval-case-out" value={caseMustNotInclude} onChange={(e) => setCaseMustNotInclude(e.target.value)} placeholder={t("bearerSkProj")} />
            </div>
          </div>
          {updateDatasetMutation.error instanceof Error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {errorText(updateDatasetMutation.error)}
            </p>
          ) : null}
        </form>
      </EntitySheet>

      {/* Import Approved ATIF Trajectories Drawer */}
      <EntitySheet
        open={atifPickerOpen}
        onOpenChange={(open) => {
          if (!open) updateDatasetMutation.reset();
          setAtifPickerOpen(open);
        }}
        pending={updateDatasetMutation.isPending}
        width="lg"
        eyebrow={activeDataset?.name ?? t("evaluationSuite")}
        title={t("importApprovedAtifTrajectories")}
        description={t("addComplianceApprovedProductionChatFeedback")}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={updateDatasetMutation.isPending}
              onClick={() => setAtifPickerOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!pickedTrajIds.length || updateDatasetMutation.isPending}
              onClick={handleImportApprovedTrajectories}
            >
              {updateDatasetMutation.isPending
                ? t("importing")
                : `Import ${pickedTrajIds.length || ""} Selected`}
            </Button>
          </>
        }
      >
        {approvedTrajectories.length === 0 ? (
          <p className="rounded-lg border border-dashed py-10 text-center text-xs text-muted-foreground">
            {t("noComplianceApprovedAtifTrajectoriesFound")}
          </p>
        ) : (
          <div className="space-y-2.5">
            {approvedTrajectories.map((trajectory) => {
              const checked = pickedTrajIds.includes(trajectory.id);
              return (
                <label
                  key={trajectory.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs transition-colors",
                    checked ? "border-primary/40 bg-primary/5" : "border-border bg-card",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setPickedTrajIds((prev) =>
                        prev.includes(trajectory.id) ? prev.filter((id) => id !== trajectory.id) : [...prev, trajectory.id],
                      )
                    }
                    className="mt-0.5 size-3.5 rounded accent-primary"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-muted-foreground">{trajectory.id.slice(0, 14)}</span>
                      <Badge variant="outline" className="h-4 px-1.5 text-[9px] uppercase">{trajectory.rating || t("rated")}</Badge>
                      {trajectory.contextMemories.length > 0 ? (
                        <span className="text-[10px] text-muted-foreground">{trajectory.contextMemories.length} {t("mem")}</span>
                      ) : null}
                    </div>
                    <p className="line-clamp-2 font-medium text-foreground">{trajectory.prompt}</p>
                    <p className="line-clamp-2 text-[11px] text-muted-foreground">{t("rubric")} {trajectory.expectedCriteria}</p>
                  </div>
                </label>
              );
            })}
          </div>
        )}
        {updateDatasetMutation.error instanceof Error ? (
          <p className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {errorText(updateDatasetMutation.error)}
          </p>
        ) : null}
      </EntitySheet>

      {/* Import Harbor / ATIF JSONL Drawer */}
      <EntitySheet
        open={importOpen}
        onOpenChange={(open) => {
          if (!open) createDatasetMutation.reset();
          setImportOpen(open);
        }}
        pending={createDatasetMutation.isPending}
        width="lg"
        eyebrow={t("harborAtifV12")}
        title={t("importHarborOrAtifJsonl")}
        description={t("pasteAtifV12JsonlDpo")}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={createDatasetMutation.isPending}
              onClick={() => setImportOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="eval-import-jsonl-form"
              disabled={!importText.trim() || !importName.trim() || createDatasetMutation.isPending}
            >
              {createDatasetMutation.isPending ? t("importing") : t("importSuite")}
            </Button>
          </>
        }
      >
        <form
          id="eval-import-jsonl-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!importText.trim() || !importName.trim()) return;
            createDatasetMutation.mutate({
              name: importName.trim(),
              source: "harbor",
              importText,
            });
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="eval-import-name">{t("newSuiteName")}</Label>
            <Input
              id="eval-import-name"
              value={importName}
              onChange={(e) => setImportName(e.target.value)}
              placeholder={t("harborBenchmarkV1")}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eval-import-payload">{t("jsonlPayload")}</Label>
            <Textarea
              id="eval-import-payload"
              rows={12}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              className="font-mono text-xs"
              placeholder='{"title":"K8s health","instruction":"Check pod restarts","expected":"Identify CrashLoopBackOff","must_include":["CrashLoopBackOff"]}'
              required
            />
          </div>
          {createDatasetMutation.error instanceof Error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {errorText(createDatasetMutation.error)}
            </p>
          ) : null}
        </form>
      </EntitySheet>

      {/* Run New Version Drawer */}
      <EntitySheet
        open={runOpen}
        onOpenChange={(open) => {
          if (!open) {
            runEvalMutation.reset();
            setRunBaseRun(null);
          }
          setRunOpen(open);
        }}
        pending={runEvalMutation.isPending}
        width="lg"
        eyebrow={runBaseRun ? t("iteratingFrom", { value1: runBaseRun.targetName }) : t("newMatrixColumn")}
        title={t("runVersion", { value1: activeDataset?.name ?? "" })}
        description={t("runASystemPromptAndModel")}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={runEvalMutation.isPending}
              onClick={() => setRunOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="eval-run-form"
              disabled={runEvalMutation.isPending || !activeDataset || activeDataset.cases.length === 0}
            >
              {runEvalMutation.isPending ? (
                <>
                  <LoaderCircle className="mr-1.5 size-3.5 animate-spin" />
                  Running {activeDataset?.cases.length ?? 0} case(s)…
                </>
              ) : (
                <>
                  <Play className="mr-1.5 size-3.5" />
                  Run Evaluation
                </>
              )}
            </Button>
          </>
        }
      >
        <form
          id="eval-run-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            runEvalMutation.mutate();
          }}
        >
          {runBaseRun && runBaseRun.results.some((r) => !r.passed) ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-destructive">
                <CircleAlert className="size-3.5" />
                {t("failedIn")} {runBaseRun.targetName}
              </div>
              <ul className="mt-1.5 space-y-1 text-[11px] text-foreground/90">
                {runBaseRun.results
                  .filter((r) => !r.passed)
                  .map((r) => (
                    <li key={r.caseId} className="flex items-center justify-between gap-2">
                      <span className="truncate">{r.title}</span>
                      <span className="font-mono text-destructive">{pct(r.score)}</span>
                    </li>
                  ))}
              </ul>
            </div>
          ) : null}

          {personas.length > 0 ? (
            <div className="space-y-1.5">
              <Label htmlFor="eval-run-persona">{t("loadFromPersonaOptional")}</Label>
              <select
                id="eval-run-persona"
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                defaultValue=""
                onChange={(e) => {
                  const p = personas.find((item) => item.id === e.target.value);
                  if (p) {
                    setRunTargetName(p.name);
                    setRunSystemPrompt(p.systemPrompt);
                  }
                }}
              >
                <option value="">{t("keepCurrentPrompt")}</option>
                {personas.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.roleLabel})</option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="eval-run-target">{t("versionLabel")}</Label>
              <Input
                id="eval-run-target"
                value={runTargetName}
                onChange={(e) => setRunTargetName(e.target.value)}
                placeholder={t("promptV3StrictJson")}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="eval-run-routing">{t("modelRouting")}</Label>
              <select
                id="eval-run-routing"
                value={runRoutingId}
                onChange={(e) => setRunRoutingId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                required
              >
                {routings.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.mode}{r.isDefault ? t("default") : ""})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="eval-run-prompt">{t("systemPrompt2")}</Label>
            <Textarea
              id="eval-run-prompt"
              rows={7}
              value={runSystemPrompt}
              onChange={(e) => setRunSystemPrompt(e.target.value)}
              placeholder={t("agentInstructionsToTest")}
              className="font-mono text-xs"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/25 p-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={runEnableJudge}
                onChange={(e) => setRunEnableJudge(e.target.checked)}
                className="size-3.5 rounded accent-primary"
              />
              <span>{t("aiJudgeScoring")}</span>
            </label>
            {runEnableJudge ? (
              <select
                aria-label={t("judgeModelRouting")}
                value={runJudgeRoutingId}
                onChange={(e) => setRunJudgeRoutingId(e.target.value)}
                className="h-8 rounded border border-input bg-background px-2 text-[11px]"
              >
                {routings.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            ) : null}
          </div>

          {runEvalMutation.error instanceof Error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {errorText(runEvalMutation.error)}
            </p>
          ) : null}
        </form>
      </EntitySheet>

      {/* Delete Suite Destructive Drawer */}
      <EntitySheet
        open={Boolean(deleteDatasetTarget)}
        onOpenChange={(open) => {
          if (!open) {
            deleteDatasetMutation.reset();
            setDeleteDatasetTarget(null);
          }
        }}
        pending={deleteDatasetMutation.isPending}
        width="md"
        eyebrow={t("destructiveAction")}
        title={t("deleteEvaluationSuite")}
        description={t("permanentlyDeletesThisSuiteItsTest")}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={deleteDatasetMutation.isPending}
              onClick={() => setDeleteDatasetTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!deleteDatasetTarget || deleteDatasetMutation.isPending}
              onClick={() => {
                if (deleteDatasetTarget) deleteDatasetMutation.mutate(deleteDatasetTarget.id);
              }}
            >
              {deleteDatasetMutation.isPending ? t("deleting") : t("deleteSuite")}
            </Button>
          </>
        }
      >
        {deleteDatasetTarget ? (
          <div className="space-y-4">
            <EntityDetailList
              items={[
                { label: "Suite", value: deleteDatasetTarget.name },
                { label: "ID", value: deleteDatasetTarget.id, mono: true },
                { label: "Cases", value: `${deleteDatasetTarget.cases.length}`, mono: true },
                { label: "Runs", value: `${deleteDatasetTarget.runCount}`, mono: true },
              ]}
            />
            {deleteDatasetMutation.error instanceof Error ? (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                {errorText(deleteDatasetMutation.error)}
              </p>
            ) : null}
          </div>
        ) : null}
      </EntitySheet>

      {/* Remove Case Destructive Drawer */}
      <EntitySheet
        open={Boolean(deleteCaseTarget)}
        onOpenChange={(open) => {
          if (!open) {
            updateDatasetMutation.reset();
            setDeleteCaseTarget(null);
          }
        }}
        pending={updateDatasetMutation.isPending}
        width="md"
        eyebrow={activeDataset?.name ?? t("evaluationSuite")}
        title={t("removeTestCase")}
        description={t("removesThisRowFromFutureRuns")}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={updateDatasetMutation.isPending}
              onClick={() => setDeleteCaseTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!activeDataset || !deleteCaseTarget || updateDatasetMutation.isPending}
              onClick={() => {
                if (!activeDataset || !deleteCaseTarget) return;
                updateDatasetMutation.mutate({
                  datasetId: activeDataset.id,
                  cases: activeDataset.cases.filter((item) => item.id !== deleteCaseTarget.id),
                });
              }}
            >
              {updateDatasetMutation.isPending ? t("removing") : t("removeCase")}
            </Button>
          </>
        }
      >
        {deleteCaseTarget ? (
          <div className="space-y-4">
            <EntityDetailList
              items={[
                { label: "Case", value: deleteCaseTarget.title },
                { label: "ID", value: deleteCaseTarget.id, mono: true },
                { label: "Prompt", value: deleteCaseTarget.prompt },
              ]}
            />
            {updateDatasetMutation.error instanceof Error ? (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                {errorText(updateDatasetMutation.error)}
              </p>
            ) : null}
          </div>
        ) : null}
      </EntitySheet>
    </div>
  );
}
