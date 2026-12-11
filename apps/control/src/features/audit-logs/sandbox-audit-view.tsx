import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { Fragment, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import type {
  Instance as Agent,
  PlatformAuditSortDirection,
  SandboxAuditEvent,
} from "@tali/contracts";
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleSlash2,
  Copy,
  ExternalLink,
  Eye,
  Filter,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  SquareTerminal,
  X,
} from "lucide-react";
import { formatConsoleTimestamp } from "@/components/shared/resource-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export type ProjectSandboxAuditEvent = SandboxAuditEvent & {
  instanceId: string;
  instanceName: string;
  sandboxName: string;
  agentPlatform: Agent["agentPlatform"];
};

export interface ProjectSandboxAuditSummary {
  id: string;
  name: string;
  sandboxName: string;
  status: Agent["status"];
  agentPlatform: Agent["agentPlatform"];
  eventCount: number;
  error?: string;
}

export type SandboxAuditTimeRange = "15m" | "1h" | "24h" | "all";
export type SandboxDecisionFilter = "all" | "blocked" | "allowed";

const BLOCKED_DECISIONS = new Set<SandboxAuditEvent["decision"]>([
  "DENIED",
  "BLOCKED",
  "REJECTED",
]);

const ALLOWED_DECISIONS = new Set<SandboxAuditEvent["decision"]>([
  "ALLOWED",
  "APPROVED",
]);

function isBlockedDecision(decision: SandboxAuditEvent["decision"]): boolean {
  return BLOCKED_DECISIONS.has(decision);
}

function DecisionMark({ decision }: { decision: SandboxAuditEvent["decision"] }) {
  if (BLOCKED_DECISIONS.has(decision)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-destructive">
        <CircleSlash2 className="size-3.5 shrink-0" />
        {decision}
      </span>
    );
  }
  if (ALLOWED_DECISIONS.has(decision)) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="size-3.5 shrink-0" />
        {decision}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
      <Eye className="size-3.5 shrink-0" />
      {decision}
    </span>
  );
}

function SeverityBadge({ severity }: { severity: SandboxAuditEvent["severity"] }) {
  const tone =
    severity === "CRIT" || severity === "HIGH"
      ? "border-destructive/30 bg-destructive/10 text-destructive"
      : severity === "MED"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
        : "border-border bg-muted/50 text-muted-foreground";
  return (
    <Badge variant="outline" className={cn("h-5 px-1.5 font-mono text-[10px]", tone)}>
      {severity}
    </Badge>
  );
}

function SandboxAuditDetailPanel({
  event,
  onClose,
  projectId,
}: {
  event: ProjectSandboxAuditEvent;
  onClose: () => void;
  projectId: string;
}) {
  const { formatDateTime: formatPlatformDateTime } = usePlatformFormatting();
  const [copied, setCopied] = useState(false);

  const formattedRaw = useMemo(() => {
    const trimmed = event.raw.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      try {
        return JSON.stringify(JSON.parse(trimmed), null, 2);
      } catch {
        return event.raw;
      }
    }
    return event.raw;
  }, [event.raw]);

  const copyRaw = async () => {
    try {
      await navigator.clipboard.writeText(formattedRaw);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Clipboard unavailable.
    }
  };

  return (
    <div className="border-t bg-muted/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <DecisionMark decision={event.decision} />
            <SeverityBadge severity={event.severity} />
            <Badge variant="outline" className="h-5 font-mono text-[10px] font-normal">
              {event.source}
            </Badge>
            {event.policy ? (
              <Badge variant="secondary" className="h-5 font-mono text-[10px] font-normal">
                {event.policy}
              </Badge>
            ) : null}
          </div>
          {event.summary ? <p className="text-sm font-medium text-foreground">{event.summary}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="sm" className="h-8 text-xs">
            <Link
              to="/$projectId/instances/$instanceId"
              params={{ projectId, instanceId: event.instanceId }}
              search={{ tab: "logs" }}
            >
              <SquareTerminal className="size-3.5" />
              Pod Logs
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="h-8 text-xs">
            <Link
              to="/$projectId/instances/$instanceId"
              params={{ projectId, instanceId: event.instanceId }}
            >
              <ExternalLink className="size-3.5" />
              Open Agent
            </Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            aria-label="Close audit detail"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-[11px] font-medium text-muted-foreground">Timestamp</dt>
          <dd className="mt-0.5 font-mono text-xs text-foreground">
            {formatPlatformDateTime(event.timestamp)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-muted-foreground">Sandbox</dt>
          <dd className="mt-0.5 font-mono text-xs text-foreground">
            {event.instanceName} ({event.sandboxName})
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-muted-foreground">Category</dt>
          <dd className="mt-0.5 text-xs text-foreground">{event.category || "—"}</dd>
        </div>
        <div>
          <dt className="text-[11px] font-medium text-muted-foreground">Matched Policy</dt>
          <dd className="mt-0.5 font-mono text-xs text-foreground">{event.policy || "—"}</dd>
        </div>
      </dl>

      {event.raw ? <div className="mt-3 overflow-hidden rounded-md border bg-background">
        <div className="flex items-center justify-between border-b bg-muted/30 px-3 py-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">Raw event</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-2 text-[11px]"
            onClick={() => void copyRaw()}
          >
            {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <pre className="max-h-56 overflow-auto p-3 font-mono text-[11px] leading-5 text-foreground">
          {formattedRaw}
        </pre>
      </div> : null}
    </div>
  );
}

export function serializeSandboxAuditCsv(events: readonly ProjectSandboxAuditEvent[]): string {
  const escapeCell = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const header = [
    "timestamp",
    "instance_id",
    "instance_name",
    "sandbox_name",
    "source",
    "category",
    "severity",
    "decision",
    "policy",
    "summary",
  ].join(",");
  const rows = events.map((event) =>
    [
      event.timestamp,
      event.instanceId,
      event.instanceName,
      event.sandboxName,
      event.source,
      event.category,
      event.severity,
      event.decision,
      event.policy ?? "",
      event.summary,
    ]
      .map(escapeCell)
      .join(","),
  );
  return [header, ...rows].join("\n");
}

export function SandboxAuditView({
  events,
  error,
  isFetching,
  isPending,
  live,
  onLiveChange,
  onRefresh,
  onSelectInstance,
  projectId,
  sandboxes,
  selectedInstanceId,
}: {
  events: readonly ProjectSandboxAuditEvent[];
  error: Error | null;
  isFetching: boolean;
  isPending: boolean;
  live: boolean;
  onLiveChange: (value: boolean) => void;
  onRefresh: () => void;
  onSelectInstance: (instanceId: string) => void;
  projectId: string;
  sandboxes: readonly ProjectSandboxAuditSummary[];
  selectedInstanceId: string;
}) {
  const { formatDateTime: formatPlatformDateTime } = usePlatformFormatting();
  const [query, setQuery] = useState("");
  const [decisionFilter, setDecisionFilter] = useState<SandboxDecisionFilter>("all");
  const [timeRange, setTimeRange] = useState<SandboxAuditTimeRange>("24h");
  const [direction, setDirection] = useState<PlatformAuditSortDirection>("desc");
  const [selectedEventId, setSelectedEventId] = useState<string>();
  const showSummary = events.some((event) => Boolean(event.summary));

  const timeFiltered = useMemo(() => {
    const rangeMs =
      timeRange === "15m"
        ? 15 * 60_000
        : timeRange === "1h"
          ? 60 * 60_000
          : timeRange === "24h"
            ? 24 * 60 * 60_000
            : null;
    if (rangeMs === null) return events;
    const cutoff = Date.now() - rangeMs;
    return events.filter((event) => {
      const ts = Date.parse(event.timestamp);
      return Number.isNaN(ts) || ts >= cutoff;
    });
  }, [events, timeRange]);

  const blockedCount = useMemo(
    () => timeFiltered.filter((event) => isBlockedDecision(event.decision)).length,
    [timeFiltered],
  );

  const visibleEvents = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = timeFiltered.filter((event) => {
      if (decisionFilter === "blocked" && !isBlockedDecision(event.decision)) return false;
      if (decisionFilter === "allowed" && !ALLOWED_DECISIONS.has(event.decision)) return false;
      if (!needle) return true;
      const haystack = [
        event.instanceName,
        event.sandboxName,
        event.source,
        event.category,
        event.decision,
        event.severity,
        event.policy ?? "",
        event.summary,
        event.raw,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(needle);
    });
    const factor = direction === "desc" ? -1 : 1;
    return [...filtered].sort(
      (left, right) => (Date.parse(left.timestamp) - Date.parse(right.timestamp)) * factor,
    );
  }, [decisionFilter, direction, query, timeFiltered]);

  const unavailableSandboxes = useMemo(
    () => sandboxes.filter((item) => Boolean(item.error)),
    [sandboxes],
  );

  const hasFilters =
    query.trim() !== ""
    || decisionFilter !== "all"
    || timeRange !== "24h"
    || selectedInstanceId !== "all";

  return (
    <Card variant="data">
      <CardHeader className="border-b py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <label className="relative min-w-[220px] flex-1 max-w-md">
            <span className="sr-only">Search sandbox runtime audit</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search summary, policy, sandbox, or raw event"
              className="h-9 pl-9"
            />
          </label>

          <Select value={selectedInstanceId} onValueChange={onSelectInstance}>
            <SelectTrigger aria-label="Filter by sandbox" className="h-9 w-56 max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                All sandboxes ({sandboxes.length})
              </SelectItem>
              {sandboxes.map((sandbox) => (
                <SelectItem key={sandbox.id} value={sandbox.id}>
                  {sandbox.name}
                  {sandbox.eventCount > 0 ? ` · ${sandbox.eventCount}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div
            role="group"
            aria-label="Filter by decision"
            className="inline-flex h-9 items-center rounded-md border bg-muted/30 p-0.5 text-xs"
          >
            <button
              type="button"
              onClick={() => setDecisionFilter("all")}
              className={cn(
                "h-8 rounded-sm px-2.5 font-medium transition-colors",
                decisionFilter === "all"
                  ? "bg-background text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setDecisionFilter("blocked")}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-sm px-2.5 font-medium transition-colors",
                decisionFilter === "blocked"
                  ? "bg-background text-destructive shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Blocked
              {blockedCount > 0 ? (
                <span className="rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] tabular-nums text-destructive">
                  {blockedCount}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => setDecisionFilter("allowed")}
              className={cn(
                "h-8 rounded-sm px-2.5 font-medium transition-colors",
                decisionFilter === "allowed"
                  ? "bg-background text-emerald-700 shadow-2xs dark:text-emerald-400"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Allowed
            </button>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select
              value={timeRange}
              onValueChange={(value) => setTimeRange(value as SandboxAuditTimeRange)}
            >
              <SelectTrigger aria-label="Time range" className="h-9 w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="15m">Last 15 minutes</SelectItem>
                <SelectItem value="1h">Last 1 hour</SelectItem>
                <SelectItem value="24h">Last 24 hours</SelectItem>
                <SelectItem value="all">All time</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant={live ? "secondary" : "outline"}
              size="sm"
              aria-pressed={live}
              className="h-9 gap-1.5"
              onClick={() => onLiveChange(!live)}
            >
              {live ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
              {live ? "Live" : "Paused"}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-9"
              aria-label="Refresh sandbox audit logs"
              disabled={isFetching}
              onClick={onRefresh}
            >
              {isFetching ? <Spinner /> : <RefreshCw className="size-4" />}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        {error ? (
          <div role="alert" className="border-b border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
            {error.message}
          </div>
        ) : null}

        {unavailableSandboxes.length > 0 ? (
          <div className="border-b bg-amber-500/5 px-4 py-2 text-xs text-amber-800 dark:text-amber-300">
            Audit stream temporarily unavailable for{" "}
            {unavailableSandboxes.map((item) => item.name).join(", ")}.
          </div>
        ) : null}

        {isPending ? (
          <div className="grid min-h-72 place-items-center text-sm text-muted-foreground">
            <div className="inline-flex items-center gap-2">
              <Spinner /> Loading Sandbox Runtime audit events…
            </div>
          </div>
        ) : visibleEvents.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-collapse text-left">
                <thead>
                  <tr className="border-b bg-muted/35 text-xs font-medium text-muted-foreground">
                    <th scope="col" className="w-36 px-4 py-2.5">
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 hover:text-foreground"
                        onClick={() =>
                          setDirection((current) => (current === "desc" ? "asc" : "desc"))
                        }
                      >
                        Time
                        {direction === "desc" ? (
                          <ArrowDown className="size-3" />
                        ) : (
                          <ArrowUp className="size-3" />
                        )}
                      </button>
                    </th>
                    <th scope="col" className="w-48 px-3 py-2.5">Sandbox</th>
                    <th scope="col" className="w-40 px-3 py-2.5">Category</th>
                    <th scope="col" className="w-36 px-3 py-2.5">Policy</th>
                    <th scope="col" className="w-28 px-3 py-2.5">Decision</th>
                    {showSummary ? <th scope="col" className="px-3 py-2.5">Summary</th> : null}
                    <th scope="col" className="w-10 px-3 py-2.5">
                      <span className="sr-only">Details</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {visibleEvents.map((event) => {
                    const selected = selectedEventId === event.id;
                    return (
                      <Fragment key={event.id}>
                        <tr
                          onClick={() =>
                            setSelectedEventId((current) =>
                              current === event.id ? undefined : event.id,
                            )
                          }
                          className={cn(
                            "cursor-pointer transition-colors hover:bg-muted/35",
                            selected && "bg-muted/35",
                            isBlockedDecision(event.decision) && "bg-destructive/[0.025]",
                          )}
                        >
                          <td className="px-4 py-2.5">
                            <time
                              dateTime={event.timestamp}
                              title={formatPlatformDateTime(event.timestamp)}
                              className="block truncate font-mono text-xs tabular-nums text-muted-foreground"
                            >
                              {formatConsoleTimestamp(event.timestamp)}
                            </time>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="block truncate text-xs font-medium text-foreground">
                              {event.instanceName}
                            </span>
                            <span className="block truncate font-mono text-[11px] text-muted-foreground">
                              {event.sandboxName}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="block truncate text-xs text-foreground">
                              {event.category || "—"}
                            </span>
                            <span className="block truncate font-mono text-[11px] text-muted-foreground">
                              {event.source}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="block truncate font-mono text-xs text-muted-foreground">
                              {event.policy || "—"}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <DecisionMark decision={event.decision} />
                          </td>
                          {showSummary ? (
                            <td className="px-3 py-2.5">
                              <span className="block truncate text-xs text-foreground">
                                {event.summary}
                              </span>
                            </td>
                          ) : null}
                          <td className="px-3 py-2.5 text-right">
                            <ChevronRight
                              className={cn(
                                "ml-auto size-4 text-muted-foreground transition-transform",
                                selected && "rotate-90 text-foreground",
                              )}
                            />
                          </td>
                        </tr>
                        {selected ? (
                          <tr>
                            <td colSpan={showSummary ? 7 : 6} className="p-0">
                              <SandboxAuditDetailPanel
                                event={event}
                                projectId={projectId}
                                onClose={() => setSelectedEventId(undefined)}
                              />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
              <span className="tabular-nums">
                Showing {visibleEvents.length} of {events.length} sandbox audit events
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="size-3.5" /> OpenShell Gateway &amp; Sandbox boundary trail
              </span>
            </div>
          </>
        ) : (
          <div className="grid min-h-72 place-items-center px-6 py-12 text-center">
            <div>
              {hasFilters ? (
                <Filter className="mx-auto size-7 text-muted-foreground" />
              ) : (
                <ShieldCheck className="mx-auto size-7 text-muted-foreground" />
              )}
              <h2 className="mt-4 font-medium">
                {hasFilters
                  ? "No matching sandbox audit events"
                  : sandboxes.length
                    ? "No sandbox policy events recorded yet"
                    : "No OpenShell sandboxes in this Project"}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {hasFilters
                  ? "Adjust the sandbox, decision, time range, or search filter."
                  : "Network policy blocks, gateway checks, and sandbox boundary decisions appear here automatically."}
              </p>
              {hasFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    setQuery("");
                    setDecisionFilter("all");
                    setTimeRange("24h");
                    onSelectInstance("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : null}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
