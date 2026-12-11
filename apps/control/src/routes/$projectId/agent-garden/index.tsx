import { useMemo, useState } from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createFileRoute,
  useNavigate,
} from "@tanstack/react-router";
import { z } from "zod";
import {
  getAgentPlatformDefinition,
  isAgentPlatformId,
  type AgentGardenEntry,
} from "@tali/contracts";
import {
  Bot,
  Plus,
  Search,
} from "lucide-react";
import { AgentDetailSheet } from "@/components/agent-garden/agent-detail-sheet";
import {
  AgentGardenCard,
  type AgentGardenEvalBadge,
} from "@/components/agent-garden/agent-garden-card";
import {
  AGENT_DOMAIN_FACETS,
  AGENT_EXPOSURE_FACETS,
  AGENT_MODE_FACETS,
  classifyAgentEntry,
  type AgentDomainFacet,
  type AgentExposureFacet,
  type AgentModeFacet,
} from "@/components/agent-garden/agent-garden-facets";
import { isLiveAgent } from "@/components/agent-garden/agent-garden-presentation";
import { InstantiateAgentSheet } from "@/components/agent-garden/instantiate-agent-sheet";
import { RegisterAgentSheet } from "@/components/agent-garden/register-agent-sheet";
import { TryDemoAgentSheet } from "@/components/agent-garden/try-demo-agent-sheet";
import { PageHeader } from "@/components/layout/page-header";
import {
  CATALOG_CARD_GRID,
  CATALOG_SHELL_GRID,
  CatalogFilterChip,
  CatalogFilterGroup,
  CatalogFilterSidebar,
} from "@/components/shared/catalog-primitives";
import { EmptyState } from "@/components/shared/empty-state";
import { DeleteEntitySheet } from "@/components/shared/delete-entity-sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { useIsAgentDeveloper } from "@/hooks/use-is-agent-developer";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";

export const Route = createFileRoute("/$projectId/agent-garden/")({
  validateSearch: z.object({}),
  component: AgentGarden,
});

type SortMode = "recommended" | "name" | "recent";

function toggleItem<T extends string>(items: T[], value: T): T[] {
  return items.includes(value)
    ? items.filter((candidate) => candidate !== value)
    : [...items, value];
}

function recommendedRank(agent: AgentGardenEntry): number {
  if (
    agent.source === "PROJECT_DEVELOPED" ||
    (agent.source === "PROJECT_REGISTERED" &&
      agent.configuration.onboardingSource === "MANAGED_BLUEPRINT")
  ) {
    return 0;
  }
  if (agent.source === "BUILT_IN" && agent.usageCapabilities.interactive) return 1;
  if (agent.source === "PROJECT_REGISTERED") return 2;
  if (agent.source === "BUILT_IN" && isLiveAgent(agent)) return 3;
  return 4;
}

function AgentGarden() {
  const projectId = useCurrentProjectId();
  const isAgentDeveloper = useIsAgentDeveloper(projectId);
  const permissions = useProjectPermissions();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const scope = useProjectQueryScope();
  const garden = useQuery({
    queryKey: scope.key("agent-garden"),
    queryFn: api.getAgentGarden,
  });
  const managedInstancesQuery = useQuery({
    queryKey: scope.key("agents"),
    queryFn: api.listInstances,
  });
  const evalDatasetsQuery = useQuery({
    queryKey: ["developer-eval-datasets", projectId],
    enabled: isAgentDeveloper,
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/projects/${encodeURIComponent(projectId)}/evaluations/datasets`,
        { credentials: "include" },
      );
      if (!res.ok) return { datasets: [] };
      return (await res.json()) as {
        datasets: Array<{
          id: string;
          name: string;
          cases: unknown[];
          latestRun: { passRate: number; avgScore: number } | null;
        }>;
      };
    },
    retry: false,
  });
  const canCreateInstance =
    permissions.canCreateAgents || permissions.canManageResources;
  const evalDatasets = isAgentDeveloper ? evalDatasetsQuery.data?.datasets : undefined;

  const evalSummaryBySuiteId = useMemo(() => {
    const map = new Map<string, AgentGardenEvalBadge>();
    for (const ds of evalDatasets ?? []) {
      if (!ds.latestRun) continue;
      const total = ds.cases.length;
      const passed = Math.round(ds.latestRun.passRate * total);
      map.set(ds.id, {
        suiteId: ds.id,
        suiteName: ds.name,
        passRate: ds.latestRun.passRate,
        passedCases: passed,
        totalCases: total,
      });
    }
    return map;
  }, [evalDatasets]);

  const matchingManagedInstances = (agent: AgentGardenEntry | undefined) => {
    if (!agent || agent.configuration.onboardingSource !== "MANAGED_BLUEPRINT") {
      return [];
    }
    const sourceId = agent.configuration.sourceInstanceId;
    return (managedInstancesQuery.data ?? []).filter(
      (inst) =>
        (sourceId && inst.id === sourceId) ||
        (agent.specializationId &&
          inst.specializationId === agent.specializationId &&
          inst.agentPlatform === agent.integrationType),
    );
  };
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortMode>("recommended");
  const [modes, setModes] = useState<AgentModeFacet[]>([]);
  const [exposures, setExposures] = useState<AgentExposureFacet[]>([]);
  const [domains, setDomains] = useState<AgentDomainFacet[]>([]);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [detailId, setDetailId] = useState("");
  const [instantiateId, setInstantiateId] = useState("");
  const [tryId, setTryId] = useState("");
  const [removingId, setRemovingId] = useState("");
  const [notice, setNotice] = useState("");
  const allAgents = garden.data?.agents ?? [];
  const selectedAgent = allAgents.find((agent) => agent.id === detailId);
  const instantiateAgent = allAgents.find((agent) => agent.id === instantiateId);
  const tryAgent = allAgents.find((agent) => agent.id === tryId);
  const removingAgent = allAgents.find((agent) => agent.id === removingId);

  const classified = useMemo(
    () => allAgents.map((agent) => ({ agent, meta: classifyAgentEntry(agent) })),
    [allAgents],
  );

  const facetCounts = useMemo(() => {
    const modeCounts: Record<AgentModeFacet, number> = { interactive: 0, service: 0 };
    const exposureCounts: Record<AgentExposureFacet, number> = { "web-ui": 0, terminal: 0, a2a: 0 };
    const domainCounts: Record<AgentDomainFacet, number> = {
      coding: 0,
      security: 0,
      git: 0,
      finance: 0,
      data: 0,
      research: 0,
      project: 0,
    };
    for (const { meta } of classified) {
      for (const m of meta.modes) modeCounts[m] += 1;
      for (const e of meta.exposures) exposureCounts[e] += 1;
      domainCounts[meta.domain] += 1;
    }
    return { modeCounts, exposureCounts, domainCounts };
  }, [classified]);

  const activeFilterCount = modes.length + exposures.length + domains.length;

  const visibleAgents = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = classified
      .filter(({ agent, meta }) => {
        if (modes.length && !modes.some((m) => meta.modes.includes(m))) return false;
        if (exposures.length && !exposures.some((e) => meta.exposures.includes(e))) return false;
        if (domains.length && !domains.includes(meta.domain)) return false;
        if (!query) return true;
        const searchable = [
          agent.name,
          agent.description,
          agent.platformLabel,
          agent.category,
          agent.owner,
          meta.modeLabel,
          meta.exposureLabel,
          meta.domainLabel,
          ...agent.tags,
          ...agent.skills.flatMap((skill) => [
            skill.name,
            skill.description,
            ...skill.tags,
          ]),
        ]
          .join(" ")
          .toLowerCase();
        return searchable.includes(query);
      })
      .map(({ agent }) => agent);

    if (sort === "name") {
      return [...filtered].sort((left, right) =>
        left.name.localeCompare(right.name),
      );
    }
    if (sort === "recent") {
      return [...filtered].sort((left, right) =>
        (right.updatedAt ?? "").localeCompare(left.updatedAt ?? ""),
      );
    }
    return [...filtered].sort(
      (left, right) => recommendedRank(left) - recommendedRank(right),
    );
  }, [classified, domains, exposures, modes, search, sort]);

  const refresh = useMutation({
    mutationFn: api.discoverGardenAgent,
    onSuccess: async (agent) => {
      setNotice(
        agent.status === "READY"
          ? `${agent.name} discovery completed.`
          : `${agent.name} still needs attention: ${
              agent.lastDiscoveryError ?? agent.status
            }`,
      );
      await queryClient.invalidateQueries({
        queryKey: scope.key("agent-garden"),
      });
    },
  });
  const remove = useMutation({
    mutationFn: api.removeGardenAgent,
    onSuccess: async () => {
      setDetailId("");
      setRemovingId("");
      setNotice("Agent deletion accepted. Runtime cleanup continues in the background.");
      await Promise.all(["agent-garden", "agents", "runtime-inventory"].map((key) =>
        queryClient.invalidateQueries({ queryKey: scope.key(key) }),
      ));
    },
  });
  const refreshGarden = async (message: string) => {
    setNotice(message);
    await queryClient.invalidateQueries({
      queryKey: scope.key("agent-garden"),
    });
  };

  const createInstance = (agent: AgentGardenEntry) => {
    if (agent.integrationType === "a2a") {
      setDetailId("");
      setInstantiateId(agent.id);
      return;
    }
    if (!isAgentPlatformId(agent.integrationType)) return;
    if (!getAgentPlatformDefinition(agent.integrationType).capabilities.interactive)
      return;
    void navigate({
      to: "/$projectId/instances",
      params: { projectId },
      search: {
        create: "instance",
        platform: agent.integrationType,
        specialization: agent.specializationId ?? undefined,
        ...(agent.configuration.onboardingSource === "MANAGED_BLUEPRINT"
          ? { blueprint: agent.id }
          : {}),
      },
    });
  };

  const openDetails = (agent: AgentGardenEntry) => {
    if (agent.source === "PROJECT_DEVELOPED") {
      void navigate({
        to: "/$projectId/agents/$agentId",
        params: { projectId, agentId: agent.id },
      });
      return;
    }
    if (agent.source === "PROJECT_REGISTERED") {
      setDetailId(agent.id);
      return;
    }
    void navigate({
      to: "/$projectId/agent-garden/$agentId",
      params: { projectId, agentId: agent.id },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Agent Garden"
        actions={(
          <div className="flex flex-col items-end gap-1">
            <Button
              aria-describedby={
                permissions.canManageResources
                  ? undefined
                  : "onboard-agent-permission"
              }
              disabled={!permissions.canManageResources}
              onClick={() => setRegistrationOpen(true)}
            >
              <Plus /> Onboard Agent
            </Button>
            {!permissions.canManageResources ? (
              <p
                id="onboard-agent-permission"
                className="max-w-xs text-right text-xs leading-5 text-muted-foreground"
              >
                Project resource management permission is required.
              </p>
            ) : null}
          </div>
        )}
      />

      {garden.error ? (
        <p
          role="alert"
          className="border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {garden.error.message}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="border-l-2 border-primary bg-primary/5 px-4 py-3 text-sm"
        >
          {notice}
        </p>
      ) : null}
      {refresh.error || remove.error ? (
        <p
          role="alert"
          className="border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {(refresh.error ?? remove.error)?.message}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 border-b py-3.5 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1 sm:max-w-xl">
          <span className="sr-only">
            Search Agents, protocols, or capabilities
          </span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-9 pl-9"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search Agents, protocols, or capabilities…"
          />
        </label>
        <span className="ml-auto hidden text-xs tabular-nums text-muted-foreground md:block">
          Showing {visibleAgents.length} of {allAgents.length} Agents
        </span>
        <Select
          value={sort}
          onValueChange={(value) => setSort(value as SortMode)}
        >
          <SelectTrigger className="h-9 w-full sm:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recommended">Recommended</SelectItem>
            <SelectItem value="name">Name</SelectItem>
            <SelectItem value="recent">Recently updated</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className={CATALOG_SHELL_GRID}>
        <CatalogFilterSidebar
          title="Filters"
          controlsId="agent-filters"
          activeCount={activeFilterCount}
          mobileOpen={mobileFiltersOpen}
          onToggleMobile={() => setMobileFiltersOpen((current) => !current)}
          onClear={() => {
            setModes([]);
            setExposures([]);
            setDomains([]);
          }}
        >
          <CatalogFilterGroup title="Mode">
            {AGENT_MODE_FACETS.map((option) => (
              <CatalogFilterChip
                key={option.id}
                active={modes.includes(option.id)}
                count={facetCounts.modeCounts[option.id]}
                label={option.label}
                onClick={() => setModes(toggleItem(modes, option.id))}
              />
            ))}
          </CatalogFilterGroup>
          <CatalogFilterGroup title="Exposure">
            {AGENT_EXPOSURE_FACETS.map((option) => (
              <CatalogFilterChip
                key={option.id}
                active={exposures.includes(option.id)}
                count={facetCounts.exposureCounts[option.id]}
                label={option.label}
                onClick={() => setExposures(toggleItem(exposures, option.id))}
              />
            ))}
          </CatalogFilterGroup>
          <CatalogFilterGroup title="Domain">
            {AGENT_DOMAIN_FACETS.map((option) => (
              <CatalogFilterChip
                key={option.id}
                active={domains.includes(option.id)}
                count={facetCounts.domainCounts[option.id]}
                label={option.label}
                onClick={() => setDomains(toggleItem(domains, option.id))}
              />
            ))}
          </CatalogFilterGroup>
        </CatalogFilterSidebar>

        <main>
          {garden.isPending ? (
            <div
              className={CATALOG_CARD_GRID}
              aria-label="Loading Agent Garden"
            >
              {Array.from({ length: 6 }, (_, index) => (
                <Skeleton key={index} className="h-56 rounded-lg" />
              ))}
            </div>
          ) : visibleAgents.length ? (
            <div className={CATALOG_CARD_GRID}>
              {visibleAgents.map((agent) => {
                const evalSuiteId = agent.configuration.evaluationSuiteId;
                const managedCount = matchingManagedInstances(agent).length;
                const gardenCount = (garden.data?.instances ?? []).filter(
                  (instance) => instance.agentId === agent.id,
                ).length;
                return (
                  <AgentGardenCard
                    key={agent.id}
                    agent={agent}
                    canCreateInstance={canCreateInstance}
                    canManage={permissions.canManageResources}
                    evalSummary={
                      evalSuiteId ? evalSummaryBySuiteId.get(evalSuiteId) : undefined
                    }
                    instanceCount={managedCount || gardenCount}
                    onDetails={() => openDetails(agent)}
                    onCreateInstance={() => createInstance(agent)}
                    onTry={() => setTryId(agent.id)}
                  />
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={Bot}
              title="No Agents match"
              description="Adjust the mode, exposure, or domain filters, or try a different search."
            />
          )}
        </main>
      </div>

      <RegisterAgentSheet
        open={registrationOpen}
        onOpenChange={setRegistrationOpen}
        onRegistered={(agent) => {
          setDetailId(agent.id);
          void refreshGarden(
            agent.status === "READY"
              ? `${agent.name} was onboarded. Its managed A2A Instance is running in the Project Main Space.`
              : `${agent.name} was onboarded, but its runtime needs attention.`,
          );
        }}
      />

      <AgentDetailSheet
        open={Boolean(detailId)}
        onOpenChange={(open) => {
          if (!open) setDetailId("");
        }}
        agent={selectedAgent}
        canCreateInstance={canCreateInstance}
        canManage={permissions.canManageResources}
        evalSummary={
          selectedAgent?.configuration.evaluationSuiteId
            ? evalSummaryBySuiteId.get(selectedAgent.configuration.evaluationSuiteId)
            : undefined
        }
        instance={
          matchingManagedInstances(selectedAgent)[0] ??
          (garden.data?.instances ?? []).find(
            (instance) => instance.agentId === selectedAgent?.id,
          )
        }
        refreshing={refresh.isPending}
        onRefresh={() =>
          selectedAgent && refresh.mutate(selectedAgent.id)
        }
        onRemove={() =>
          selectedAgent && setRemovingId(selectedAgent.id)
        }
        onCreateInstance={() =>
          selectedAgent && createInstance(selectedAgent)
        }
        onTry={() => {
          if (!selectedAgent) return;
          setDetailId("");
          setTryId(selectedAgent.id);
        }}
      />

      <InstantiateAgentSheet
        open={Boolean(instantiateId)}
        onOpenChange={(open) => {
          if (!open) setInstantiateId("");
        }}
        agent={instantiateAgent}
        existingInstances={(garden.data?.instances ?? []).filter(
          (instance) => instance.agentId === instantiateAgent?.id,
        )}
      />

      <TryDemoAgentSheet
        open={Boolean(tryId)}
        onOpenChange={(open) => {
          if (!open) setTryId("");
        }}
        agent={tryAgent}
      />

      {removingAgent ? (
      <DeleteEntitySheet
        open={Boolean(removingAgent)}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setRemovingId("");
        }}
        title="Delete registered Agent"
        description={<>Remove <strong>{removingAgent.name}</strong> and its A2A Instance from this Project.</>}
        entityName={removingAgent.name}
        confirmLabel="Delete registration"
        pendingLabel="Deleting…"
        deleting={remove.isPending}
        onConfirm={() => remove.mutate(removingAgent.id)}
        {...(remove.error instanceof Error ? { error: remove.error.message } : {})}
        impactDescription="A platform-managed Agent's Deployment and Service are permanently removed. An externally hosted Agent is only removed from this Project and is not deleted from its host."
      />
      ) : null}
    </div>
  );
}
