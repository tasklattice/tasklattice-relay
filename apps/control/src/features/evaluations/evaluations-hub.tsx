import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  FileUp,
  FlaskConical,
  LoaderCircle,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { useControlMutation } from "@/hooks/use-control-mutation";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { RequestProblem } from "@/i18n/request-problem";
import { cn } from "@/lib/utils";
import { EvaluationsMatrixTable } from "./evaluations-matrix-table";
import {
  AddCaseSheet,
  CreateSuiteSheet,
  DeleteDatasetSheet,
  ImportAtifSheet,
  ImportJsonlSheet,
  InspectCellSheet,
  InspectRunSheet,
  RemoveCaseSheet,
  RunEvaluationSheet,
} from "./evaluations-sheets";
import {
  fetchJson,
  type DatasetsResponse,
  type EvalCaseItem,
  type EvalCaseResultItem,
  type EvalDatasetItem,
  type EvalRunItem,
  type InspectCellState,
  type RowFilter,
  type RunEvaluationDraft,
  type RunEvaluationPayload,
} from "./evaluations-types";

export type {
  ApprovedTrajectoryForEval,
  EvalCaseItem,
  EvalDatasetItem,
  EvalRunItem,
} from "./evaluations-types";

export function DeveloperEvaluationsHub({ projectId }: { projectId: string }) {
  const { formatNumber } = usePlatformFormatting();
  const pct = (value: number) => formatNumber(value, { style: "percent", maximumFractionDigits: 0 });
  const { t } = useTranslation("evaluations");
  const permissions = useProjectPermissions();
  const canEdit = permissions.canCreateAgents;
  const apiBase = `/api/v1/projects/${encodeURIComponent(projectId)}/evaluations`;
  const evalInvalidateKeys = [
    ["developer-eval-datasets", projectId],
    ["developer-eval-runs", projectId],
  ] as const;

  const [selectedDatasetId, setSelectedDatasetId] = useState<string | null>(null);
  const [rowFilter, setRowFilter] = useState<RowFilter>("all");
  const [notice, setNotice] = useState<string | null>(null);

  // Inspector drawers (right-side EntitySheet)
  const [inspectCell, setInspectCell] = useState<InspectCellState | null>(null);
  const [inspectRun, setInspectRun] = useState<EvalRunItem | null>(null);

  // Mutation drawers (all right-side EntitySheet)
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importInitialName, setImportInitialName] = useState("");
  const [atifPickerOpen, setAtifPickerOpen] = useState(false);
  const [addCaseOpen, setAddCaseOpen] = useState(false);
  const [deleteDatasetTarget, setDeleteDatasetTarget] = useState<EvalDatasetItem | null>(null);
  const [deleteCaseTarget, setDeleteCaseTarget] = useState<EvalCaseItem | null>(null);
  const [runDraft, setRunDraft] = useState<RunEvaluationDraft | null>(null);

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

  const createDatasetMutation = useControlMutation({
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
    invalidateKeys: evalInvalidateKeys,
    onSuccess: (created) => {
      setSelectedDatasetId(created.id);
      setCreateOpen(false);
      setImportOpen(false);
      setNotice(t("createdSuiteCases", { value1: created.name, value2: created.cases.length }));
    },
  });

  const updateDatasetMutation = useControlMutation({
    mutationFn: ({ datasetId, cases }: { datasetId: string; cases: EvalCaseItem[] }) =>
      fetchJson<EvalDatasetItem>(`${apiBase}/datasets/${encodeURIComponent(datasetId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cases }),
      }),
    invalidateKeys: evalInvalidateKeys,
    onSuccess: () => {
      setAddCaseOpen(false);
      setAtifPickerOpen(false);
      setDeleteCaseTarget(null);
    },
  });

  const deleteDatasetMutation = useControlMutation({
    mutationFn: (datasetId: string) =>
      fetchJson(`${apiBase}/datasets/${encodeURIComponent(datasetId)}`, { method: "DELETE" }),
    invalidateKeys: evalInvalidateKeys,
    onSuccess: () => {
      setDeleteDatasetTarget(null);
      setSelectedDatasetId(null);
      setNotice(t("suiteDeleted"));
    },
  });

  const runEvalMutation = useControlMutation({
    mutationFn: (payload: RunEvaluationPayload) => {
      if (!activeDataset) throw new RequestProblem(400, "eval_suite_required");
      const defaultRouting = routings.find((r) => r.isDefault) ?? routings[0];
      const chosenRouting = payload.modelRoutingId || defaultRouting?.id || "";
      if (!chosenRouting) throw new RequestProblem(400, "model_routing_unavailable");
      return fetchJson<EvalRunItem>(`${apiBase}/runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          datasetId: activeDataset.id,
          targetName: payload.targetName.trim() || `Version #${suiteRuns.length + 1}`,
          systemPrompt: payload.systemPrompt,
          modelRoutingId: chosenRouting,
          enableJudge: payload.enableJudge,
          ...(payload.enableJudge && payload.judgeRoutingId ? { judgeRoutingId: payload.judgeRoutingId } : {}),
        }),
      });
    },
    invalidateKeys: evalInvalidateKeys,
    onSuccess: (run) => {
      setRunDraft(null);
      setRowFilter("all");
      setNotice(t("addedColumnPassed", { value1: run.targetName, value2: run.passedCases, value3: run.totalCases, value4: pct(run.passRate) }));
    },
  });

  function openRunDrawer(seedRun?: EvalRunItem) {
    runEvalMutation.reset();
    const defaultRouting = routings.find((r) => r.isDefault) ?? routings[0];
    const nextDraft: RunEvaluationDraft = seedRun
      ? {
          baseRun: seedRun,
          targetName: `${seedRun.targetName} (v${suiteRuns.length + 1})`,
          systemPrompt: seedRun.systemPrompt,
          routingId: seedRun.modelRoutingId || defaultRouting?.id || "",
          judgeRoutingId: seedRun.judgeRoutingId || defaultRouting?.id || "",
        }
      : (() => {
          const latest = suiteRuns[suiteRuns.length - 1];
          const defaultPersona = personas[0];
          return {
            baseRun: null,
            targetName: latest ? `Revision #${suiteRuns.length + 1}` : defaultPersona?.name ?? "Version #1",
            systemPrompt: latest?.systemPrompt ?? defaultPersona?.systemPrompt ?? "",
            routingId: latest?.modelRoutingId || defaultRouting?.id || "",
            judgeRoutingId: latest?.judgeRoutingId || defaultRouting?.id || "",
          };
        })();
    setInspectCell(null);
    setInspectRun(null);
    setRunDraft(nextDraft);
  }

  function handleImportApprovedTrajectories(pickedTrajIds: string[]) {
    if (!activeDataset || !pickedTrajIds.length) return;
    const existingIds = new Set(activeDataset.cases.map((c) => c.sourceTrajectoryId).filter(Boolean));
    const additions: EvalCaseItem[] = approvedTrajectories
      .filter((tr) => pickedTrajIds.includes(tr.id) && !existingIds.has(tr.id))
      .map((tr) => ({
        id: `atif_${tr.id.slice(0, 10)}`,
        title: tr.prompt.slice(0, 72),
        prompt: tr.prompt,
        ...(tr.contextMemories.length ? { contextMemories: tr.contextMemories } : {}),
        expectedCriteria: tr.expectedCriteria,
        sourceTrajectoryId: tr.id,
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
                  setImportInitialName(`Harbor Suite ${new Date().toISOString().slice(0, 10)}`);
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
                    setImportInitialName(`${activeDataset.name} (Imported)`);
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
          <EvaluationsMatrixTable
            apiBase={apiBase}
            activeDataset={activeDataset}
            suiteRuns={suiteRuns}
            visibleRows={visibleRows}
            canEdit={canEdit}
            routingsCount={routings.length}
            onInspectRun={setInspectRun}
            onInspectCell={setInspectCell}
            onOpenRunDrawer={openRunDrawer}
            onAddCase={() => {
              updateDatasetMutation.reset();
              setAddCaseOpen(true);
            }}
            onRemoveCase={(evalCase) => {
              updateDatasetMutation.reset();
              setDeleteCaseTarget(evalCase);
            }}
          />
        </div>
      ) : null}

      <InspectCellSheet
        inspectCell={inspectCell}
        canEdit={canEdit}
        onClose={() => setInspectCell(null)}
        onIterate={openRunDrawer}
      />

      <InspectRunSheet
        inspectRun={inspectRun}
        canEdit={canEdit}
        onClose={() => setInspectRun(null)}
        onIterate={openRunDrawer}
      />

      <CreateSuiteSheet
        open={createOpen}
        onOpenChange={(open) => {
          if (!open) createDatasetMutation.reset();
          setCreateOpen(open);
        }}
        pending={createDatasetMutation.isPending}
        error={createDatasetMutation.error}
        onSubmit={(payload) => createDatasetMutation.mutate(payload)}
      />

      <AddCaseSheet
        open={addCaseOpen}
        onOpenChange={(open) => {
          if (!open) updateDatasetMutation.reset();
          setAddCaseOpen(open);
        }}
        activeDataset={activeDataset}
        pending={updateDatasetMutation.isPending}
        error={updateDatasetMutation.error}
        onSubmit={(nextCase) => {
          if (!activeDataset) return;
          updateDatasetMutation.mutate({
            datasetId: activeDataset.id,
            cases: [...activeDataset.cases, nextCase],
          });
        }}
      />

      <ImportAtifSheet
        open={atifPickerOpen}
        onOpenChange={(open) => {
          if (!open) updateDatasetMutation.reset();
          setAtifPickerOpen(open);
        }}
        activeDataset={activeDataset}
        approvedTrajectories={approvedTrajectories}
        pending={updateDatasetMutation.isPending}
        error={updateDatasetMutation.error}
        onImport={handleImportApprovedTrajectories}
      />

      <ImportJsonlSheet
        open={importOpen}
        onOpenChange={(open) => {
          if (!open) createDatasetMutation.reset();
          setImportOpen(open);
        }}
        initialName={importInitialName}
        pending={createDatasetMutation.isPending}
        error={createDatasetMutation.error}
        onSubmit={(payload) => createDatasetMutation.mutate(payload)}
      />

      <RunEvaluationSheet
        draft={runDraft}
        onClose={() => {
          runEvalMutation.reset();
          setRunDraft(null);
        }}
        activeDataset={activeDataset}
        routings={routings}
        personas={personas}
        pending={runEvalMutation.isPending}
        error={runEvalMutation.error}
        onSubmit={(payload) => runEvalMutation.mutate(payload)}
      />

      <DeleteDatasetSheet
        target={deleteDatasetTarget}
        onClose={() => {
          deleteDatasetMutation.reset();
          setDeleteDatasetTarget(null);
        }}
        pending={deleteDatasetMutation.isPending}
        error={deleteDatasetMutation.error}
        onConfirm={(datasetId) => deleteDatasetMutation.mutate(datasetId)}
      />

      <RemoveCaseSheet
        activeDataset={activeDataset}
        target={deleteCaseTarget}
        onClose={() => {
          updateDatasetMutation.reset();
          setDeleteCaseTarget(null);
        }}
        pending={updateDatasetMutation.isPending}
        error={updateDatasetMutation.error}
        onConfirm={(evalCase) => {
          if (!activeDataset) return;
          updateDatasetMutation.mutate({
            datasetId: activeDataset.id,
            cases: activeDataset.cases.filter((item) => item.id !== evalCase.id),
          });
        }}
      />
    </div>
  );
}
