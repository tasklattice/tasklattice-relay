import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Brain,
  CheckCircle2,
  CircleAlert,
  GitBranch,
  LoaderCircle,
  Play,
} from "lucide-react";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { RequestProblem, translateRequestProblem } from "@/i18n/request-problem";
import { cn } from "@/lib/utils";
import {
  splitCsv,
  type ApprovedTrajectoryForEval,
  type DatasetsResponse,
  type EvalCaseItem,
  type EvalDatasetItem,
  type EvalRunItem,
  type InspectCellState,
  type RunEvaluationDraft,
  type RunEvaluationPayload,
} from "./evaluations-types";

function useEvalFormatting() {
  const { formatDateTime: formatPlatformDateTime, formatNumber } = usePlatformFormatting();
  const pct = (value: number) => formatNumber(value, { style: "percent", maximumFractionDigits: 0 });
  const fmtSec = (ms: number) => ms >= 1000
    ? formatNumber(ms / 1000, { style: "unit", unit: "second", maximumFractionDigits: 1 })
    : formatNumber(ms, { style: "unit", unit: "millisecond" });
  const score = (value: number) => formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return { formatPlatformDateTime, formatNumber, pct, fmtSec, score };
}

function useEvalErrorText() {
  const { t } = useTranslation("evaluations");
  const { t: tRequest } = useTranslation("common");
  return (error: unknown) => {
    if (error instanceof RequestProblem) {
      if (error.code === "eval_dataset_not_found") return t("datasetNotFound");
      if (error.code === "eval_run_not_found") return t("runNotFound");
      if (error.code === "eval_suite_required") return t("chooseSuite");
      if (error.code === "eval_dataset_empty") return t("datasetEmpty");
      if (error.code === "model_routing_unavailable") return t("routingUnavailable");
    }
    return translateRequestProblem(error, tRequest);
  };
}

export function InspectCellSheet({
  inspectCell,
  canEdit,
  onClose,
  onIterate,
}: {
  inspectCell: InspectCellState | null;
  canEdit: boolean;
  onClose: () => void;
  onIterate: (run: EvalRunItem) => void;
}) {
  const { t } = useTranslation("evaluations");
  const { formatNumber, pct, fmtSec } = useEvalFormatting();

  return (
    <EntitySheet
      open={Boolean(inspectCell)}
      onOpenChange={(open) => {
        if (!open) onClose();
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
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          {canEdit && inspectCell ? (
            <Button type="button" onClick={() => onIterate(inspectCell.run)}>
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
  );
}

export function InspectRunSheet({
  inspectRun,
  canEdit,
  onClose,
  onIterate,
}: {
  inspectRun: EvalRunItem | null;
  canEdit: boolean;
  onClose: () => void;
  onIterate: (run: EvalRunItem) => void;
}) {
  const { t } = useTranslation("evaluations");
  const { formatPlatformDateTime, formatNumber, pct, fmtSec, score } = useEvalFormatting();

  return (
    <EntitySheet
      open={Boolean(inspectRun)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      width="lg"
      eyebrow={inspectRun?.modelRoutingName ?? t("evaluationRun")}
      title={inspectRun?.targetName ?? t("runPrompt")}
      description={inspectRun ? formatPlatformDateTime(inspectRun.createdAt) : ""}
      footer={
        <>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
          {canEdit && inspectRun ? (
            <Button type="button" onClick={() => onIterate(inspectRun)}>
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
  );
}

export function CreateSuiteSheet({
  open,
  onOpenChange,
  pending,
  error,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  error: unknown;
  onSubmit: (payload: { name: string; description: string }) => void;
}) {
  const { t } = useTranslation("evaluations");
  const errorText = useEvalErrorText();
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");

  useEffect(() => {
    if (!open) {
      setNewName("");
      setNewDesc("");
    }
  }, [open]);

  return (
    <EntitySheet
      open={open}
      onOpenChange={onOpenChange}
      pending={pending}
      width="md"
      eyebrow={t("evaluationSuite")}
      title={t("newEvaluationSuite")}
      description={t("createATestSuiteWhoseRows")}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="eval-create-dataset-form"
            disabled={!newName.trim() || pending}
          >
            {pending ? t("creating") : t("createSuite")}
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
          onSubmit({ name: newName.trim(), description: newDesc.trim() });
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
        {error instanceof Error ? (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {errorText(error)}
          </p>
        ) : null}
      </form>
    </EntitySheet>
  );
}

export function AddCaseSheet({
  open,
  onOpenChange,
  activeDataset,
  pending,
  error,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeDataset: EvalDatasetItem | null;
  pending: boolean;
  error: unknown;
  onSubmit: (nextCase: EvalCaseItem) => void;
}) {
  const { t } = useTranslation("evaluations");
  const errorText = useEvalErrorText();
  const [caseTitle, setCaseTitle] = useState("");
  const [casePrompt, setCasePrompt] = useState("");
  const [caseCriteria, setCaseCriteria] = useState("");
  const [caseMustInclude, setCaseMustInclude] = useState("");
  const [caseMustNotInclude, setCaseMustNotInclude] = useState("");

  useEffect(() => {
    if (!open) {
      setCaseTitle("");
      setCasePrompt("");
      setCaseCriteria("");
      setCaseMustInclude("");
      setCaseMustNotInclude("");
    }
  }, [open]);

  return (
    <EntitySheet
      open={open}
      onOpenChange={onOpenChange}
      pending={pending}
      width="lg"
      eyebrow={activeDataset?.name ?? t("evaluationSuite")}
      title={t("addTestCase2")}
      description={t("addANewRowToThe")}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="eval-add-case-form"
            disabled={!casePrompt.trim() || pending}
          >
            {pending ? t("saving") : t("saveCase")}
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
          onSubmit(nextCase);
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
        {error instanceof Error ? (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {errorText(error)}
          </p>
        ) : null}
      </form>
    </EntitySheet>
  );
}

export function ImportAtifSheet({
  open,
  onOpenChange,
  activeDataset,
  approvedTrajectories,
  pending,
  error,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeDataset: EvalDatasetItem | null;
  approvedTrajectories: ApprovedTrajectoryForEval[];
  pending: boolean;
  error: unknown;
  onImport: (pickedTrajIds: string[]) => void;
}) {
  const { t } = useTranslation("evaluations");
  const errorText = useEvalErrorText();
  const [pickedTrajIds, setPickedTrajIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) setPickedTrajIds([]);
  }, [open]);

  return (
    <EntitySheet
      open={open}
      onOpenChange={onOpenChange}
      pending={pending}
      width="lg"
      eyebrow={activeDataset?.name ?? t("evaluationSuite")}
      title={t("importApprovedAtifTrajectories")}
      description={t("addComplianceApprovedProductionChatFeedback")}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!pickedTrajIds.length || pending}
            onClick={() => onImport(pickedTrajIds)}
          >
            {pending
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
      {error instanceof Error ? (
        <p className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {errorText(error)}
        </p>
      ) : null}
    </EntitySheet>
  );
}

export function ImportJsonlSheet({
  open,
  onOpenChange,
  initialName,
  pending,
  error,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName: string;
  pending: boolean;
  error: unknown;
  onSubmit: (payload: { name: string; source: "harbor"; importText: string }) => void;
}) {
  const { t } = useTranslation("evaluations");
  const errorText = useEvalErrorText();
  const [importName, setImportName] = useState(initialName);
  const [importText, setImportText] = useState("");

  useEffect(() => {
    if (open) {
      setImportName(initialName);
      setImportText("");
    }
  }, [open, initialName]);

  return (
    <EntitySheet
      open={open}
      onOpenChange={onOpenChange}
      pending={pending}
      width="lg"
      eyebrow={t("harborAtifV12")}
      title={t("importHarborOrAtifJsonl")}
      description={t("pasteAtifV12JsonlDpo")}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="eval-import-jsonl-form"
            disabled={!importText.trim() || !importName.trim() || pending}
          >
            {pending ? t("importing") : t("importSuite")}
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
          onSubmit({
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
        {error instanceof Error ? (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {errorText(error)}
          </p>
        ) : null}
      </form>
    </EntitySheet>
  );
}

export function RunEvaluationSheet({
  draft,
  onClose,
  activeDataset,
  routings,
  personas,
  pending,
  error,
  onSubmit,
}: {
  draft: RunEvaluationDraft | null;
  onClose: () => void;
  activeDataset: EvalDatasetItem | null;
  routings: DatasetsResponse["modelRoutings"];
  personas: DatasetsResponse["personas"];
  pending: boolean;
  error: unknown;
  onSubmit: (payload: RunEvaluationPayload) => void;
}) {
  const { t } = useTranslation("evaluations");
  const { pct } = useEvalFormatting();
  const errorText = useEvalErrorText();

  const [runTargetName, setRunTargetName] = useState("");
  const [runSystemPrompt, setRunSystemPrompt] = useState("");
  const [runRoutingId, setRunRoutingId] = useState("");
  const [runEnableJudge, setRunEnableJudge] = useState(true);
  const [runJudgeRoutingId, setRunJudgeRoutingId] = useState("");

  useEffect(() => {
    if (!draft) return;
    setRunTargetName(draft.targetName);
    setRunSystemPrompt(draft.systemPrompt);
    setRunRoutingId(draft.routingId);
    setRunJudgeRoutingId(draft.judgeRoutingId);
  }, [draft]);

  const runBaseRun = draft?.baseRun ?? null;

  return (
    <EntitySheet
      open={Boolean(draft)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      pending={pending}
      width="lg"
      eyebrow={runBaseRun ? t("iteratingFrom", { value1: runBaseRun.targetName }) : t("newMatrixColumn")}
      title={t("runVersion", { value1: activeDataset?.name ?? "" })}
      description={t("runASystemPromptAndModel")}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="eval-run-form"
            disabled={pending || !activeDataset || activeDataset.cases.length === 0}
          >
            {pending ? (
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
          onSubmit({
            targetName: runTargetName,
            systemPrompt: runSystemPrompt,
            modelRoutingId: runRoutingId,
            enableJudge: runEnableJudge,
            judgeRoutingId: runJudgeRoutingId,
          });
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

        {error instanceof Error ? (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            {errorText(error)}
          </p>
        ) : null}
      </form>
    </EntitySheet>
  );
}

export function DeleteDatasetSheet({
  target,
  onClose,
  pending,
  error,
  onConfirm,
}: {
  target: EvalDatasetItem | null;
  onClose: () => void;
  pending: boolean;
  error: unknown;
  onConfirm: (datasetId: string) => void;
}) {
  const { t } = useTranslation("evaluations");
  const errorText = useEvalErrorText();

  return (
    <EntitySheet
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      pending={pending}
      width="md"
      eyebrow={t("destructiveAction")}
      title={t("deleteEvaluationSuite")}
      description={t("permanentlyDeletesThisSuiteItsTest")}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!target || pending}
            onClick={() => {
              if (target) onConfirm(target.id);
            }}
          >
            {pending ? t("deleting") : t("deleteSuite")}
          </Button>
        </>
      }
    >
      {target ? (
        <div className="space-y-4">
          <EntityDetailList
            items={[
              { label: "Suite", value: target.name },
              { label: "ID", value: target.id, mono: true },
              { label: "Cases", value: `${target.cases.length}`, mono: true },
              { label: "Runs", value: `${target.runCount}`, mono: true },
            ]}
          />
          {error instanceof Error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {errorText(error)}
            </p>
          ) : null}
        </div>
      ) : null}
    </EntitySheet>
  );
}

export function RemoveCaseSheet({
  activeDataset,
  target,
  onClose,
  pending,
  error,
  onConfirm,
}: {
  activeDataset: EvalDatasetItem | null;
  target: EvalCaseItem | null;
  onClose: () => void;
  pending: boolean;
  error: unknown;
  onConfirm: (evalCase: EvalCaseItem) => void;
}) {
  const { t } = useTranslation("evaluations");
  const errorText = useEvalErrorText();

  return (
    <EntitySheet
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      pending={pending}
      width="md"
      eyebrow={activeDataset?.name ?? t("evaluationSuite")}
      title={t("removeTestCase")}
      description={t("removesThisRowFromFutureRuns")}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!activeDataset || !target || pending}
            onClick={() => {
              if (activeDataset && target) onConfirm(target);
            }}
          >
            {pending ? t("removing") : t("removeCase")}
          </Button>
        </>
      }
    >
      {target ? (
        <div className="space-y-4">
          <EntityDetailList
            items={[
              { label: "Case", value: target.title },
              { label: "ID", value: target.id, mono: true },
              { label: "Prompt", value: target.prompt },
            ]}
          />
          {error instanceof Error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {errorText(error)}
            </p>
          ) : null}
        </div>
      ) : null}
    </EntitySheet>
  );
}
