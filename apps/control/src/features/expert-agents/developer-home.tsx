import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowRight,
  Bot,
  BrainCircuit,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Database,
  FlaskConical,
  Hammer,
  Plug,
  Plus,
  Rocket,
  Sparkles,
  Waypoints,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { SurfacePanel, SurfacePanelContent, SurfacePanelHeader, SurfacePanelTitle } from "@/components/layout/surface-panel";
import { StatusBadge, type StatusTone } from "@/components/shared/status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentProjectId, useProject } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { AgentLifecycleState, ExpertAgentListItem } from "./expert-agent-types";

type SdlcFilter = "ALL" | AgentLifecycleState;

const urgencyOrder: Record<AgentLifecycleState, number> = {
  TESTS_FAILED: 0,
  READY_TO_PUBLISH: 1,
  NEEDS_TESTING: 2,
  PUBLISHED: 3,
};

const lifecycleMeta: Record<
  AgentLifecycleState,
  {
    badge: string;
    tone: StatusTone;
    actionLabel: string;
    targetStage: "build" | "evaluations" | "versions";
  }
> = {
  NEEDS_TESTING: {
    badge: "Needs testing",
    tone: "neutral",
    actionLabel: "Build & test",
    targetStage: "build",
  },
  TESTS_FAILED: {
    badge: "Tests failed",
    tone: "danger",
    actionLabel: "Fix evals",
    targetStage: "evaluations",
  },
  READY_TO_PUBLISH: {
    badge: "Ready to release",
    tone: "info",
    actionLabel: "Release",
    targetStage: "versions",
  },
  PUBLISHED: {
    badge: "Published",
    tone: "success",
    actionLabel: "Versions",
    targetStage: "versions",
  },
};

function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function DeveloperHome() {
  const projectId = useCurrentProjectId();
  const { currentProject } = useProject();
  const scope = useProjectQueryScope();
  const [stageFilter, setStageFilter] = useState<SdlcFilter>("ALL");
  const durableMemoryEnabled = currentProject?.features?.durableMemory !== false;

  const agents = useQuery({
    queryKey: scope.key("expert-agents"),
    queryFn: api.listExpertAgents,
  });

  const traces = useQuery({
    queryKey: scope.key("traces", "developer-home"),
    queryFn: api.listTraces,
    staleTime: 30_000,
    retry: false,
  });

  const catalog = useQuery({
    queryKey: scope.key("catalog", "developer-home"),
    queryFn: api.getResourceCatalog,
    staleTime: 60_000,
    retry: false,
  });

  const memories = useQuery({
    queryKey: scope.key("memories", "developer-home"),
    queryFn: () => api.listMemories({ limit: 1 }),
    enabled: durableMemoryEnabled,
    staleTime: 60_000,
    retry: false,
  });

  const allAgents = agents.data ?? [];

  const counts = useMemo(() => {
    const byState: Record<AgentLifecycleState, number> = {
      NEEDS_TESTING: 0,
      TESTS_FAILED: 0,
      READY_TO_PUBLISH: 0,
      PUBLISHED: 0,
    };
    let versions = 0;
    let instances = 0;
    for (const agent of allAgents) {
      byState[agent.lifecycleState] += 1;
      versions += agent.versionCount;
      instances += agent.instanceCount;
    }
    return { ...byState, versions, instances };
  }, [allAgents]);

  const sortedAgents = useMemo(() => {
    const filtered = stageFilter === "ALL"
      ? allAgents
      : allAgents.filter((agent) => agent.lifecycleState === stageFilter);
    return [...filtered].sort((left, right) => {
      const priorityDiff = urgencyOrder[left.lifecycleState] - urgencyOrder[right.lifecycleState];
      if (priorityDiff !== 0) return priorityDiff;
      return right.updatedAt.localeCompare(left.updatedAt);
    });
  }, [allAgents, stageFilter]);

  const recentTraces = useMemo(() => {
    const items = traces.data?.data ?? [];
    const failed = items.filter((trace) => trace.status === "error");
    const rest = items.filter((trace) => trace.status !== "error");
    return [...failed, ...rest].slice(0, 5);
  }, [traces.data?.data]);

  const failedTraceCount = useMemo(
    () => (traces.data?.data ?? []).filter((trace) => trace.status === "error").length,
    [traces.data?.data],
  );

  if (agents.isPending) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-14" />
        <div className="grid gap-3 md:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Skeleton className="h-72" />
          <Skeleton className="h-72" />
        </div>
      </div>
    );
  }

  if (agents.isError) {
    return (
      <div className="grid min-h-72 place-items-center rounded-lg border bg-card text-center">
        <div>
          <CircleAlert className="mx-auto size-6 text-destructive" />
          <h1 className="mt-3 font-semibold">Agent Workbench unavailable</h1>
          <Button className="mt-4" variant="outline" onClick={() => void agents.refetch()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const stages: Array<{
    key: AgentLifecycleState;
    step: string;
    label: string;
    count: number;
    meta: string;
    icon: typeof Hammer;
    accent?: "danger" | "info" | "success";
  }> = [
    {
      key: "NEEDS_TESTING",
      step: "01",
      label: "Build",
      count: counts.NEEDS_TESTING,
      meta: "Drafts awaiting evals",
      icon: Hammer,
    },
    {
      key: "TESTS_FAILED",
      step: "02",
      label: "Evaluate",
      count: counts.TESTS_FAILED,
      meta: counts.TESTS_FAILED > 0 ? "Failing checks" : "No failing evals",
      icon: FlaskConical,
      ...(counts.TESTS_FAILED > 0 ? { accent: "danger" as const } : {}),
    },
    {
      key: "READY_TO_PUBLISH",
      step: "03",
      label: "Release",
      count: counts.READY_TO_PUBLISH,
      meta: "Passed gate",
      icon: Rocket,
      ...(counts.READY_TO_PUBLISH > 0 ? { accent: "info" as const } : {}),
    },
    {
      key: "PUBLISHED",
      step: "04",
      label: "Published",
      count: counts.PUBLISHED,
      meta: `${counts.versions} versions · ${counts.instances} live`,
      icon: CheckCircle2,
      ...(counts.PUBLISHED > 0 ? { accent: "success" as const } : {}),
    },
  ];

  const resourceItems = [
    {
      label: "Skills",
      count: catalog.data?.skills.length,
      icon: Sparkles,
      to: "/$projectId/skills" as const,
    },
    {
      label: "MCP",
      count: catalog.data?.mcpServers.length,
      icon: Plug,
      to: "/$projectId/mcp-servers" as const,
    },
    {
      label: "Vector DB",
      count: catalog.data?.vectorDatabases.length,
      icon: Database,
      to: "/$projectId/vector-databases" as const,
    },
    ...(durableMemoryEnabled
      ? [{
        label: "Memory",
        count: memories.data?.totalCount,
        icon: BrainCircuit,
        to: "/$projectId/memory" as const,
      }]
      : []),
  ];

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Agent Workbench"
        actions={(
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/$projectId/agents" params={{ projectId }}>
                Agent Studio
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/$projectId/agents" params={{ projectId }} search={{ define: true }}>
                <Plus /> Define Agent
              </Link>
            </Button>
          </div>
        )}
      />

      {/* SDLC Pipeline Strip */}
      <section aria-label="Agent SDLC pipeline" className="grid gap-3 md:grid-cols-4">
        {stages.map((stage, index) => {
          const Icon = stage.icon;
          const active = stageFilter === stage.key;
          return (
            <button
              key={stage.key}
              type="button"
              aria-pressed={active}
              onClick={() => setStageFilter((prev) => (prev === stage.key ? "ALL" : stage.key))}
              className={cn(
                "group relative flex flex-col justify-between rounded-lg border bg-card p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                active
                  ? "border-primary ring-1 ring-primary/25"
                  : "border-border hover:border-foreground/20 hover:bg-muted/20",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                  <span className="font-mono text-[11px]">{stage.step}</span>
                  <span>{stage.label}</span>
                </span>
                <Icon
                  className={cn(
                    "size-4",
                    stage.accent === "danger"
                      ? "text-destructive"
                      : stage.accent === "info"
                        ? "text-primary"
                        : stage.accent === "success"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-muted-foreground",
                  )}
                  aria-hidden="true"
                />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold tabular-nums tracking-tight text-foreground">
                  {stage.count}
                </span>
                <span className="truncate text-[11px] text-muted-foreground">{stage.meta}</span>
              </div>
              {index < stages.length - 1 && (
                <ChevronRight
                  aria-hidden="true"
                  className="pointer-events-none absolute -right-2.5 top-1/2 z-10 hidden size-4 -translate-y-1/2 rounded-full border border-border bg-background p-0.5 text-muted-foreground md:block"
                />
              )}
            </button>
          );
        })}
      </section>

      {/* Main Two-Column Workbench */}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <SurfacePanel>
          <SurfacePanelHeader className="flex flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SurfacePanelTitle>
                {stageFilter === "ALL" ? "Agents" : lifecycleMeta[stageFilter].badge}
              </SurfacePanelTitle>
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                {sortedAgents.length}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {stageFilter !== "ALL" && (
                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setStageFilter("ALL")}>
                  Show all
                </Button>
              )}
              <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
                <Link to="/$projectId/agents" params={{ projectId }}>
                  All Agents <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </div>
          </SurfacePanelHeader>
          <SurfacePanelContent className="p-0">
            {sortedAgents.length ? (
              <ul className="divide-y divide-border">
                {sortedAgents.map((agent) => (
                  <AgentWorkbenchRow key={agent.id} agent={agent} projectId={projectId} />
                ))}
              </ul>
            ) : allAgents.length > 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-sm text-muted-foreground">
                <span>No Agents in this stage.</span>
                <Button type="button" variant="outline" size="sm" onClick={() => setStageFilter("ALL")}>
                  Show all ({allAgents.length})
                </Button>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-3 py-14 text-center">
                <span className="grid size-10 place-items-center rounded-lg border bg-muted/40 text-muted-foreground">
                  <Bot className="size-5" aria-hidden="true" />
                </span>
                <p className="text-sm font-medium text-foreground">No Agents defined yet</p>
                <Button asChild size="sm">
                  <Link to="/$projectId/agents" params={{ projectId }} search={{ define: true }}>
                    <Plus /> Define Agent
                  </Link>
                </Button>
              </div>
            )}
          </SurfacePanelContent>
        </SurfacePanel>

        <div className="space-y-5">
          {/* Observability: Recent Traces */}
          <SurfacePanel>
            <SurfacePanelHeader className="flex flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Waypoints className="size-4 text-muted-foreground" aria-hidden="true" />
                <SurfacePanelTitle>Traces</SurfacePanelTitle>
                {failedTraceCount > 0 && (
                  <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium tabular-nums text-destructive">
                    {failedTraceCount} error
                  </span>
                )}
              </div>
              <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
                <Link to="/$projectId/traces" params={{ projectId }}>
                  All <ArrowRight className="size-3.5" />
                </Link>
              </Button>
            </SurfacePanelHeader>
            <SurfacePanelContent className="p-0">
              {recentTraces.length ? (
                <ul className="divide-y divide-border">
                  {recentTraces.map((trace) => {
                    const isError = trace.status === "error";
                    return (
                      <li key={trace.traceId}>
                        <Link
                          to="/$projectId/traces"
                          params={{ projectId }}
                          className="flex items-center gap-2.5 px-4 py-2.5 transition-colors hover:bg-muted/35"
                        >
                          {isError ? (
                            <AlertCircle className="size-3.5 shrink-0 text-destructive" aria-hidden="true" />
                          ) : (
                            <span className="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-foreground">
                              {trace.title || trace.rootAgentName}
                            </div>
                            <div className="truncate font-mono text-[11px] text-muted-foreground">
                              {trace.rootAgentName} · {formatDuration(trace.durationMs)}
                            </div>
                          </div>
                          <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                  No recent traces recorded.
                </p>
              )}
            </SurfacePanelContent>
          </SurfacePanel>

          {/* Shared Resources Summary */}
          <SurfacePanel>
            <SurfacePanelHeader>
              <SurfacePanelTitle>Resources</SurfacePanelTitle>
            </SurfacePanelHeader>
            <SurfacePanelContent className="grid grid-cols-2 gap-2">
              {resourceItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.label}
                    to={item.to}
                    params={{ projectId }}
                    className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2.5 transition-colors hover:border-primary/40 hover:bg-muted/35"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate text-xs font-medium text-foreground">{item.label}</span>
                    </span>
                    <span className="font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                      {typeof item.count === "number" ? item.count : "—"}
                    </span>
                  </Link>
                );
              })}
            </SurfacePanelContent>
          </SurfacePanel>
        </div>
      </div>
    </div>
  );
}

function AgentWorkbenchRow({
  agent,
  projectId,
}: {
  agent: ExpertAgentListItem;
  projectId: string;
}) {
  const meta = lifecycleMeta[agent.lifecycleState];
  const failureNote = agent.lifecycleState === "TESTS_FAILED"
    ? agent.latestTest?.failureReason
    : null;

  return (
    <li className="flex items-center gap-4 px-4 py-3.5 transition-colors hover:bg-muted/25">
      <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-muted/30 text-muted-foreground">
        <Bot className="size-4" aria-hidden="true" />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Link
            to="/$projectId/agents/$agentId"
            params={{ projectId, agentId: agent.id }}
            search={{ stage: meta.targetStage }}
            className="truncate text-sm font-medium text-foreground hover:text-link hover:underline"
          >
            {agent.name}
          </Link>
          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            {agent.executionMode.toLowerCase()}
          </span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
          <span className="font-mono">rev {agent.revision}</span>
          {agent.latestVersion && <span className="font-mono">{agent.latestVersion.label}</span>}
          {agent.instanceCount > 0 && <span>{agent.instanceCount} live</span>}
          {failureNote && (
            <span className="truncate text-destructive">{failureNote}</span>
          )}
        </div>
      </div>

      <StatusBadge label={meta.badge} tone={meta.tone} />

      <Button asChild variant="outline" size="sm" className="h-8 shrink-0 gap-1 px-2.5 text-xs">
        <Link
          to="/$projectId/agents/$agentId"
          params={{ projectId, agentId: agent.id }}
          search={{ stage: meta.targetStage }}
        >
          <span>{meta.actionLabel}</span>
          <ArrowRight className="size-3.5" />
        </Link>
      </Button>
    </li>
  );
}
