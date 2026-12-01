import {
  complianceDomainCatalog,
  getAgentPlatformDefinition,
  isServiceServingMode,
  type AgentInstanceRuntimeView,
  type Instance as Agent,
} from "@tali/contracts";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BookOpen,
  Bot,
  BrainCircuit,
  Cpu,
  Eye,
  KeyRound,
  Network,
  Radio,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useMemo, useState } from "react";
import { effectiveTools } from "@/components/access/effective-mcp-access";
import { resolveProvisioningState } from "@/components/agents/provisioning-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  compactNumber,
  resolveCostRange,
  usd,
} from "@/features/model-cost/cost-utils";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { formatUptime } from "./instance-detail-model";
import { CopyableValue, DetailCardHeader } from "./instance-detail-shared";
import { InstanceInstructionsDialog } from "./instance-instructions-dialog";
import { useAuditorLog } from "./use-auditor-log";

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
    <Card>
      <DetailCardHeader
        title="Service Endpoint"
        action={
          <div className="flex items-center gap-2">
            <Badge variant="secondary">
              {agent.servingMode === "service" ? "Service" : "Hybrid"}
            </Badge>
            <Badge variant={ready ? "outline" : "secondary"}>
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
              disabled={!ready || checking}
              onClick={() => void checkHealth()}
            >
              <Radio className="size-3.5" />
              {checking ? "Checking…" : "Check Health"}
            </Button>
          </div>
        }
      />
      <CardContent className="pt-4">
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
      </CardContent>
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
            search={{ tab: "runtime" }}
          >
            Follow preparation evidence
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}

function BindingCardHeader({
  count,
  hash,
  icon: Icon,
  instanceId,
  linkLabel = "Manage",
  tab = "tools",
  title,
}: {
  count: number;
  hash?: string;
  icon: typeof Sparkles;
  instanceId: string;
  linkLabel?: string;
  tab?: "tools" | "identity";
  title: string;
}) {
  const projectId = useCurrentProjectId();
  return (
    <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
      <div className="flex min-w-0 items-center gap-2">
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="truncate text-sm font-semibold">{title}</h2>
        <Badge variant="secondary" className="tabular-nums">
          {count}
        </Badge>
      </div>
      <Link
        to="/$projectId/instances/$instanceId"
        params={{ projectId, instanceId }}
        search={{ tab }}
        {...(hash ? { hash } : {})}
        className="inline-flex items-center gap-1 text-xs font-medium text-link transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-ring"
      >
        {linkLabel}
        <ArrowRight className="size-3.5" />
      </Link>
    </div>
  );
}

function truncateFingerprint(value?: string) {
  if (!value) return undefined;
  return value.length > 22
    ? `${value.slice(0, 14)}…${value.slice(-6)}`
    : value;
}

export function InstanceOverviewTab({
  agent,
  includeSandboxAudit = false,
  modelRoutingName,
  runtimeView,
}: {
  agent: Agent;
  includeSandboxAudit?: boolean;
  modelRoutingName?: string;
  runtimeView?: AgentInstanceRuntimeView;
}) {
  const projectId = useCurrentProjectId();
  const scope = useProjectQueryScope();
  const [instructionsOpen, setInstructionsOpen] = useState(false);

  const canDelegate = getAgentPlatformDefinition(agent.agentPlatform)
    .capabilities.canDelegate;
  const timezone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    [],
  );
  const range7d = useMemo(() => resolveCostRange("7d"), []);

  const catalog = useQuery({
    queryKey: scope.key("resource-catalog"),
    queryFn: api.getResourceCatalog,
  });
  const policies = useQuery({
    queryKey: scope.key("access-policies"),
    queryFn: api.listAccessPolicies,
  });
  const garden = useQuery({
    queryKey: scope.key("agent-garden"),
    queryFn: api.getAgentGarden,
    enabled: canDelegate,
    staleTime: 15_000,
  });
  const costSummary = useQuery({
    queryKey: scope.key(
      "instance-cost-summary",
      agent.id,
      range7d.from,
      range7d.to,
    ),
    queryFn: () =>
      api.getCostSummary({
        startTime: range7d.from,
        endTime: range7d.to,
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
  const auditLogs = useAuditorLog(agent, {
    includeSandboxAudit,
    live: false,
    timeRange: "24h",
    level: "all",
  });

  const role = catalog.data?.specializations.find(
    (item) => item.id === agent.specializationId,
  );
  const roleName =
    role?.roleLabel ??
    role?.name ??
    (agent.specializationId && agent.specializationId !== "custom"
      ? agent.specializationId
      : "Custom Agent");
  const managedBy =
    role?.name ??
    (agent.specializationId && agent.specializationId !== "custom"
      ? agent.specializationId
      : "Custom");

  const boundSkills = (agent.skillIds ?? []).map(
    (id) =>
      catalog.data?.skills.find((item) => item.id === id) ?? {
        id,
        name: id,
        version: undefined,
      },
  );
  const boundMcpServers = (agent.mcpServerIds ?? []).map(
    (id) =>
      catalog.data?.mcpServers.find((item) => item.id === id) ?? {
        id,
        name: id,
        status: "UNCHECKED" as const,
        transport: undefined,
        tools: undefined,
      },
  );
  const boundVectorDbs = (agent.knowledgeSourceIds ?? []).map(
    (id) =>
      catalog.data?.vectorDatabases.find((item) => item.id === id) ?? {
        id,
        name: id,
        provider: undefined,
      },
  );

  const toolAccessKnown = Boolean(catalog.data && policies.data);
  const effectiveToolList = useMemo(
    () =>
      toolAccessKnown
        ? effectiveTools(
            agent.accessPolicyIds,
            policies.data ?? [],
            catalog.data?.mcpServers.filter((server) =>
              (agent.mcpServerIds ?? []).includes(server.id),
            ) ?? [],
          )
        : [],
    [
      agent.accessPolicyIds,
      agent.mcpServerIds,
      catalog.data,
      policies.data,
      toolAccessKnown,
    ],
  );

  const boundPolicies = agent.accessPolicyIds.map(
    (id) =>
      policies.data?.find((policy) => policy.id === id) ?? {
        id,
        name: id,
        status: undefined,
      },
  );

  const collaborators = useMemo(() => {
    if (!canDelegate) return [];
    return (garden.data?.instances ?? [])
      .map((instance) => ({
        instance,
        definition: garden.data?.agents.find(
          (candidate) => candidate.id === instance.agentId,
        ),
      }))
      .filter(
        ({ definition, instance }) =>
          instance.status === "READY" &&
          definition?.status === "READY" &&
          definition.usageCapabilities.acceptsDelegation &&
          (definition.usageMode === "CALLABLE" ||
            definition.usageMode === "HYBRID"),
      );
  }, [canDelegate, garden.data]);

  const instanceTraces = useMemo(
    () =>
      (tracesQuery.data?.data ?? []).filter(
        (trace) =>
          trace.rootAgentName === agent.name ||
          trace.rootAgentName === agent.id,
      ),
    [agent.id, agent.name, tracesQuery.data],
  );

  const recentSandboxDenials = useMemo(
    () =>
      includeSandboxAudit
        ? auditLogs.data.filter(
            (entry) =>
              entry.source === "sandbox" &&
              (entry.level === "error" || entry.message.includes("DENIED")),
          ).length
        : 0,
    [auditLogs.data, includeSandboxAudit],
  );

  const boundary =
    complianceDomainCatalog.find(
      (domain) => domain.id === agent.modelRoutingComplianceDomain,
    )?.label ?? agent.modelRoutingComplianceDomain;

  const autoRoutingEnabled =
    agent.modelRoutingCapabilities?.automaticRouting === "ENABLED";
  const failoverEnabled =
    agent.modelRoutingCapabilities?.failover === "ENABLED";
  const uptime = formatUptime(agent);

  const costData = costSummary.data;
  const total7dTokens = costData?.totalTokens ?? 0;
  const total7dRequests = costData?.requests ?? 0;
  const total7dSpend = costData?.totalSpendUsd ?? 0;

  return (
    <div role="tabpanel" aria-label="Overview" className="space-y-5 pt-5">
      {agent.status !== "READY" && agent.status !== "DESTROYING" ? (
        <ProvisioningSummary agent={agent} />
      ) : null}

      {agent.description ? (
        <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
          {agent.description}
        </p>
      ) : null}

      {isServiceServingMode(agent.servingMode) ? (
        <ServiceEndpointCard agent={agent} projectId={projectId} />
      ) : null}

      {/* Row 1: AI Brain & Instructions */}
      <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Card className="flex flex-col">
          <DetailCardHeader
            title="Model & Memory"
            action={
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {autoRoutingEnabled ? (
                  <Badge variant="secondary">Auto-routing</Badge>
                ) : null}
                {failoverEnabled ? (
                  <Badge variant="secondary">Failover</Badge>
                ) : null}
                <Badge variant="outline">
                  {agent.modelRoutingStatus?.replaceAll("_", " ") ?? "Managed"}
                </Badge>
              </div>
            }
          />
          <CardContent className="flex-1 pt-4">
            <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-1">
                <dt className="text-xs text-muted-foreground">Active model</dt>
                <dd className="truncate font-mono text-sm font-semibold">
                  {agent.model}
                </dd>
                {agent.providerName ? (
                  <dd className="truncate text-xs text-muted-foreground">
                    {agent.providerName}
                  </dd>
                ) : null}
              </div>

              <div className="min-w-0 space-y-1">
                <dt className="text-xs text-muted-foreground">Model routing</dt>
                <dd className="truncate text-sm font-semibold">
                  {modelRoutingName ?? "Platform managed"}
                </dd>
                <dd className="truncate text-xs text-muted-foreground">
                  {boundary}
                </dd>
              </div>

              <div className="min-w-0 space-y-1">
                <dt className="text-xs text-muted-foreground">Memory</dt>
                <dd className="flex items-center gap-2 text-sm font-semibold">
                  <BrainCircuit className="size-3.5 shrink-0 text-link" />
                  {agent.durableMemoryId ? (
                    <Link
                      to="/$projectId/memory/$memoryId"
                      params={{ projectId, memoryId: agent.durableMemoryId }}
                      className="truncate text-link hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      Durable Memory
                    </Link>
                  ) : agent.memory ? (
                    <span>Native ({agent.memory.citations})</span>
                  ) : (
                    <span className="font-normal text-muted-foreground">
                      None
                    </span>
                  )}
                </dd>
              </div>

              <div className="min-w-0 space-y-1">
                <dt className="text-xs text-muted-foreground">Work profile</dt>
                <dd className="truncate text-sm font-semibold">{roleName}</dd>
              </div>
            </dl>
          </CardContent>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t bg-muted/20 px-5 py-3">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
              <div className="flex items-baseline gap-1.5">
                <span className="text-muted-foreground">7d Spend</span>
                <span className="font-mono font-semibold tabular-nums">
                  {costSummary.isPending
                    ? "…"
                    : costData
                      ? usd(total7dSpend)
                      : "—"}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-muted-foreground">Tokens</span>
                <span className="font-mono font-semibold tabular-nums">
                  {costSummary.isPending
                    ? "…"
                    : costData
                      ? compactNumber(total7dTokens)
                      : "—"}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-muted-foreground">Requests</span>
                <span className="font-mono font-semibold tabular-nums">
                  {costSummary.isPending
                    ? "…"
                    : costData
                      ? compactNumber(total7dRequests)
                      : "—"}
                </span>
              </div>
              {instanceTraces.length > 0 ? (
                <div className="flex items-baseline gap-1.5">
                  <span className="text-muted-foreground">Traces</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {instanceTraces.length}
                  </span>
                </div>
              ) : null}
            </div>
            <Link
              to="/$projectId/instances/$instanceId"
              params={{ projectId, instanceId: agent.id }}
              search={{ tab: "runs" }}
              className="inline-flex items-center gap-1 text-xs font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              Runs & Traces
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </Card>

        <Card className="flex flex-col">
          <DetailCardHeader
            title="Instructions"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!agent.systemPrompt}
                onClick={() => setInstructionsOpen(true)}
              >
                <Eye />
                Full prompt
              </Button>
            }
          />
          <CardContent className="flex flex-1 flex-col justify-between gap-3 pt-4">
            <pre className="line-clamp-6 whitespace-pre-wrap break-words border bg-muted/25 px-3.5 py-3 font-mono text-xs leading-5 text-foreground/90">
              {agent.systemPrompt || "No system instructions attached."}
            </pre>
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="truncate">
                {agent.specializationId && agent.specializationId !== "custom"
                  ? `Managed by ${managedBy}`
                  : "Custom prompt"}
              </span>
              <Link
                to="/$projectId/instances/$instanceId"
                params={{ projectId, instanceId: agent.id }}
                search={{ tab: "identity" }}
                className="inline-flex shrink-0 items-center gap-1 font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                Identity & Access
                <ArrowRight className="size-3.5" />
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Named Capability & Knowledge Bindings */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Skills */}
        <Card variant="data">
          <BindingCardHeader
            count={boundSkills.length}
            hash="skills"
            icon={Sparkles}
            instanceId={agent.id}
            title="Skills"
          />
          <div className="divide-y">
            {boundSkills.length ? (
              <>
                {boundSkills.slice(0, 4).map((skill) => (
                  <div
                    key={skill.id}
                    className="flex min-h-12 items-center justify-between gap-3 px-5 py-2.5"
                  >
                    <span className="min-w-0 truncate text-sm font-medium">
                      {skill.name}
                    </span>
                    {skill.version ? (
                      <Badge variant="secondary" className="shrink-0 font-mono">
                        v{skill.version}
                      </Badge>
                    ) : null}
                  </div>
                ))}
                {boundSkills.length > 4 ? (
                  <div className="px-5 py-2.5 text-xs text-muted-foreground">
                    +{boundSkills.length - 4} more in Tools & Knowledge
                  </div>
                ) : null}
              </>
            ) : (
              <p className="px-5 py-5 text-xs text-muted-foreground">
                No skills attached
              </p>
            )}
          </div>
        </Card>

        {/* MCP Servers */}
        <Card variant="data">
          <BindingCardHeader
            count={boundMcpServers.length}
            hash="mcp-servers"
            icon={Network}
            instanceId={agent.id}
            title="MCP Servers"
          />
          <div className="divide-y">
            {boundMcpServers.length ? (
              <>
                {boundMcpServers.slice(0, 4).map((server) => {
                  const connected = server.status === "HEALTHY";
                  const serverTools = effectiveToolList.filter(
                    (tool) => tool.server.id === server.id,
                  );
                  const allowedCount = serverTools.filter(
                    (tool) => tool.decision === "ALLOW",
                  ).length;
                  const deniedCount = serverTools.length - allowedCount;
                  return (
                    <div
                      key={server.id}
                      className="flex min-h-12 items-center justify-between gap-3 px-5 py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={cn(
                            "size-2 shrink-0 rounded-full",
                            connected ? "bg-success" : "bg-muted-foreground/50",
                          )}
                          title={connected ? "Connected" : server.status}
                        />
                        <span className="truncate text-sm font-medium">
                          {server.name}
                        </span>
                        {server.transport ? (
                          <Badge
                            variant="outline"
                            className="shrink-0 font-mono text-[10px] uppercase"
                          >
                            {server.transport}
                          </Badge>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {toolAccessKnown && serverTools.length > 0 ? (
                          <>
                            <span className="font-medium text-foreground">
                              {allowedCount}/{serverTools.length}
                            </span>{" "}
                            allowed
                            {deniedCount > 0 ? (
                              <span className="ml-1.5 text-amber-600 dark:text-amber-400">
                                ({deniedCount} denied)
                              </span>
                            ) : null}
                          </>
                        ) : Array.isArray(server.tools) ? (
                          `${server.tools.length} tools`
                        ) : (
                          "Access pending"
                        )}
                      </span>
                    </div>
                  );
                })}
                {boundMcpServers.length > 4 ? (
                  <div className="px-5 py-2.5 text-xs text-muted-foreground">
                    +{boundMcpServers.length - 4} more in Tools & Knowledge
                  </div>
                ) : null}
              </>
            ) : (
              <p className="px-5 py-5 text-xs text-muted-foreground">
                No MCP servers attached
              </p>
            )}
          </div>
          {catalog.isError || policies.isError ? (
            <p
              role="alert"
              className="border-t px-5 py-2.5 text-xs text-destructive"
            >
              Effective tool access could not be calculated.
            </p>
          ) : null}
        </Card>

        {/* Vector Databases */}
        <Card variant="data">
          <BindingCardHeader
            count={boundVectorDbs.length}
            hash="vector-databases"
            icon={BookOpen}
            instanceId={agent.id}
            title="Vector Databases"
          />
          <div className="divide-y">
            {boundVectorDbs.length ? (
              <>
                {boundVectorDbs.slice(0, 4).map((source) => (
                  <div
                    key={source.id}
                    className="flex min-h-12 items-center justify-between gap-3 px-5 py-2.5"
                  >
                    <span className="min-w-0 truncate text-sm font-medium">
                      {source.name}
                    </span>
                    {source.provider ? (
                      <Badge
                        variant="secondary"
                        className="shrink-0 font-mono text-[10px]"
                      >
                        {source.provider.toUpperCase()}
                      </Badge>
                    ) : null}
                  </div>
                ))}
                {boundVectorDbs.length > 4 ? (
                  <div className="px-5 py-2.5 text-xs text-muted-foreground">
                    +{boundVectorDbs.length - 4} more in Tools & Knowledge
                  </div>
                ) : null}
              </>
            ) : (
              <p className="px-5 py-5 text-xs text-muted-foreground">
                No vector databases attached
              </p>
            )}
          </div>
        </Card>

        {/* Collaborators (A2A) */}
        <Card variant="data">
          <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
            <div className="flex min-w-0 items-center gap-2">
              <Bot className="size-4 shrink-0 text-muted-foreground" />
              <h2 className="truncate text-sm font-semibold">
                Collaborators (A2A)
              </h2>
              <Badge variant="secondary" className="tabular-nums">
                {collaborators.length}
              </Badge>
            </div>
            {canDelegate ? (
              <Link
                to="/$projectId/agent-garden"
                params={{ projectId }}
                search={{}}
                className="inline-flex items-center gap-1 text-xs font-medium text-link transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                Agent Garden
                <ArrowRight className="size-3.5" />
              </Link>
            ) : null}
          </div>
          <div className="divide-y">
            {!canDelegate ? (
              <p className="px-5 py-5 text-xs text-muted-foreground">
                Delegation not enabled for this Agent platform
              </p>
            ) : garden.isPending ? (
              <p className="px-5 py-5 text-xs text-muted-foreground">
                Loading collaborators…
              </p>
            ) : collaborators.length ? (
              <>
                {collaborators.slice(0, 4).map(({ instance }) => (
                  <Link
                    key={instance.id}
                    to="/$projectId/instances/$instanceId"
                    params={{ projectId, instanceId: instance.id }}
                    className="flex min-h-12 items-center justify-between gap-3 px-5 py-2.5 transition-colors hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="min-w-0 truncate text-sm font-medium">
                      {instance.name}
                    </span>
                    <Badge variant="outline" className="shrink-0 font-mono">
                      A2A {instance.a2a?.protocolVersion ?? "1.0"}
                    </Badge>
                  </Link>
                ))}
                {collaborators.length > 4 ? (
                  <div className="px-5 py-2.5 text-xs text-muted-foreground">
                    +{collaborators.length - 4} more in Tools & Knowledge
                  </div>
                ) : null}
              </>
            ) : (
              <p className="px-5 py-5 text-xs text-muted-foreground">
                No callable A2A instances ready
              </p>
            )}
          </div>
        </Card>
      </div>

      {/* Row 3: Credentials & Security Boundary */}
      <Card>
        <DetailCardHeader
          title="Credentials & Security"
          action={
            <Link
              to="/$projectId/instances/$instanceId"
              params={{ projectId, instanceId: agent.id }}
              search={{ tab: "identity" }}
              className="inline-flex items-center gap-1 text-xs font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              Identity & Access
              <ArrowRight className="size-3.5" />
            </Link>
          }
        />
        <div className="grid divide-y lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {/* Credentials & Keys */}
          <div className="space-y-3 p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              <KeyRound className="size-3.5" />
              Credentials
            </div>
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Inference key</dt>
                <dd className="min-w-0">
                  <CopyableValue
                    value={agent.modelRoutingKeyFingerprint}
                    displayValue={truncateFingerprint(
                      agent.modelRoutingKeyFingerprint,
                    )}
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Auth mode</dt>
                <dd className="font-medium">Platform managed</dd>
              </div>
              {agent.costKeyAlias ? (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Key alias</dt>
                  <dd className="truncate font-mono text-[11px] text-foreground/85">
                    {agent.costKeyAlias}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>

          {/* Access Policies */}
          <div className="space-y-3 p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              <ShieldCheck className="size-3.5" />
              Access Policies
            </div>
            <div className="flex flex-wrap gap-2">
              {boundPolicies.length ? (
                boundPolicies.map((policy) => (
                  <Link
                    key={policy.id}
                    to="/$projectId/access-policies/$policyId"
                    params={{ projectId, policyId: policy.id }}
                    className="inline-flex min-h-8 items-center gap-1.5 border bg-muted/20 px-2.5 text-xs font-medium transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="max-w-44 truncate">{policy.name}</span>
                    {policy.status ? (
                      <Badge
                        variant="outline"
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {policy.status}
                      </Badge>
                    ) : null}
                  </Link>
                ))
              ) : (
                <p className="text-xs text-muted-foreground">
                  No access policies bound
                </p>
              )}
            </div>
          </div>

          {/* Sandbox Boundary */}
          <div className="space-y-3 p-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              <ShieldCheck className="size-3.5" />
              Sandbox Boundary
            </div>
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Data boundary</dt>
                <dd className="font-medium">{boundary}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Egress policy</dt>
                <dd className="font-mono text-[11px]">{agent.policyId}</dd>
              </div>
              {includeSandboxAudit ? (
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">24h Egress denials</dt>
                  <dd>
                    <Link
                      to="/$projectId/instances/$instanceId"
                      params={{ projectId, instanceId: agent.id }}
                      search={{ tab: "logs" }}
                      className={cn(
                        "font-mono text-[11px] font-semibold tabular-nums hover:underline",
                        recentSandboxDenials > 0
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-foreground",
                      )}
                    >
                      {recentSandboxDenials} denied
                    </Link>
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
        </div>
      </Card>

      {/* Row 4: Quiet Runtime Footprint Strip */}
      <footer className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border bg-muted/20 px-4 py-2.5 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground/80">
            <Cpu className="size-3.5 text-muted-foreground" />
            {runtimeView?.type === "OPENSHELL"
              ? "OpenShell"
              : (runtimeView?.type ?? "OpenShell")}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono text-[11px]">{agent.sandboxName}</span>
          {runtimeView?.namespace ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px]">
                ns/{runtimeView.namespace}
              </span>
            </>
          ) : null}
          {uptime !== "—" ? (
            <>
              <span aria-hidden="true">·</span>
              <span>Up {uptime}</span>
            </>
          ) : null}
        </div>
        <div className="flex items-center gap-4">
          <Link
            to="/$projectId/instances/$instanceId"
            params={{ projectId, instanceId: agent.id }}
            search={{ tab: "runtime" }}
            className="inline-flex items-center gap-1 font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            Runtime
            <ArrowRight className="size-3.5" />
          </Link>
          <Link
            to="/$projectId/instances/$instanceId"
            params={{ projectId, instanceId: agent.id }}
            search={{ tab: "logs" }}
            className="inline-flex items-center gap-1 font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            Logs
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </footer>

      <InstanceInstructionsDialog
        managedBy={managedBy}
        prompt={agent.systemPrompt}
        open={instructionsOpen}
        onOpenChange={setInstructionsOpen}
      />
    </div>
  );
}
