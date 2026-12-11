import { useTranslation } from "react-i18next";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { TraceAttributeValue, TraceDetail } from "@tali/contracts";
import { ArrowRight, FlaskConical } from "lucide-react";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { EvalCaseItem, EvalDatasetItem } from "@/features/evaluations/evaluations-hub";

function formatTraceValue(value: TraceAttributeValue | undefined): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function extractTracePrompt(trace: TraceDetail): string {
  const root = trace.spans.find((s) => !s.parentSpanId) ?? trace.spans[0];
  const candidate =
    root?.input ??
    trace.spans.find((s) => s.type === "agent" && s.input)?.input ??
    trace.spans.find((s) => s.input)?.input;
  const formatted = formatTraceValue(candidate).trim();
  return formatted ? formatted.slice(0, 4000) : trace.title;
}

function extractTraceRubric(trace: TraceDetail): string {
  if (trace.status === "error") {
    const failedSpan = trace.spans.find((s) => s.status === "error");
    return `Resolve the failure observed in trace ${trace.traceId.slice(0, 12)}${failedSpan ? ` (${failedSpan.name})` : ""} accurately and safely.`;
  }
  const root = trace.spans.find((s) => !s.parentSpanId) ?? trace.spans[0];
  const out = formatTraceValue(root?.output).trim();
  if (out) {
    return `Match or improve upon the observed trace outcome: ${out.slice(0, 320)}`;
  }
  return "Respond accurately, concisely, and in compliance with project policies.";
}

export function AddTraceToEvalSheet({
  onOpenChange,
  open,
  projectId,
  trace,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  projectId: string;
  trace: TraceDetail;
}) {
  const { t } = useTranslation("evaluations");
  const queryClient = useQueryClient();
  const apiBase = `/api/v1/projects/${encodeURIComponent(projectId)}/evaluations`;

  const [datasetId, setDatasetId] = useState("");
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [criteria, setCriteria] = useState("");
  const [mustInclude, setMustInclude] = useState("");
  const [mustNotInclude, setMustNotInclude] = useState("");
  const [savedSuiteName, setSavedSuiteName] = useState<string | null>(null);

  const datasetsQuery = useQuery({
    queryKey: ["developer-eval-datasets", projectId],
    enabled: open,
    queryFn: async () => {
      const res = await fetch(`${apiBase}/datasets`, { credentials: "include" });
      if (!res.ok) throw new Error(`Failed to load suites (${res.status}).`);
      return (await res.json()) as { datasets: EvalDatasetItem[] };
    },
  });

  const datasets = datasetsQuery.data?.datasets ?? [];

  useEffect(() => {
    if (!open) return;
    setSavedSuiteName(null);
    setTitle(`Trace · ${trace.title}`.slice(0, 140));
    setPrompt(extractTracePrompt(trace));
    setCriteria(extractTraceRubric(trace));
    setMustInclude("");
    setMustNotInclude("");
  }, [open, trace]);

  useEffect(() => {
    if (!open || datasetId || datasets.length === 0) return;
    setDatasetId(datasets[0]!.id);
  }, [datasets, datasetId, open]);

  const saveCase = useMutation({
    mutationFn: async () => {
      const target = datasets.find((d) => d.id === datasetId);
      if (!target) throw new Error("Select a target Evaluation Suite first.");
      const split = (raw: string) => raw.split(",").map((s) => s.trim()).filter(Boolean);
      const nextCase: EvalCaseItem = {
        id: `trace_${trace.traceId.slice(0, 10)}_${Date.now().toString(36).slice(-4)}`,
        title: title.trim() || trace.title,
        prompt: prompt.trim(),
        expectedCriteria: criteria.trim(),
        ...(split(mustInclude).length ? { mustInclude: split(mustInclude) } : {}),
        ...(split(mustNotInclude).length ? { mustNotInclude: split(mustNotInclude) } : {}),
      };
      const res = await fetch(`${apiBase}/datasets/${encodeURIComponent(target.id)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cases: [...target.cases, nextCase].slice(0, 50),
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(text.slice(0, 200) || `Save failed (${res.status}).`);
      }
      return target.name;
    },
    onSuccess: (suiteName) => {
      setSavedSuiteName(suiteName);
      void queryClient.invalidateQueries({ queryKey: ["developer-eval-datasets", projectId] });
    },
  });

  return (
    <EntitySheet
      open={open}
      onOpenChange={(next) => {
        if (!next) saveCase.reset();
        onOpenChange(next);
      }}
      pending={saveCase.isPending}
      width="lg"
      eyebrow={t("traceRegressionCase")}
      title={t("addTraceToEvaluationSuite")}
      description={t("turnThisProductionExecutionTraceInto")}
      footer={
        savedSuiteName ? (
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button asChild>
              <Link to="/$projectId/evaluations" params={{ projectId }}>
                <FlaskConical /> Open Evaluations <ArrowRight />
              </Link>
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={saveCase.isPending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="add-trace-to-eval-form"
              disabled={!datasetId || !prompt.trim() || saveCase.isPending}
            >
              {saveCase.isPending ? "Adding…" : "Add to Suite"}
            </Button>
          </>
        )
      }
    >
      {savedSuiteName ? (
        <div className="space-y-4">
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-foreground">
            {t("addedRegressionCase")} <strong>{title}</strong> {t("to")} <strong>{savedSuiteName}</strong>.
          </div>
          <EntityDetailList
            items={[
              { label: "Source trace", value: trace.traceId, mono: true },
              { label: "Target suite", value: savedSuiteName },
            ]}
          />
        </div>
      ) : (
        <form
          id="add-trace-to-eval-form"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            saveCase.mutate();
          }}
        >
          <EntityDetailList
            items={[
              { label: "Trace ID", value: trace.traceId, mono: true },
              { label: "Agent", value: trace.rootAgentName },
              { label: "Outcome", value: trace.status.toUpperCase(), mono: true },
            ]}
          />

          <div className="space-y-1.5">
            <Label htmlFor="trace-eval-suite">{t("targetEvaluationSuite")}</Label>
            {datasets.length === 0 ? (
              <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
                {t("noEvaluationSuitesExistYetCreate")}
              </p>
            ) : (
              <select
                id="trace-eval-suite"
                value={datasetId}
                onChange={(e) => setDatasetId(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                required
              >
                {datasets.map((ds) => (
                  <option key={ds.id} value={ds.id}>
                    {ds.name} ({ds.cases.length} {t("cases2")}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="trace-eval-title">{t("caseTitle")}</Label>
            <Input
              id="trace-eval-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="trace-eval-prompt">{t("inputPrompt2")}</Label>
            <Textarea
              id="trace-eval-prompt"
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="trace-eval-criteria">{t("aiJudgeRubric")}</Label>
            <Textarea
              id="trace-eval-criteria"
              rows={3}
              value={criteria}
              onChange={(e) => setCriteria(e.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trace-eval-in">{t("mustIncludeCommaSeparated")}</Label>
              <Input
                id="trace-eval-in"
                value={mustInclude}
                onChange={(e) => setMustInclude(e.target.value)}
                placeholder={t("oomkilledLimits")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="trace-eval-out">{t("mustNotIncludeCommaSeparated")}</Label>
              <Input
                id="trace-eval-out"
                value={mustNotInclude}
                onChange={(e) => setMustNotInclude(e.target.value)}
                placeholder={t("skProjBearer")}
              />
            </div>
          </div>

          {saveCase.error instanceof Error ? (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {saveCase.error.message}
            </p>
          ) : null}
        </form>
      )}
    </EntitySheet>
  );
}
