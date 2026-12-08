import { Activity, CreditCard, MessageSquare, RefreshCw, Sparkles, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { PersonalHermesOverview } from "./personal-hermes-api";

function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "$0.00";
  if (value < 0.01) return "<$0.01";
  return `$${value.toFixed(2)}`;
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return Math.round(value).toLocaleString();
}

function formatDaysRemaining(iso: string | null): string | null {
  if (!iso) return null;
  const diffMs = Date.parse(iso) - Date.now();
  if (Number.isNaN(diffMs)) return null;
  const days = Math.max(0, Math.ceil(diffMs / 86_400_000));
  return days === 1 ? "1 day left" : `${days} days left`;
}

function numField(obj: Record<string, unknown>, ...keys: string[]): number {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "number" && Number.isFinite(val)) return val;
  }
  return 0;
}

function strField(obj: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "—";
}

export function HermesBudgetDialog({
  open,
  onOpenChange,
  overview,
  loading,
  onRefresh,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  overview: PersonalHermesOverview | undefined;
  loading?: boolean;
  onRefresh: () => void;
}) {
  const budget = overview?.budget;
  const analytics = overview?.analytics;
  const pct = budget?.percentUsed ?? null;
  const resetsIn = formatDaysRemaining(budget?.budgetResetsAt ?? null);

  const statusMeta =
    pct === null
      ? { label: "Uncapped", tone: "border-border bg-muted/50 text-muted-foreground", bar: "bg-primary" }
      : pct >= 100
        ? { label: "Limit reached", tone: "border-destructive/30 bg-destructive/10 text-destructive", bar: "bg-destructive" }
        : pct >= 80
          ? { label: "Near limit", tone: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300", bar: "bg-amber-500" }
          : { label: "Normal", tone: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300", bar: "bg-emerald-500" };

  const totalTokens = budget?.instanceTotalTokens ?? 0;
  const inputTokens = analytics?.totalInputTokens ?? 0;
  const outputTokens = analytics?.totalOutputTokens ?? 0;
  const cacheTokens = analytics?.totalCacheReadTokens ?? 0;
  const cacheRate = inputTokens > 0 ? Math.min(100, Math.round((cacheTokens / inputTokens) * 1000) / 10) : 0;

  const dailyPoints = (analytics?.daily ?? []).slice(-14).map((item) => {
    const tokens =
      numField(item, "total_tokens", "tokens")
      || numField(item, "input_tokens", "total_input") + numField(item, "output_tokens", "total_output");
    const cost = numField(item, "actual_cost", "estimated_cost", "cost", "total_cost");
    return {
      day: strField(item, "date", "day"),
      tokens,
      cost,
    };
  });
  const maxDailyMetric = Math.max(1, ...dailyPoints.map((p) => p.tokens || p.cost));

  const modelRows = (analytics?.models ?? []).map((row) => ({
    name: strField(row, "model", "name", "model_name"),
    calls: numField(row, "api_calls", "calls", "sessions", "count"),
    input: numField(row, "input_tokens", "total_input", "prompt_tokens"),
    output: numField(row, "output_tokens", "total_output", "completion_tokens"),
    cost: numField(row, "actual_cost", "estimated_cost", "total_actual_cost", "total_estimated_cost", "cost"),
  }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl gap-5 p-6">
        <DialogHeader className="flex-row items-center justify-between space-y-0 pr-6">
          <div className="flex items-center gap-2.5">
            <span className="grid size-8 place-items-center rounded-lg border border-border bg-muted/50 text-primary">
              <CreditCard className="size-4" />
            </span>
            <div>
              <DialogTitle className="text-base font-semibold">Budget & Usage</DialogTitle>
              <p className="font-mono text-[11px] text-muted-foreground">
                {overview?.instance.name ?? "personal-hermes"}
                {overview?.instance.modelRoutingName ? ` · ${overview.instance.modelRoutingName}` : ""}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground"
            disabled={loading}
            aria-label="Refresh usage"
            onClick={onRefresh}
          >
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          </Button>
        </DialogHeader>

        {/* Project Budget & Period Progress */}
        <section className="rounded-xl border border-border bg-muted/20 p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Project Budget</span>
              {budget?.budgetDuration && (
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] uppercase">
                  {budget.budgetDuration}
                </span>
              )}
              {resetsIn && <span>· {resetsIn}</span>}
            </div>
            <Badge variant="outline" className={cn("h-5 text-[10px] font-medium", statusMeta.tone)}>
              {statusMeta.label}
            </Badge>
          </div>

          <div className="mt-2 flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-semibold tabular-nums text-foreground">
                {formatUsd(budget?.projectSpendUsd ?? 0)}
              </span>
              {budget?.hardBudgetUsd !== null && budget?.hardBudgetUsd !== undefined ? (
                <span className="text-sm tabular-nums text-muted-foreground">
                  / {formatUsd(budget.hardBudgetUsd)}
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">no hard cap configured</span>
              )}
            </div>
            <span className="text-xs tabular-nums text-muted-foreground">
              Personal spend: <strong className="font-medium text-foreground">{formatUsd(budget?.instanceSpendUsd ?? 0)}</strong>
            </span>
          </div>

          {pct !== null && (
            <div className="mt-3">
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={cn("h-full rounded-full transition-[width]", statusMeta.bar)}
                  style={{ width: `${Math.max(2, Math.min(100, pct))}%` }}
                />
                <div
                  title="Soft warning threshold (80%)"
                  className="pointer-events-none absolute top-0 bottom-0 left-[80%] w-px bg-foreground/30"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums text-muted-foreground">
                <span>{pct.toFixed(1)}% used</span>
                <span>Soft 80% · Hard 100%</span>
              </div>
            </div>
          )}
        </section>

        {/* 3 KPI Tiles */}
        <section className="grid grid-cols-3 gap-3">
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Zap className="size-3.5 text-primary" />
              <span>Total Tokens</span>
            </div>
            <div className="mt-1.5 text-lg font-semibold tabular-nums text-foreground">
              {formatNumber(totalTokens)}
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
              In {formatNumber(inputTokens)} · Out {formatNumber(outputTokens)}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <MessageSquare className="size-3.5 text-primary" />
              <span>Conversations</span>
            </div>
            <div className="mt-1.5 text-lg font-semibold tabular-nums text-foreground">
              {formatNumber(analytics?.totalSessions ?? 0)}
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
              {formatNumber(analytics?.totalMessages ?? 0)} messages · {formatNumber(budget?.instanceCalls ?? 0)} calls
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Sparkles className="size-3.5 text-primary" />
              <span>{budget?.tpmLimit ? "TPM Limit" : "Cache Hit"}</span>
            </div>
            <div className="mt-1.5 text-lg font-semibold tabular-nums text-foreground">
              {budget?.tpmLimit ? formatNumber(budget.tpmLimit) : `${cacheRate}%`}
            </div>
            <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
              {overview?.instance.contextLength
                ? `Context ${Math.round(overview.instance.contextLength / 1000)}k`
                : `${analytics?.periodDays ?? 30}d window`}
            </div>
          </div>
        </section>

        {/* Daily Activity Sparkline */}
        {dailyPoints.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <Activity className="size-3.5 text-muted-foreground" />
                Daily Activity (Last {dailyPoints.length}d)
              </span>
            </div>
            <div className="flex h-16 items-end gap-1 rounded-lg border border-border bg-muted/15 px-3 py-2">
              {dailyPoints.map((point) => {
                const value = point.tokens || point.cost;
                const heightPct = Math.max(8, Math.round((value / maxDailyMetric) * 100));
                return (
                  <div
                    key={point.day}
                    title={`${point.day}: ${formatNumber(point.tokens)} tokens · ${formatUsd(point.cost)}`}
                    className="flex flex-1 flex-col items-center justify-end gap-1"
                    style={{ height: "100%" }}
                  >
                    <div
                      className="w-full rounded-t bg-primary/75 transition-all hover:bg-primary"
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Model Breakdown Table */}
        <section className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-foreground">Model Breakdown</span>
            <span className="text-[11px] text-muted-foreground">
              Last {analytics?.periodDays ?? 30} days
            </span>
          </div>
          {modelRows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-5 text-center text-xs text-muted-foreground">
              No model usage recorded in Hermes yet. Start a conversation to see per-model token and cost metrics.
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 text-[11px] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-3 py-2 text-right font-medium">Calls</th>
                    <th className="px-3 py-2 text-right font-medium">Input</th>
                    <th className="px-3 py-2 text-right font-medium">Output</th>
                    <th className="px-3 py-2 text-right font-medium">Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono text-[11px] tabular-nums">
                  {modelRows.map((row) => (
                    <tr key={row.name} className="hover:bg-muted/20">
                      <td className="max-w-[14rem] truncate px-3 py-2 font-medium text-foreground" title={row.name}>
                        {row.name}
                      </td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{formatNumber(row.calls)}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{formatNumber(row.input)}</td>
                      <td className="px-3 py-2 text-right text-muted-foreground">{formatNumber(row.output)}</td>
                      <td className="px-3 py-2 text-right font-medium text-foreground">{formatUsd(row.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
