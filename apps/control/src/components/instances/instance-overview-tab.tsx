import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import {
  isServiceServingMode,
  type AgentInstanceRuntimeView,
  type Instance as Agent,
} from "@tali/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Cpu,
  HardDrive,
  MemoryStick,
  Radio,
  RefreshCw,
  Server,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { resolveProvisioningState } from "@/components/agents/provisioning-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { formatUptime } from "./instance-detail-model";
import { CopyableValue, DetailCardHeader } from "./instance-detail-shared";

function formatMillicores(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value >= 1000) {
    const cores = value / 1000;
    return `${Number.isInteger(cores) ? cores : cores.toFixed(2)} vCPU`;
  }
  return `${value}m`;
}

function formatBytes(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value === 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let current = value;
  let index = 0;
  while (current >= 1024 && index < units.length - 1) {
    current /= 1024;
    index += 1;
  }
  const formatted = current >= 100 ? current.toFixed(0) : current >= 10 ? current.toFixed(1) : current.toFixed(2);
  return `${formatted.replace(/\.0+$/, "")} ${units[index]}`;
}

function OverviewCardHeader({
  action,
  icon: Icon,
  title,
}: {
  action?: ReactNode;
  icon: typeof Cpu;
  title: string;
}) {
  return (
    <div className="flex min-h-[3.25rem] items-center justify-between gap-3 border-b px-5 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="truncate text-sm font-semibold">{title}</h2>
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  );
}

function DonutGauge({
  percent,
  accentClass,
  label,
  loading,
}: {
  percent: number | null;
  accentClass: string;
  label: string;
  loading?: boolean;
}) {
  const size = 124;
  const strokeWidth = 12;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = percent === null ? 0 : Math.min(100, Math.max(0, percent));
  const dashOffset = circumference * (1 - clamped / 100);

  const toneClass =
    percent === null
      ? "text-muted-foreground/30"
      : percent >= 85
        ? "text-destructive"
        : percent >= 70
          ? "text-amber-500"
          : accentClass;

  return (
    <div className="relative flex size-[124px] shrink-0 items-center justify-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        role="img"
        aria-label={`${label} usage ${percent === null ? "unavailable" : `${percent}%`}`}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          className="text-muted/60"
        />
        {percent !== null ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className={cn("transition-[stroke-dashoffset] duration-500 ease-out", toneClass)}
          />
        ) : null}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-xl font-semibold tabular-nums tracking-tight">
          {loading ? "…" : percent === null ? "—" : `${percent < 1 && percent > 0 ? "<1" : Math.round(percent)}%`}
        </span>
        <span className="text-[11px] text-muted-foreground">{label}</span>
      </div>
    </div>
  );
}

function ResourceDonutCard({
  accentClass,
  badge,
  icon,
  loading,
  metrics,
  percent,
  title,
  unitLabel,
}: {
  accentClass: string;
  badge?: ReactNode;
  icon: typeof Cpu;
  loading?: boolean;
  metrics: Array<{ label: string; value: ReactNode; mono?: boolean }>;
  percent: number | null;
  title: string;
  unitLabel: string;
}) {
  return (
    <Card variant="data" className="flex flex-col">
      <OverviewCardHeader icon={icon} title={title} action={badge} />
      <div className="flex flex-1 items-center gap-6 p-5">
        <DonutGauge
          percent={percent}
          accentClass={accentClass}
          label={unitLabel}
          loading={loading ?? false}
        />
        <dl className="min-w-0 flex-1 space-y-2.5 text-xs">
          {metrics.map((row) => (
            <div
              key={row.label}
              className="flex min-h-6 items-center justify-between gap-3 border-b border-border/50 pb-1.5 last:border-b-0 last:pb-0"
            >
              <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
              <dd
                className={cn(
                  "min-w-0 truncate text-right font-medium",
                  row.mono && "font-mono text-[11px] tabular-nums",
                )}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

function ServiceEndpointCard({
  agent,
  projectId,
}: {
  agent: Agent;
  projectId: string;
}) {
  const [healthResult, setHealthResult] = useState<
    { ok: boolean; label: string } | null
  >(null);
  const [checking, setChecking] = useState(false);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "";
  const basePath = `/api/v1/projects/${encodeURIComponent(projectId)}/instances/${encodeURIComponent(agent.id)}/service`;
  const a2aUrl = `${origin}${basePath}/a2a`;
  const cardUrl = `${origin}${basePath}/.well-known/agent-card.json`;
  const turnsUrl = `${origin}${basePath}/v1/turns`;
  const ready = agent.status === "READY" && agent.httpEndpoint?.status === "READY";

  async function checkHealth() {
    setChecking(true);
    setHealthResult(null);
    try {
      const response = await fetch(`${basePath}/health`, {
        credentials: "include",
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        runtime?: string;
        detail?: string;
        error?: string;
      };
      if (response.ok && payload.ok) {
        setHealthResult({
          ok: true,
          label: `${payload.runtime ?? "codex-app-server"} · ok`,
        });
      } else {
        setHealthResult({
          ok: false,
          label: payload.detail ?? payload.error ?? `HTTP ${response.status}`,
        });
      }
    } catch (error) {
      setHealthResult({
        ok: false,
        label: error instanceof Error ? error.message : "Health check failed",
      });
    } finally {
      setChecking(false);
    }
  }

  return (
    <Card variant="data">
      <OverviewCardHeader
        icon={Radio}
        title="Service Endpoint"
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
              {agent.servingMode === "service" ? "Service" : "Hybrid"}
            </Badge>
            <Badge
              variant={ready ? "outline" : "secondary"}
              className="h-5 px-1.5 text-[10px]"
            >
              {ready
                ? "A2A 1.0 · Ready"
                : agent.status === "READY"
                  ? "Endpoint Unavailable"
                  : "Starting"}
            </Badge>
            {healthResult ? (
              <span
                className={cn(
                  "font-mono text-xs",
                  healthResult.ok
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-destructive",
                )}
              >
                {healthResult.label}
              </span>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={!ready || checking}
              onClick={() => void checkHealth()}
            >
              <Radio className="size-3.5" />
              {checking ? "Checking…" : "Check Health"}
            </Button>
          </div>
        }
      />
      <div className="p-5">
        <dl className="grid gap-4 lg:grid-cols-3">
          <div className="min-w-0 space-y-1">
            <dt className="text-xs text-muted-foreground">A2A JSON-RPC</dt>
            <dd className="min-w-0">
              <CopyableValue value={a2aUrl} displayValue={`${basePath}/a2a`} />
            </dd>
          </div>
          <div className="min-w-0 space-y-1">
            <dt className="text-xs text-muted-foreground">Agent Card</dt>
            <dd className="min-w-0">
              <CopyableValue
                value={cardUrl}
                displayValue={`${basePath}/.well-known/agent-card.json`}
              />
            </dd>
          </div>
          <div className="min-w-0 space-y-1">
            <dt className="text-xs text-muted-foreground">HTTP / SSE Turns</dt>
            <dd className="min-w-0">
              <CopyableValue
                value={turnsUrl}
                displayValue={`${basePath}/v1/turns`}
              />
            </dd>
          </div>
        </dl>
      </div>
    </Card>
  );
}

function ProvisioningSummary({ agent }: { agent: Agent }) {
  const projectId = useCurrentProjectId();
  const state = resolveProvisioningState({
    status: agent.status,
    ...(agent.provisioningStage ? { stage: agent.provisioningStage } : {}),
  });

  if (agent.status === "FAILED") {
    return (
      <Card className="border-destructive/25 bg-destructive/[0.025]">
        <DetailCardHeader
          title="This Agent could not start"
          description="Its capabilities are preserved, but they cannot be used until provisioning succeeds."
        />
        <CardContent className="space-y-4">
          <p
            role="alert"
            className="border-l-2 border-destructive bg-destructive/5 px-3 py-3 text-sm text-destructive"
          >
            {agent.error ?? "The runtime did not return a failure summary."}
          </p>
          <Button asChild variant="outline" className="min-h-11">
            <Link
              to="/$projectId/instances/$instanceId"
              params={{ projectId, instanceId: agent.id }}
              search={{ tab: "logs" }}
            >
              Review logs
            </Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-primary/20 bg-primary/[0.025]">
      <DetailCardHeader
        title="Preparing this Agent"
        description={`${state.activeIndex} of 6 stages complete · ${state.definition.description}`}
      />
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span>{state.statusLabel}</span>
          <span className="tabular-nums text-muted-foreground">
            {state.progress}%
          </span>
        </div>
        <Progress
          value={state.progress}
          aria-label="Agent preparation progress"
          aria-valuetext={`${state.progress}% complete`}
        />
        <Button asChild variant="link" className="h-auto min-h-11 px-0">
          <Link
            to="/$projectId/instances/$instanceId"
            params={{ projectId, instanceId: agent.id }}
            search={{ tab: "logs" }}
          >
            Follow preparation evidence
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export function InstanceOverviewTab({
  agent,
  runtimeView,
}: {
  agent: Agent;
  includeSandboxAudit?: boolean;
  modelRoutingName?: string;
  runtimeView?: AgentInstanceRuntimeView;
}) {
  const { locale, timeZone } = usePlatformFormatting();
  const projectId = useCurrentProjectId();
  const scope = useProjectQueryScope();
  const uptime = formatUptime(agent);

  const resourcesQuery = useQuery({
    queryKey: scope.key("instance-resources", agent.id),
    queryFn: () => api.getAgentResources(agent.id),
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });

  const data = resourcesQuery.data;
  const isCodingAgent =
    data?.storage.isCodingAgent ??
    (agent.agentPlatform === "codex" || agent.agentPlatform === "claude");
  const showStorage = Boolean(data?.storage.attached || isCodingAgent);

  const collectedTime = data?.collectedAt
    ? new Date(data.collectedAt).toLocaleTimeString(locale, { timeZone, ...{
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      } })
    : null;

  return (
    <div role="tabpanel" aria-label="Overview" className="space-y-5 pt-5">
      {agent.status !== "READY" && agent.status !== "DESTROYING" ? (
        <ProvisioningSummary agent={agent} />
      ) : null}

      {isServiceServingMode(agent.servingMode) ? (
        <ServiceEndpointCard agent={agent} projectId={projectId} />
      ) : null}

      {/* Resource Telemetry */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">Runtime Resources</h2>
          <div className="flex items-center gap-3">
            {collectedTime ? (
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {collectedTime}
              </span>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs"
              disabled={resourcesQuery.isFetching}
              onClick={() => void resourcesQuery.refetch()}
            >
              <RefreshCw
                className={cn(
                  "size-3.5",
                  resourcesQuery.isFetching && "animate-spin",
                )}
              />
              Refresh
            </Button>
          </div>
        </div>

        <div
          className={cn(
            "grid gap-5",
            showStorage ? "lg:grid-cols-3" : "lg:grid-cols-2",
          )}
        >
          <ResourceDonutCard
            title="CPU"
            icon={Cpu}
            unitLabel="CPU"
            accentClass="text-sky-500"
            loading={resourcesQuery.isPending}
            percent={data?.cpu.usagePercent ?? null}
            badge={
              data?.cpu.limitMillicores ? (
                <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px]">
                  Limit {formatMillicores(data.cpu.limitMillicores)}
                </Badge>
              ) : undefined
            }
            metrics={[
              {
                label: "Used",
                value: formatMillicores(data?.cpu.usedMillicores),
                mono: true,
              },
              {
                label: "Request",
                value: formatMillicores(data?.cpu.requestMillicores),
                mono: true,
              },
              {
                label: "Limit",
                value: formatMillicores(data?.cpu.limitMillicores),
                mono: true,
              },
            ]}
          />

          <ResourceDonutCard
            title="Memory"
            icon={MemoryStick}
            unitLabel="Memory"
            accentClass="text-violet-500"
            loading={resourcesQuery.isPending}
            percent={data?.memory.usagePercent ?? null}
            badge={
              data?.memory.limitBytes ? (
                <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px]">
                  Limit {formatBytes(data.memory.limitBytes)}
                </Badge>
              ) : undefined
            }
            metrics={[
              {
                label: "Used",
                value: formatBytes(data?.memory.usedBytes),
                mono: true,
              },
              {
                label: "Request",
                value: formatBytes(data?.memory.requestBytes),
                mono: true,
              },
              {
                label: "Limit",
                value: formatBytes(data?.memory.limitBytes),
                mono: true,
              },
            ]}
          />

          {showStorage ? (
            <ResourceDonutCard
              title="Workspace PVC"
              icon={HardDrive}
              unitLabel="Storage"
              accentClass="text-emerald-500"
              loading={resourcesQuery.isPending}
              percent={data?.storage.usagePercent ?? null}
              badge={
                <Badge
                  variant={data?.storage.attached ? "secondary" : "outline"}
                  className="h-5 px-1.5 text-[10px]"
                >
                  {data?.storage.phase ?? (data?.storage.attached ? "Bound" : "Not mounted")}
                </Badge>
              }
              metrics={[
                {
                  label: "Used",
                  value: formatBytes(data?.storage.usedBytes),
                  mono: true,
                },
                {
                  label: "Capacity",
                  value: formatBytes(data?.storage.capacityBytes),
                  mono: true,
                },
                {
                  label: "Mount",
                  value: data?.storage.mountPath ?? "/sandbox",
                  mono: true,
                },
                ...(data?.storage.claimName
                  ? [
                      {
                        label: "Claim",
                        value: (
                          <span title={data.storage.claimName}>
                            {data.storage.claimName}
                          </span>
                        ),
                        mono: true,
                      },
                    ]
                  : []),
              ]}
            />
          ) : null}
        </div>
      </div>

      {/* Sandbox Runtime Metadata */}
      <Card variant="data">
        <OverviewCardHeader
          icon={Server}
          title="Sandbox Runtime"
          action={
            <Link
              to="/$projectId/instances/$instanceId"
              params={{ projectId, instanceId: agent.id }}
              search={{ tab: "logs" }}
              className="inline-flex items-center gap-1 text-xs font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              Logs
              <ArrowRight className="size-3.5" />
            </Link>
          }
        />
        <dl className="grid divide-y sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          <div className="min-w-0 space-y-1 p-5">
            <dt className="text-xs text-muted-foreground">Sandbox</dt>
            <dd className="truncate font-mono text-xs font-medium">
              {data?.runtime.sandboxName ?? agent.sandboxName}
            </dd>
          </div>
          <div className="min-w-0 space-y-1 p-5">
            <dt className="text-xs text-muted-foreground">Namespace</dt>
            <dd className="truncate font-mono text-xs font-medium">
              {data?.runtime.namespace ?? runtimeView?.namespace ?? projectId}
            </dd>
          </div>
          <div className="min-w-0 space-y-1 p-5">
            <dt className="text-xs text-muted-foreground">Pod / IP</dt>
            <dd className="truncate font-mono text-xs font-medium">
              {data?.runtime.podPhase ?? agent.status}
              {data?.runtime.podIP ? ` · ${data.runtime.podIP}` : ""}
            </dd>
          </div>
          <div className="min-w-0 space-y-1 p-5">
            <dt className="text-xs text-muted-foreground">Node / Uptime</dt>
            <dd className="truncate font-mono text-xs font-medium">
              {data?.runtime.nodeName ?? "—"}
              {uptime !== "—" ? ` · Up ${uptime}` : ""}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}
