import { useCostFormatting } from "@/features/model-cost/use-cost-formatting";
import type { Instance as Agent, TraceSummary } from "@tali/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowUpRight,
  Clock3,
  Coins,
  Cpu,
  Waypoints,
} from "lucide-react";
import { useMemo, useState } from "react";
import { StatusBadge } from "@/components/shared/status";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  resolveCostRange,
  serializeCostFilters,
} from "@/features/model-cost/cost-utils";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { DetailCardHeader, RelativeTime } from "./instance-detail-shared";

type RunsCostWindow = "7d" | "30d";

const traceIdHexPattern = /^[0-9a-f]{32}$/;

function formatDuration(durationMs: number): string {
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  const seconds = durationMs / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const minutes = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${minutes}m ${rem}s`;
}

function TraceStatusPill({ status }: { status: TraceSummary["status"] }) {
  if (status === "error") return <StatusBadge label="Error" tone="danger" />;
  if (status === "running") {
    return <StatusBadge label="Running" tone="info" pulse />;
  }
  return <StatusBadge label="OK" tone="success" />;
}

export function InstanceRunsTracesTab({ agent }: { agent: Agent }) {
  const projectId = useCurrentProjectId();
  const scope = useProjectQueryScope();
  const [windowRange, setWindowRange] = useState<RunsCostWindow>("7d");
  const { usd, compactNumber, timeZone: timezone } = useCostFormatting();
  const dateRange = useMemo(
    () => resolveCostRange(windowRange),
    [windowRange],
  );

  const costSummary = useQuery({
    queryKey: scope.key(
      "instance-cost-summary",
      agent.id,
      dateRange.from,
      dateRange.to,
    ),
    queryFn: () =>
      api.getCostSummary({
        startTime: dateRange.from,
        endTime: dateRange.to,
        groupBy: "instance",
        filters: { instance: [agent.id] },
        timezone,
      }),
    retry: false,
    staleTime: 60_000,
  });

  const tracesQuery = useQuery({
    queryKey: scope.key("traces"),
    queryFn: api.listTraces,
    retry: false,
    staleTime: 30_000,
  });

  const instanceTraces = useMemo(() => {
    const all = tracesQuery.data?.data ?? [];
    return all
      .filter(
        (trace) =>
          trace.rootAgentName === agent.name ||
          trace.rootAgentName === agent.id,
      )
      .sort(
        (a, b) =>
          new Date(b.startTime).getTime() - new Date(a.startTime).getTime(),
      );
  }, [agent.id, agent.name, tracesQuery.data]);

  const errorTraceCount = useMemo(
    () => instanceTraces.filter((trace) => trace.status === "error").length,
    [instanceTraces],
  );

  const costFiltersParam = useMemo(
    () => serializeCostFilters({ instance: [agent.id] }),
    [agent.id],
  );

  const summary = costSummary.data;

  return (
    <div role="tabpanel" aria-label="Runs & Traces" className="space-y-5 pt-5">
      {/* Usage & Spend Strip */}
      <Card>
        <DetailCardHeader
          title="Usage & Spend"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={windowRange}
                onValueChange={(value) =>
                  setWindowRange(value as RunsCostWindow)
                }
              >
                <SelectTrigger
                  aria-label="Usage time range"
                  className="h-9 w-36 bg-card"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="7d">Last 7 days</SelectItem>
                  <SelectItem value="30d">Last 30 days</SelectItem>
                </SelectContent>
              </Select>
              <Button asChild variant="outline" size="sm" className="h-9">
                <Link
                  to="/$projectId/cost"
                  params={{ projectId }}
                  search={{
                    groupBy: "instance",
                    range: windowRange,
                    ...(costFiltersParam ? { filters: costFiltersParam } : {}),
                  }}
                >
                  Cost breakdown
                  <ArrowUpRight />
                </Link>
              </Button>
            </div>
          }
        />
        <div className="grid divide-y sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <div className="space-y-1 p-5">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Coins className="size-3.5" />
              Est. spend
            </div>
            <div className="font-mono text-xl font-semibold tabular-nums">
              {costSummary.isPending ? (
                <Skeleton className="h-7 w-20" />
              ) : summary ? (
                usd(summary.totalSpendUsd)
              ) : (
                "—"
              )}
            </div>
          </div>

          <div className="space-y-1 p-5">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Cpu className="size-3.5" />
              Total tokens
            </div>
            <div className="font-mono text-xl font-semibold tabular-nums">
              {costSummary.isPending ? (
                <Skeleton className="h-7 w-24" />
              ) : summary ? (
                compactNumber(summary.totalTokens)
              ) : (
                "—"
              )}
            </div>
            {summary && summary.totalTokens > 0 ? (
              <div className="font-mono text-[11px] tabular-nums text-muted-foreground">
                {compactNumber(summary.promptTokens)} in ·{" "}
                {compactNumber(summary.completionTokens)} out
              </div>
            ) : null}
          </div>

          <div className="space-y-1 p-5">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Activity className="size-3.5" />
              Model requests
            </div>
            <div className="font-mono text-xl font-semibold tabular-nums">
              {costSummary.isPending ? (
                <Skeleton className="h-7 w-16" />
              ) : summary ? (
                compactNumber(summary.requests)
              ) : (
                "—"
              )}
            </div>
          </div>

          <div className="space-y-1 p-5">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Waypoints className="size-3.5" />
              Recorded traces
            </div>
            <div className="font-mono text-xl font-semibold tabular-nums">
              {tracesQuery.isPending ? (
                <Skeleton className="h-7 w-14" />
              ) : (
                instanceTraces.length
              )}
            </div>
            {errorTraceCount > 0 ? (
              <div className="text-[11px] font-medium text-destructive">
                {errorTraceCount} failed
              </div>
            ) : null}
          </div>
        </div>
      </Card>

      {/* Recent Traces Table */}
      <Card variant="data">
        <DetailCardHeader
          title="Recent Traces"
          action={
            <Button asChild variant="outline" size="sm" className="h-9">
              <Link to="/$projectId/traces" params={{ projectId }} search={{}}>
                Open Traces
                <ArrowUpRight />
              </Link>
            </Button>
          }
        />
        {tracesQuery.isPending ? (
          <CardContent className="space-y-3 py-5">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </CardContent>
        ) : tracesQuery.isError ? (
          <CardContent className="space-y-3 py-6">
            <p role="alert" className="text-sm text-destructive">
              Traces could not be loaded.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void tracesQuery.refetch()}
            >
              Try again
            </Button>
          </CardContent>
        ) : instanceTraces.length ? (
          <div className="overflow-x-auto">
            <div className="min-w-[44rem]">
              <div className="grid grid-cols-[minmax(14rem,1.6fr)_6rem_5rem_6rem_8rem_6rem_8rem] items-center gap-3 border-b bg-muted/25 px-5 py-2.5 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                <span>Trace</span>
                <span>Status</span>
                <span className="text-right">Spans</span>
                <span className="text-right">Duration</span>
                <span className="text-right">Tokens</span>
                <span className="text-right">Cost</span>
                <span className="text-right">Started</span>
              </div>
              <div className="divide-y">
                {instanceTraces.slice(0, 25).map((trace) => {
                  const totalTokens = trace.inputTokens + trace.outputTokens;
                  const validTraceLink = traceIdHexPattern.test(trace.traceId);
                  return (
                    <Link
                      key={trace.traceId}
                      to="/$projectId/traces"
                      params={{ projectId }}
                      search={validTraceLink ? { traceId: trace.traceId } : {}}
                      className="grid min-h-13 grid-cols-[minmax(14rem,1.6fr)_6rem_5rem_6rem_8rem_6rem_8rem] items-center gap-3 px-5 py-3 text-xs transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium text-foreground">
                          {trace.title}
                        </div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">
                          {trace.traceId.slice(0, 12)}
                        </div>
                      </div>
                      <div>
                        <TraceStatusPill status={trace.status} />
                      </div>
                      <div className="text-right font-mono tabular-nums text-muted-foreground">
                        {trace.spanCount}
                      </div>
                      <div className="inline-flex items-center justify-end gap-1 font-mono tabular-nums text-muted-foreground">
                        <Clock3 className="size-3 shrink-0" />
                        {formatDuration(trace.durationMs)}
                      </div>
                      <div className="text-right font-mono tabular-nums text-muted-foreground">
                        {compactNumber(totalTokens)}
                      </div>
                      <div className="text-right font-mono font-medium tabular-nums">
                        {usd(trace.costUsd)}
                      </div>
                      <div className="text-right text-muted-foreground">
                        <RelativeTime value={trace.startTime} />
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <CardContent className="py-10 text-center">
            <Waypoints className="mx-auto size-6 text-muted-foreground/70" />
            <p className="mt-2.5 text-sm font-medium">
              No traces recorded for this Agent yet
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Open the Agent or TUI to run a task; spans and token usage will
              appear here automatically.
            </p>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
