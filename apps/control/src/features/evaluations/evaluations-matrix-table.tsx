import { useTranslation } from "react-i18next";
import {
  Brain,
  Check,
  CheckCircle2,
  CircleAlert,
  Download,
  FileCode2,
  GitBranch,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { cn } from "@/lib/utils";
import {
  formatCheckLabel,
  type EvalCaseItem,
  type EvalDatasetItem,
  type EvalMatrixRow,
  type EvalRunItem,
  type InspectCellState,
} from "./evaluations-types";

export function EvaluationsMatrixTable({
  apiBase,
  activeDataset,
  suiteRuns,
  visibleRows,
  canEdit,
  routingsCount,
  onInspectRun,
  onInspectCell,
  onOpenRunDrawer,
  onAddCase,
  onRemoveCase,
}: {
  apiBase: string;
  activeDataset: EvalDatasetItem;
  suiteRuns: EvalRunItem[];
  visibleRows: EvalMatrixRow[];
  canEdit: boolean;
  routingsCount: number;
  onInspectRun: (run: EvalRunItem) => void;
  onInspectCell: (cell: InspectCellState) => void;
  onOpenRunDrawer: (seedRun?: EvalRunItem) => void;
  onAddCase: () => void;
  onRemoveCase: (evalCase: EvalCaseItem) => void;
}) {
  const { t } = useTranslation("evaluations");
  const { formatNumber } = usePlatformFormatting();
  const pct = (value: number) => formatNumber(value, { style: "percent", maximumFractionDigits: 0 });
  const fmtSec = (ms: number) => ms >= 1000
    ? formatNumber(ms / 1000, { style: "unit", unit: "second", maximumFractionDigits: 1 })
    : formatNumber(ms, { style: "unit", unit: "millisecond" });
  const score = (value: number) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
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
                          onClick={() => onInspectRun(run)}
                          className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                          title={t("inspectSystemPromptAndRunMetadata")}
                        >
                          <FileCode2 className="size-3" />
                          {t("prompt")}
                        </button>
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => onOpenRunDrawer(run)}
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
                  disabled={activeDataset.cases.length === 0 || routingsCount === 0}
                  onClick={() => onOpenRunDrawer()}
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
                          onClick={() => onRemoveCase(evalCase)}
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
                          onInspectCell({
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
                  onClick={onAddCase}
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
  );
}
