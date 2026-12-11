import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useTranslation } from "react-i18next";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  AlertTriangle,
  Clock3,
  FlaskConical,
  RefreshCw,
  Waypoints,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { AddTraceToEvalSheet } from "@/features/traces/add-trace-to-eval-sheet";
import { TraceWorkbench } from "@/features/traces/trace-workbench";
import { useIsAgentDeveloper } from "@/hooks/use-is-agent-developer";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type TraceTimeRange = "1h" | "1d" | "7d" | "30d" | "all";

const TRACE_RANGES: ReadonlyArray<{ id: TraceTimeRange; ms: number | null }> = [
  { id: "1h", ms: 3_600_000 },
  { id: "1d", ms: 86_400_000 },
  { id: "7d", ms: 7 * 86_400_000 },
  { id: "30d", ms: 30 * 86_400_000 },
  { id: "all", ms: null },
];

const traceRangeSearch = z.preprocess(
  (value) => typeof value === "string" && ["1h", "1d", "7d", "30d", "all"].includes(value) ? value : undefined,
  z.enum(["1h", "1d", "7d", "30d", "all"]).optional(),
);

export const Route = createFileRoute("/$projectId/traces")({
  component: TracesPage,
  validateSearch: z.object({
    traceId: z.string().regex(/^[0-9a-f]{32}$/).optional(),
    range: traceRangeSearch,
  }),
});

function TracePageSkeleton() {
  const { t } = useTranslation("traces");
  return (
    <div className="space-y-3" aria-label={t("loadingTraces")}>
      <Skeleton className="h-20 w-full" />
      <div className="overflow-hidden rounded-lg border">
        <Skeleton className="h-40 rounded-none" />
        <div className="grid min-h-[38rem] lg:grid-cols-[1.55fr_0.85fr]">
          <Skeleton className="rounded-none border-r" />
          <Skeleton className="rounded-none" />
        </div>
      </div>
    </div>
  );
}

function TraceLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation("traces");
  return (
    <section className="grid min-h-80 place-items-center border border-dashed px-6 py-10 text-center" aria-labelledby="trace-load-error">
      <div className="max-w-md">
        <span className="mx-auto grid size-10 place-items-center rounded-full bg-destructive/10 text-destructive">
          <AlertTriangle className="size-4" />
        </span>
        <h2 id="trace-load-error" className="mt-3 font-sans text-base font-semibold">{t("tracesCouldNotBeLoaded")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{message}</p>
        <Button type="button" variant="outline" className="mt-4 h-11" onClick={onRetry}>
          <RefreshCw />
          {t("tryAgain")}
        </Button>
      </div>
    </section>
  );
}

function TracesPage() {
  const { formatDateTime: formatPlatformDateTime } = usePlatformFormatting();
  const { t } = useTranslation("traces");
  const projectId = useCurrentProjectId();
  const permissions = useProjectPermissions();
  const canAddToEval = useIsAgentDeveloper(projectId) && permissions.canCreateAgents;
  const scope = useProjectQueryScope();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const range: TraceTimeRange = search.range ?? "all";
  const [selectedTraceId, setSelectedTraceId] = useState(search.traceId ?? "");
  const [addToEvalOpen, setAddToEvalOpen] = useState(false);
  const traces = useQuery({
    queryKey: scope.key("traces"),
    queryFn: api.listTraces,
    retry: false,
  });

  const filteredTraces = useMemo(() => {
    const all = traces.data?.data ?? [];
    const windowMs = TRACE_RANGES.find((r) => r.id === range)?.ms ?? null;
    if (windowMs === null) return all;
    const cutoff = Date.now() - windowMs;
    return all.filter((trace) => {
      const ts = Date.parse(trace.startTime);
      return Number.isNaN(ts) || ts >= cutoff;
    });
  }, [range, traces.data]);

  const setRange = (nextRange: TraceTimeRange) => {
    void navigate({
      replace: true,
      search: (prev) => ({
        ...prev,
        range: nextRange === "all" ? undefined : nextRange,
      }),
    });
  };

  useEffect(() => {
    if (!filteredTraces.length) return;
    if (!selectedTraceId || !filteredTraces.some((trace) => trace.traceId === selectedTraceId)) {
      const traceId = filteredTraces[0]!.traceId;
      setSelectedTraceId(traceId);
      void navigate({
        replace: true,
        search: (prev) => ({ ...prev, traceId }),
      });
    }
  }, [filteredTraces, navigate, selectedTraceId]);

  useEffect(() => {
    if (search.traceId && search.traceId !== selectedTraceId) {
      setSelectedTraceId(search.traceId);
    }
  }, [search.traceId, selectedTraceId]);

  const selectTrace = (traceId: string) => {
    setSelectedTraceId(traceId);
    void navigate({
      replace: true,
      search: (prev) => ({ ...prev, traceId }),
    });
  };

  const detail = useQuery({
    queryKey: scope.key("trace", selectedTraceId),
    queryFn: () => api.getTrace(selectedTraceId),
    enabled: Boolean(selectedTraceId) && filteredTraces.some((trace) => trace.traceId === selectedTraceId),
    retry: false,
  });

  const selectedSummary = filteredTraces.find((trace) => trace.traceId === selectedTraceId);
  const error = traces.error ?? detail.error;
  const retry = () => {
    void traces.refetch();
    if (selectedTraceId) void detail.refetch();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t("traces")}
        description={t("executionTimelinesOutcomesAndFailuresFor")}
        actions={
          <div
            role="group"
            aria-label={t("timeRange")}
            className="inline-flex h-9 items-center rounded-lg border border-border bg-muted/40 p-0.5 text-xs"
          >
            {TRACE_RANGES.map((item) => {
              const active = range === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setRange(item.id)}
                  className={cn(
                    "h-8 rounded-md px-2.5 font-mono text-xs transition-colors",
                    active
                      ? "bg-background font-semibold text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(`range.${item.id}`)}
                </button>
              );
            })}
          </div>
        }
      />

      {traces.isPending ? (
        <TracePageSkeleton />
      ) : error ? (
        <TraceLoadError message={error.message} onRetry={retry} />
      ) : filteredTraces.length ? (
        <>
          <section className="flex flex-col gap-3 border border-border/70 bg-background px-4 py-3 sm:flex-row sm:items-center sm:justify-between" aria-label={t("traceSelection")}>
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-link">
                <Waypoints className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-medium">{t("agentExecution")}</p>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {selectedSummary ? (
                <div className="hidden items-center gap-2 text-[11px] text-muted-foreground xl:flex">
                  <Clock3 className="size-3.5" />
                  {formatPlatformDateTime(selectedSummary.startTime)}
                  {selectedSummary.flowId ? (
                    <Badge variant="secondary" className="font-mono">{selectedSummary.flowId}</Badge>
                  ) : null}
                </div>
              ) : null}
              <Select value={selectedTraceId} onValueChange={selectTrace}>
                <SelectTrigger size="lg" className="h-11 w-full bg-background sm:w-[21rem]" aria-label={t("selectTrace")}>
                  <SelectValue placeholder={t("selectTrace")} />
                </SelectTrigger>
                <SelectContent align="end">
                  {filteredTraces.map((trace) => (
                    <SelectItem key={trace.traceId} value={trace.traceId}>
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={trace.status === "error" ? "size-2 rounded-full bg-destructive" : "size-2 rounded-full bg-emerald-500"} />
                        <span className="truncate">{trace.title}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {canAddToEval && detail.data ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 gap-1.5"
                  onClick={() => setAddToEvalOpen(true)}
                >
                  <FlaskConical className="size-4" />
                  {t("addToEvalSuite")}
                </Button>
              ) : null}
            </div>
          </section>

          {detail.isPending || !detail.data ? (
            <TracePageSkeleton />
          ) : (
            <>
              <TraceWorkbench key={detail.data.traceId} trace={detail.data} />
              {canAddToEval ? (
                <AddTraceToEvalSheet
                  open={addToEvalOpen}
                  onOpenChange={setAddToEvalOpen}
                  projectId={projectId}
                  trace={detail.data}
                />
              ) : null}
            </>
          )}
        </>
      ) : (
        <section className="grid place-items-center rounded-lg border border-dashed px-6 py-12 text-center">
          <div>
            <FlaskConical className="mx-auto size-6 text-muted-foreground" />
            <h2 className="mt-3 font-sans text-base font-semibold">
              {traces.data?.data.length ? t("noTracesInTheLast", { value1: t(`range.${range}`) }) : t("noAgentTracesYet")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {traces.data?.data.length
                ? t("tryWideningTheTimeWindowTo")
                : t("runAnAgentYouOwnOr")}
            </p>
            {traces.data?.data.length ? (
              <Button type="button" variant="outline" size="sm" className="mt-4" onClick={() => setRange("all")}>
                {t("showAllTraces")}
              </Button>
            ) : null}
          </div>
        </section>
      )}
    </div>
  );
}
