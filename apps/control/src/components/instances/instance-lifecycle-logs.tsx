import { useQuery } from "@tanstack/react-query";
import type {
  Instance as Agent,
  InstanceLifecycleEvent,
  InstanceLifecycleOperation,
} from "@tali/contracts";
import { AlertCircle, Check, CheckCircle2, Clock, Copy } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

function CopyChip({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1_500);
        });
      }}
      className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1 font-mono text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      title={`Copy ${label}`}
    >
      <span className="text-muted-foreground">{label}</span>
      <span className="max-w-[260px] truncate">{value}</span>
      {copied ? (
        <Check className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <Copy className="size-3 shrink-0 text-muted-foreground" />
      )}
    </button>
  );
}

function formatEventTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").replace("Z", " UTC");
}

function EventLevelIcon({ level }: { level: InstanceLifecycleEvent["level"] }) {
  if (level === "error") {
    return <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-destructive" />;
  }
  if (level === "warning") {
    return <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />;
  }
  return <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />;
}

export function InstanceLifecycleLogs({
  agent,
  operation: providedOperation,
  podTarget,
}: {
  agent: Agent;
  operation?: InstanceLifecycleOperation;
  podTarget?: string;
}) {
  const scope = useProjectQueryScope();
  const operationQuery = useQuery({
    queryKey: scope.key(
      "instance-lifecycle-operation",
      agent.id,
      agent.operationId ?? "none",
    ),
    queryFn: () =>
      api.getInstanceLifecycleOperation(agent.id, agent.operationId!),
    enabled: Boolean(agent.operationId) && !providedOperation,
    retry: 1,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === "succeeded" || status === "failed") return false;
      return agent.status === "PROVISIONING" || agent.status === "DESTROYING"
        ? 3_000
        : false;
    },
  });

  const operation = providedOperation ?? operationQuery.data;
  const events = operation?.events ?? [];
  const errorMessage = operation?.errorSummary ?? agent.error;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <CopyChip label="instanceId" value={agent.id} />
          {agent.operationId && !providedOperation ? (
            <CopyChip label="operationId" value={agent.operationId} />
          ) : null}
          {podTarget ? <CopyChip label="pod" value={podTarget} /> : null}
        </div>
        {agent.operationId && !providedOperation ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs"
            disabled={operationQuery.isFetching}
            onClick={() => void operationQuery.refetch()}
          >
            Refresh
          </Button>
        ) : null}
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3.5 py-3 font-mono text-xs whitespace-pre-wrap text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      <Card>
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-medium">
            <Clock className="size-3.5 text-muted-foreground" />
            <span>Lifecycle events</span>
          </div>
          {operation ? (
            <div className="flex items-center gap-2">
              {operation.stage ? (
                <Badge variant="outline" className="font-mono text-[11px]">
                  {operation.stage}
                </Badge>
              ) : null}
              <Badge
                variant={
                  operation.status === "failed"
                    ? "destructive"
                    : operation.status === "succeeded"
                      ? "secondary"
                      : "outline"
                }
                className="font-mono text-[11px]"
              >
                {operation.action} · {operation.status}
              </Badge>
            </div>
          ) : null}
        </div>
        <CardContent className="p-0">
          {events.length > 0 ? (
            <ol className="divide-y font-mono text-xs">
              {events.map((event) => (
                <li
                  key={event.sequence}
                  className={cn(
                    "flex items-start gap-3 px-4 py-2.5",
                    event.level === "error" && "bg-destructive/[0.03]",
                  )}
                >
                  <span className="w-7 shrink-0 text-right text-muted-foreground tabular-nums">
                    #{event.sequence}
                  </span>
                  <EventLevelIcon level={event.level} />
                  <span className="w-44 shrink-0 text-muted-foreground tabular-nums">
                    {formatEventTime(event.occurredAt)}
                  </span>
                  {event.stage ? (
                    <Badge
                      variant="outline"
                      className="h-5 shrink-0 px-1.5 font-mono text-[10px]"
                    >
                      {event.stage}
                    </Badge>
                  ) : null}
                  <span
                    className={cn(
                      "min-w-0 flex-1 whitespace-pre-wrap break-words",
                      event.level === "error" && "text-destructive",
                    )}
                  >
                    {event.message}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">
              {operationQuery.isPending
                ? "Loading lifecycle events…"
                : "No lifecycle events recorded for this instance."}
            </div>
          )}
        </CardContent>
      </Card>

      {agent.logs.length > 0 ? (
        <Card>
          <div className="border-b px-4 py-2.5 text-xs font-medium">
            Recorded runtime logs
          </div>
          <CardContent className="p-0">
            <pre className="max-h-[420px] overflow-auto bg-muted/30 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
              {agent.logs.join("\n")}
            </pre>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
