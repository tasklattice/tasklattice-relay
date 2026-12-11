import { Trans, useTranslation } from "react-i18next";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { AgentGardenEntry } from "@tali/contracts";
import { z } from "zod";
import {
  Bot,
  Boxes,
  Eye,
  FlaskConical,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { AgentDetailSheet } from "@/components/agent-garden/agent-detail-sheet";
import type { AgentGardenEvalBadge } from "@/components/agent-garden/agent-garden-card";
import { AgentGardenIcon } from "@/components/agent-garden/agent-garden-icon";
import { usageModeLabel } from "@/components/agent-garden/agent-garden-presentation";
import { PageHeader } from "@/components/layout/page-header";
import { DeleteEntitySheet } from "@/components/shared/delete-entity-sheet";
import { EmptyState } from "@/components/shared/empty-state";
import {
  ResourceActionTooltip,
  ResourceCopyableId,
  ResourceTable,
  ResourceTableShell,
  ResourceTimestamp,
  resourceTableBodyClass,
  resourceTableHeaderCellClass,
  resourceTableHeaderRowClass,
} from "@/components/shared/resource-table";
import { StatusDot } from "@/components/shared/status-dot";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useIsAgentDeveloper } from "@/hooks/use-is-agent-developer";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/$projectId/agents/")({
  validateSearch: z.object({ define: z.boolean().optional() }),
  component: AgentStudio,
});

type HarnessFilter = "ALL" | "codex" | "claude" | "contract";

function AgentStudio() {
  const { t } = useTranslation("studio");
  const projectId = useCurrentProjectId();
  const isAgentDeveloper = useIsAgentDeveloper(projectId);
  const permissions = useProjectPermissions();
  const scope = useProjectQueryScope();
  const searchParams = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [harnessFilter, setHarnessFilter] = useState<HarnessFilter>("ALL");
  const [detailCardId, setDetailCardId] = useState("");
  const [removingCardId, setRemovingCardId] = useState("");

  useEffect(() => {
    if (!searchParams.define) return;
    void navigate({
      to: "/$projectId/agents/builder",
      params: { projectId },
      replace: true,
    });
  }, [navigate, projectId, searchParams.define]);

  const expertAgents = useQuery({
    queryKey: scope.key("expert-agents"),
    queryFn: api.listExpertAgents,
  });

  const gardenQuery = useQuery({
    queryKey: scope.key("agent-garden"),
    queryFn: api.getAgentGarden,
  });

  const instancesQuery = useQuery({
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

  const evalDatasets = isAgentDeveloper ? evalDatasetsQuery.data?.datasets : undefined;
  const evalSummaryBySuiteId = useMemo(() => {
    const map = new Map<string, AgentGardenEvalBadge>();
    for (const ds of evalDatasets ?? []) {
      if (!ds.latestRun) continue;
      const total = ds.cases.length;
      map.set(ds.id, {
        suiteId: ds.id,
        suiteName: ds.name,
        passRate: ds.latestRun.passRate,
        passedCases: Math.round(ds.latestRun.passRate * total),
        totalCases: total,
      });
    }
    return map;
  }, [evalDatasets]);

  const developerCards = useMemo(
    () =>
      (gardenQuery.data?.agents ?? []).filter(
        (entry) =>
          entry.source === "PROJECT_REGISTERED" &&
          entry.configuration.onboardingSource === "MANAGED_BLUEPRINT",
      ),
    [gardenQuery.data],
  );

  const matchingInstancesForCard = (card: AgentGardenEntry | undefined) => {
    if (!card) return [];
    const sourceId = card.configuration.sourceInstanceId;
    return (instancesQuery.data ?? []).filter(
      (inst) =>
        (sourceId && inst.id === sourceId) ||
        (card.specializationId &&
          inst.specializationId === card.specializationId &&
          inst.agentPlatform === card.integrationType),
    );
  };

  const normalizedQuery = query.trim().toLowerCase();

  const visibleDeveloperCards = useMemo(() => {
    if (harnessFilter === "contract") return [];
    return developerCards.filter((card) => {
      if (harnessFilter !== "ALL" && card.integrationType !== harnessFilter) return false;
      if (!normalizedQuery) return true;
      return [
        card.name,
        card.id,
        card.description,
        card.platformLabel,
        card.category,
        ...card.tags,
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [developerCards, harnessFilter, normalizedQuery]);

  const visibleExpertAgents = useMemo(() => {
    if (harnessFilter === "codex" || harnessFilter === "claude") return [];
    const list = expertAgents.data ?? [];
    if (!normalizedQuery) return list;
    return list.filter((agent) =>
      [agent.name, agent.slug, agent.description, agent.executionMode]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [expertAgents.data, harnessFilter, normalizedQuery]);

  const totalAll = developerCards.length + (expertAgents.data?.length ?? 0);
  const totalVisible = visibleDeveloperCards.length + visibleExpertAgents.length;
  const selectedCard = developerCards.find((card) => card.id === detailCardId);
  const removingCard = developerCards.find((card) => card.id === removingCardId);

  const removeCard = useMutation({
    mutationFn: api.removeGardenAgent,
    onSuccess: async () => {
      setDetailCardId("");
      setRemovingCardId("");
      await Promise.all(
        ["agent-garden", "agents", "runtime-inventory"].map((key) =>
          queryClient.invalidateQueries({ queryKey: scope.key(key) }),
        ),
      );
    },
  });

  const openCreateFromCard = (card: AgentGardenEntry) => {
    setDetailCardId("");
    void navigate({
      to: "/$projectId/instances",
      params: { projectId },
      search: {
        create: "instance",
        platform: card.integrationType as "hermes" | "openclaw" | "codex" | "claude",
        specialization: card.specializationId ?? undefined,
        blueprint: card.id,
      },
    });
  };

  const loading = expertAgents.isPending && gardenQuery.isPending;
  const refreshing =
    expertAgents.isFetching || gardenQuery.isFetching || instancesQuery.isFetching;
  const loadError =
    expertAgents.isError && gardenQuery.isError
      ? expertAgents.error instanceof Error
        ? expertAgents.error.message
        : t("unableToLoadAgents")
      : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t("agentStudio")}
        actions={(
          <Button asChild>
            <Link to="/$projectId/agents/builder" params={{ projectId }}>
              <Plus />
              Create Agent Card
            </Link>
          </Button>
        )}
      />

      {loadError ? (
        <p role="alert" className="border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {loadError}
        </p>
      ) : null}

      <ResourceTableShell
        toolbar={(
          <>
            <label className="w-full sm:w-72">
              <span className="sr-only">Search Agents</span>
              <InputGroup className="h-9 rounded-md">
                <InputGroupAddon>
                  <Search className="size-3.5" />
                </InputGroupAddon>
                <InputGroupInput
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={t("filterCards")}
                />
              </InputGroup>
            </label>
            <Select
              value={harnessFilter}
              onValueChange={(value) => setHarnessFilter(value as HarnessFilter)}
            >
              <SelectTrigger aria-label={t("filterHarness")} className="h-9 w-full sm:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All harnesses</SelectItem>
                <SelectItem value="codex">Codex</SelectItem>
                <SelectItem value="claude">Claude Code</SelectItem>
                <SelectItem value="contract">Contract</SelectItem>
              </SelectContent>
            </Select>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
                {loading ? "Loading…" : `${totalVisible} of ${totalAll} agents`}
              </span>
              <ResourceActionTooltip label={refreshing ? "Refreshing" : "Refresh"}>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-9"
                  disabled={refreshing}
                  aria-label={t("refreshStudio")}
                  onClick={() =>
                    void Promise.all([
                      expertAgents.refetch(),
                      gardenQuery.refetch(),
                      instancesQuery.refetch(),
                    ])
                  }
                >
                  {refreshing ? <Spinner /> : <RefreshCw className="size-3.5" />}
                </Button>
              </ResourceActionTooltip>
            </div>
          </>
        )}
      >
        {loading ? (
          <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Spinner />
            {t("loadingAgentStudio")}
          </div>
        ) : loadError && !totalAll ? (
          <EmptyState
            icon={Bot}
            title={t("unableToLoadAgents")}
            description={t("retryToLoadYourDevelopedAgent")}
            action={(
              <Button
                variant="outline"
                onClick={() => void Promise.all([expertAgents.refetch(), gardenQuery.refetch()])}
              >
                <RefreshCw />
                Retry
              </Button>
            )}
          />
        ) : totalVisible > 0 ? (
          <ResourceTable minWidthClassName="min-w-0">
            <thead>
              <tr className={resourceTableHeaderRowClass}>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "pl-4")}>
                  {t("name")}
                </th>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "px-2.5")}>
                  {t("cardId")}
                </th>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "px-2.5")}>
                  {t("status")}
                </th>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "px-2.5")}>
                  {t("harness")}
                </th>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "px-2.5")}>
                  {t("evaluation")}
                </th>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "px-2.5")}>
                  {t("instances")}
                </th>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "px-2.5")}>
                  {t("updated")}
                </th>
                <th scope="col" className="w-10 px-2.5 py-2.5 text-right">
                  <span className="sr-only">{t("actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody className={resourceTableBodyClass}>
              {visibleDeveloperCards.map((card) => {
                const running = matchingInstancesForCard(card);
                const evalSuiteId = card.configuration.evaluationSuiteId;
                const evalSummary = evalSuiteId ? evalSummaryBySuiteId.get(evalSuiteId) : undefined;
                return (
                  <tr key={card.id} className="transition-colors hover:bg-muted/35">
                    <td className="px-4 py-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <AgentGardenIcon
                          type={card.integrationType}
                          catalogIcon={card.configuration.icon}
                          className="size-8 shrink-0"
                        />
                        <div className="min-w-0">
                          <Link
                            to="/$projectId/agents/builder"
                            params={{ projectId }}
                            search={{ cardId: card.id }}
                            className="block truncate font-medium text-link hover:underline"
                          >
                            {card.name}
                          </Link>
                          <span className="block max-w-md truncate text-[11px] text-muted-foreground">
                            {card.description}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-2.5 py-2.5">
                      <ResourceCopyableId id={card.id} />
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <StatusDot label={t("published")} tone="success" />
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      <span className="block text-xs font-medium text-foreground">
                        {card.platformLabel}
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        {usageModeLabel(card.usageMode)}
                        {card.a2a ? " · A2A" : ""}
                      </span>
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap">
                      {evalSummary ? (
                        <Link
                          to="/$projectId/evaluations"
                          params={{ projectId }}
                          className={cn(
                            "inline-flex items-center gap-1 font-mono text-xs font-medium hover:underline",
                            evalSummary.passRate >= 0.8
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-amber-600 dark:text-amber-400",
                          )}
                        >
                          <FlaskConical className="size-3.5" />
                          {Math.round(evalSummary.passRate * 100)}%
                        </Link>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 whitespace-nowrap tabular-nums">
                      {running.length > 0 ? (
                        <Link
                          to="/$projectId/instances/$instanceId"
                          params={{ projectId, instanceId: running[0]!.id }}
                          className="text-xs font-medium text-link hover:underline"
                          title={running[0]!.name}
                        >
                          {running.length} {t("running")}
                        </Link>
                      ) : (
                        <span className="text-xs text-muted-foreground">0</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5">
                      {card.updatedAt ? (
                        <ResourceTimestamp value={card.updatedAt} />
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            aria-label={t("actionsFor", { value1: card.name })}
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem
                            disabled={!permissions.canCreateAgents}
                            onSelect={() => openCreateFromCard(card)}
                          >
                            <Play />
                            {t("createInstance")}
                          </DropdownMenuItem>
                          <DropdownMenuItem asChild>
                            <Link
                              to="/$projectId/agents/builder"
                              params={{ projectId }}
                              search={{ cardId: card.id }}
                            >
                              <Pencil />
                              {t("editInStudio")}
                            </Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setDetailCardId(card.id)}>
                            <Eye />
                            {t("viewAgentCard")}
                          </DropdownMenuItem>
                          {running.length > 0 ? (
                            <DropdownMenuItem asChild>
                              <Link
                                to="/$projectId/instances/$instanceId"
                                params={{ projectId, instanceId: running[0]!.id }}
                              >
                                <Boxes />
                                {t("viewRunningInstance")}
                              </Link>
                            </DropdownMenuItem>
                          ) : null}
                          {evalSummary ? (
                            <DropdownMenuItem asChild>
                              <Link to="/$projectId/evaluations" params={{ projectId }}>
                                <FlaskConical />
                                {t("openEvaluations")}
                              </Link>
                            </DropdownMenuItem>
                          ) : null}
                          {permissions.canCreateAgents || permissions.canManageResources ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onSelect={() => setRemovingCardId(card.id)}
                              >
                                <Trash2 />
                                {t("removeAgentCard")}
                              </DropdownMenuItem>
                            </>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                );
              })}

              {visibleExpertAgents.map((agent) => (
                <tr key={agent.id} className="transition-colors hover:bg-muted/35">
                  <td className="px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/35 text-muted-foreground">
                        <Bot className="size-4" />
                      </span>
                      <div className="min-w-0">
                        <Link
                          to="/$projectId/agents/$agentId"
                          params={{ projectId, agentId: agent.id }}
                          className="block truncate font-medium text-link hover:underline"
                        >
                          {agent.name}
                        </Link>
                        <span className="block max-w-md truncate text-[11px] text-muted-foreground">
                          {agent.description || agent.slug}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="px-2.5 py-2.5">
                    <ResourceCopyableId id={agent.slug} />
                  </td>
                  <td className="px-2.5 py-2.5 whitespace-nowrap">
                    <StatusDot
                      label={agent.lifecycleState.replaceAll("_", " ").toLowerCase().replace(/^./, (v) => v.toUpperCase())}
                      tone={
                        agent.lifecycleState === "PUBLISHED"
                          ? "success"
                          : agent.lifecycleState === "TESTS_FAILED"
                            ? "danger"
                            : "neutral"
                      }
                    />
                  </td>
                  <td className="px-2.5 py-2.5 whitespace-nowrap">
                    <span className="block text-xs font-medium text-foreground">{t("contract")}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {agent.executionMode}
                    </span>
                  </td>
                  <td className="px-2.5 py-2.5 text-xs text-muted-foreground">—</td>
                  <td className="px-2.5 py-2.5 text-xs tabular-nums text-muted-foreground">
                    {agent.instanceCount}
                  </td>
                  <td className="px-2.5 py-2.5">
                    {agent.updatedAt ? (
                      <ResourceTimestamp value={agent.updatedAt} />
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8"
                          aria-label={t("actionsFor", { value1: agent.name })}
                        >
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem asChild>
                          <Link
                            to="/$projectId/agents/$agentId"
                            params={{ projectId, agentId: agent.id }}
                          >
                            <Eye />
                            {t("openStudio")}
                          </Link>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </ResourceTable>
        ) : (
          <EmptyState
            icon={Bot}
            title={query || harnessFilter !== "ALL" ? t("noMatchingAgents") : t("noAgentCardsYet")}
            description={
              query || harnessFilter !== "ALL"
                ? t("adjustTheSearchQueryOrHarness")
                : t("createAnAgentCardOnCodex")
            }
            action={
              !query && harnessFilter === "ALL" ? (
                <Button asChild>
                  <Link to="/$projectId/agents/builder" params={{ projectId }}>
                    <Plus />
                    Create Agent Card
                  </Link>
                </Button>
              ) : undefined
            }
          />
        )}
      </ResourceTableShell>

      <AgentDetailSheet
        open={Boolean(detailCardId)}
        onOpenChange={(open) => {
          if (!open) setDetailCardId("");
        }}
        agent={selectedCard}
        canCreateInstance={permissions.canCreateAgents}
        canManage={permissions.canManageResources}
        evalSummary={
          selectedCard?.configuration.evaluationSuiteId
            ? evalSummaryBySuiteId.get(selectedCard.configuration.evaluationSuiteId)
            : undefined
        }
        instance={matchingInstancesForCard(selectedCard)[0]}
        refreshing={false}
        onRefresh={() => undefined}
        onRemove={() => selectedCard && setRemovingCardId(selectedCard.id)}
        onCreateInstance={() => selectedCard && openCreateFromCard(selectedCard)}
        onTry={() => undefined}
      />

      {removingCard ? (
        <DeleteEntitySheet
          open={Boolean(removingCard)}
          onOpenChange={(open) => {
            if (!open && !removeCard.isPending) setRemovingCardId("");
          }}
          title={t("removeAgentCard")}
          description={<Trans ns="studio" i18nKey="removeCardDescription" values={{ name: removingCard.name }} components={{ name: <strong /> }} />}
          entityName={removingCard.name}
          confirmLabel={t("removeCard")}
          pendingLabel="Removing…"
          deleting={removeCard.isPending}
          onConfirm={() => removeCard.mutate(removingCard.id)}
          {...(removeCard.error instanceof Error ? { error: removeCard.error.message } : {})}
          impactDescription={t("removeCardImpact")}
        />
      ) : null}
    </div>
  );
}
