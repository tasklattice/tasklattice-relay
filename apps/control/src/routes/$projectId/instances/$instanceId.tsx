import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type {
  InstanceLifecycleOperation,
  SupervisorAgentInstanceDetail,
} from "@tali/contracts";
import { AlertCircle, ArrowRight, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { AgentCreationExperience } from "@/components/agents/agent-creation-experience";
import {
  AgentTerminalDockBar,
  AgentTerminalWorkspace,
  useAgentTerminalWorkspace,
} from "@/components/agents/agent-terminal-panel";
import { A2aInstanceDetail } from "@/components/instances/a2a-instance-detail";
import { AgentLiveLogs } from "@/components/instances/agent-live-logs";
import { DeleteInstanceSheet } from "@/components/instances/delete-instance-sheet";
import { PublishInstanceCardSheet } from "@/components/instances/publish-instance-card-sheet";
import { InstanceCapabilitiesTab } from "@/components/instances/instance-capabilities-tab";
import { InstanceConfigurationTab } from "@/components/instances/instance-configuration-tab";
import { InstanceHeader } from "@/components/instances/instance-detail-header";
import {
  instanceDetailTabs,
  getInstanceAccessState,
  normalizeInstanceDetailTab,
  resolveAvailableInstanceDetailTab,
  type InstanceDetailTab,
} from "@/components/instances/instance-detail-model";
import {
  InstanceAccessDeniedState,
  InstanceDetailErrorState,
  InstanceDetailSkeleton,
  InstanceNotFoundState,
} from "@/components/instances/instance-detail-states";
import { InstanceTabs } from "@/components/instances/instance-detail-tabs";
import { InstanceOverviewTab } from "@/components/instances/instance-overview-tab";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { useSidebar } from "@/components/ui/sidebar";
import { useActiveProjectRole } from "@/hooks/use-active-project-role";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { ApiError, api, projectScopedPath } from "@/lib/api";
import { cn } from "@/lib/utils";

const tabSearch = z.preprocess(
  (value) => {
    if (value === "runtime") return "logs";
    return typeof value === "string" &&
      instanceDetailTabs.includes(value as InstanceDetailTab)
      ? value
      : undefined;
  },
  z.enum(instanceDetailTabs).optional(),
);

export const Route = createFileRoute("/$projectId/instances/$instanceId")({
  validateSearch: z.object({
    creating: z.boolean().optional(),
    operationId: z.string().uuid().optional(),
    tab: tabSearch,
  }),
  component: AgentDetail,
});

function AgentDetail() {
  const { instanceId, projectId } = Route.useParams();
  const search = Route.useSearch();
  const activeTab = normalizeInstanceDetailTab(search.tab);
  const scope = useProjectQueryScope();
  const queryClient = useQueryClient();
  const permissions = useProjectPermissions();
  const detail = useQuery({
    queryKey: scope.key("agent", instanceId),
    queryFn: () => api.getInstance(instanceId),
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status === 404) && failureCount < 2,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (activeTab === "terminal" || activeTab === "logs") return 5_000;
      if (status !== "PROVISIONING" && status !== "DESTROYING") return false;
      return typeof document !== "undefined" &&
        document.visibilityState === "hidden"
        ? 15_000
        : 5_000;
    },
  });
  const activeOperationId =
    search.operationId ??
    (detail.data?.kind === "SUPERVISOR"
      ? detail.data.instance.operationId
      : undefined);
  const creationOperation = useQuery({
    queryKey: scope.key(
      "instance-lifecycle-operation",
      instanceId,
      activeOperationId ?? "none",
    ),
    queryFn: () =>
      api.getInstanceLifecycleOperation(instanceId, activeOperationId!),
    enabled: Boolean(search.creating && activeOperationId),
    retry: 2,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === "succeeded" || status === "failed" ? false : 1_500;
    },
  });
  useEffect(() => {
    if (!search.creating || !activeOperationId) return;
    const queryKey = scope.key(
      "instance-lifecycle-operation",
      instanceId,
      activeOperationId,
    );
    const source = new EventSource(
      projectScopedPath(
        `/api/v1/instances/${encodeURIComponent(instanceId)}/operations/${encodeURIComponent(activeOperationId)}/events`,
        projectId,
      ),
    );
    source.onmessage = (message) => {
      const operation = JSON.parse(message.data) as InstanceLifecycleOperation;
      queryClient.setQueryData(queryKey, operation);
      if (operation.status === "succeeded" || operation.status === "failed") {
        source.close();
        void detail.refetch();
      }
    };
    source.onerror = () => source.close();
    return () => source.close();
  }, [
    activeOperationId,
    detail,
    instanceId,
    projectId,
    queryClient,
    scope,
    search.creating,
  ]);

  if (detail.isPending) return <InstanceDetailSkeleton />;
  if (detail.error instanceof ApiError && detail.error.status === 403)
    return <InstanceAccessDeniedState />;
  if (detail.error instanceof ApiError && detail.error.status === 404)
    return <InstanceNotFoundState />;
  if (detail.isError || !detail.data)
    return <InstanceDetailErrorState onRetry={() => void detail.refetch()} />;
  if (search.creating && detail.data.kind === "SUPERVISOR") {
    return (
      <AgentCreationExperience
        agent={detail.data.instance}
        {...(creationOperation.data
          ? { operation: creationOperation.data }
          : {})}
      />
    );
  }
  if (detail.data.kind === "A2A" || detail.data.kind === "PROJECT_AGENT") {
    return (
      <A2aInstanceDetail
        activeTab={activeTab}
        canDelete={permissions.canDeleteAgents}
        canManage={permissions.canManageResources}
        canViewLogs={permissions.canViewAgentLogs}
        detail={detail.data}
      />
    );
  }
  return (
    <SupervisorInstanceDetail
      activeTab={activeTab}
      detail={detail.data}
      projectId={projectId}
    />
  );
}

function SupervisorInstanceDetail({
  activeTab,
  detail,
  projectId,
}: {
  activeTab: InstanceDetailTab;
  detail: SupervisorAgentInstanceDetail;
  projectId: string;
}) {
  const agentId = detail.id;
  const agent = detail.instance;
  const { t } = useTranslation("auditLogs");
  const isAuditor = useActiveProjectRole(projectId) === "ROLE_AUDITOR";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const scope = useProjectQueryScope();
  const permissions = useProjectPermissions();
  const sidebar = useSidebar();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [publishCardOpen, setPublishCardOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMinimized, setDrawerMinimized] = useState(false);
  const modelRouting = useQuery({
    queryKey: scope.key("model-routing", agent.modelRoutingId),
    queryFn: () => api.getModelRouting(agent.modelRoutingId),
    retry: 1,
    staleTime: 30_000,
  });
  const interaction = useQuery({
    queryKey: scope.key("agent-interaction", agentId),
    queryFn: () => api.getInstanceInteraction(agentId),
    enabled: permissions.canInteractWithAgents && agent.status === "READY",
    retry: 1,
    staleTime: 15_000,
    refetchInterval: 4 * 60_000,
  });
  const runtimeLogs = useQuery({
    queryKey: scope.key("agent-logs", agentId),
    queryFn: () => api.getInstanceLogs(agentId),
    enabled: permissions.canViewAgentLogs,
    retry: 1,
    staleTime: 5_000,
    refetchInterval:
      permissions.canViewAgentLogs && agent.status === "PROVISIONING"
        ? 5_000
        : false,
  });
  const terminalTargets = useQuery({
    queryKey: scope.key("agent-terminal-targets", agentId),
    queryFn: () => api.getTerminalTargets(agentId),
    enabled: permissions.canUseAgentTerminal && agent.status === "READY",
    retry: 1,
    staleTime: 5_000,
    refetchInterval: activeTab === "terminal" || drawerOpen ? 5_000 : false,
  });
  const availableTerminalTargets = useMemo(
    () => (terminalTargets.data ?? []).filter((target) => target.available),
    [terminalTargets.data],
  );
  const terminalWorkspace = useAgentTerminalWorkspace(
    agentId,
    availableTerminalTargets,
  );
  const remove = useMutation({
    mutationFn: () => api.deleteInstance(agentId),
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: scope.key("agents") });
      await navigate({
        to: "/$projectId/instances",
        params: { projectId },
        search: result.retainedMemory
          ? {
              retainedMemory: result.retainedMemory.id,
              retainedMemoryName: result.retainedMemory.displayName,
            }
          : {},
        replace: true,
      });
    },
  });
  const terminalWasOpen = useRef(false);
  const [terminalNotice, setTerminalNotice] = useState("");
  const interactionEndpoint =
    interaction.data?.httpEndpoint ??
    (permissions.canInteractWithAgents &&
    agent.status === "READY" &&
    agent.httpEndpoint?.status === "READY"
      ? {
          ...agent.httpEndpoint,
          reason: interaction.isError
            ? "Secure Web UI access could not be issued. Try refreshing this page."
            : "Preparing secure Web UI access…",
        }
      : undefined);
  const visibleAgent = {
    ...agent,
    ...(runtimeLogs.data
      ? {
          logs: runtimeLogs.data.logs,
          ...(runtimeLogs.data.error ? { error: runtimeLogs.data.error } : {}),
        }
      : {}),
    ...(interactionEndpoint ? { httpEndpoint: interactionEndpoint } : {}),
  };
  const access = getInstanceAccessState(
    visibleAgent,
    terminalTargets.data,
    {
      canExecAgent: permissions.canUseAgentTerminal,
      checking:
        permissions.canUseAgentTerminal &&
        agent.status === "READY" &&
        terminalTargets.isPending,
      ...(terminalTargets.error
        ? { unavailableReason: "Terminal availability could not be verified." }
        : {}),
    },
    permissions.canInteractWithAgents,
  );
  const logsAccess = permissions.canViewAgentLogs
    ? { enabled: true }
    : {
        enabled: false,
        disabledReason: "You do not have permission to view runtime logs.",
      };
  const showTerminalTab = agent.servingMode !== "service";
  const renderedTab = resolveAvailableInstanceDetailTab(
    !showTerminalTab && activeTab === "terminal" ? "overview" : activeTab,
    access.terminal,
    logsAccess,
  );

  useEffect(() => {
    if (activeTab !== "terminal" && !drawerOpen) return;
    if (access.terminal.enabled) {
      terminalWasOpen.current = true;
      setTerminalNotice("");
      return;
    }
    if (agent.status === "READY" && terminalTargets.isPending) return;
    if (terminalWasOpen.current) {
      setTerminalNotice(
        "Terminal disconnected because the agent is no longer healthy.",
      );
    }
    terminalWasOpen.current = false;
    setDrawerOpen(false);
    setDrawerMinimized(false);
    terminalWorkspace.closeAllTabs();
    if (activeTab === "terminal") {
      void navigate({
        to: "/$projectId/instances/$instanceId",
        params: { projectId, instanceId: agentId },
        search: { tab: "overview" },
        replace: true,
      });
    }
  }, [
    access.terminal.enabled,
    activeTab,
    agent.status,
    agentId,
    drawerOpen,
    navigate,
    projectId,
    terminalTargets.isPending,
    terminalWorkspace.closeAllTabs,
  ]);

  // Keep a live session ready whenever the Terminal tab or bottom drawer is active.
  useEffect(() => {
    if (!access.terminal.enabled) return;
    if (renderedTab === "terminal" || drawerOpen) {
      terminalWorkspace.ensureAtLeastOneTab();
    }
  }, [
    access.terminal.enabled,
    drawerOpen,
    renderedTab,
    terminalWorkspace.ensureAtLeastOneTab,
  ]);

  // If the user leaves the Terminal tab while sessions are open, automatically
  // dock the live sessions into the bottom drawer so their TUI stays connected.
  const previousRenderedTab = useRef<InstanceDetailTab>(renderedTab);
  useEffect(() => {
    if (
      previousRenderedTab.current === "terminal" &&
      renderedTab !== "terminal" &&
      terminalWorkspace.tabs.length > 0 &&
      access.terminal.enabled
    ) {
      setDrawerOpen(true);
      setDrawerMinimized(false);
    }
    previousRenderedTab.current = renderedTab;
  }, [access.terminal.enabled, renderedTab, terminalWorkspace.tabs.length]);

  const openOrToggleDrawer = () => {
    if (!access.terminal.enabled) return;
    if (renderedTab === "terminal") {
      terminalWorkspace.ensureAtLeastOneTab();
      return;
    }
    if (drawerOpen && !drawerMinimized) {
      setDrawerMinimized(true);
      return;
    }
    terminalWorkspace.ensureAtLeastOneTab();
    setDrawerOpen(true);
    setDrawerMinimized(false);
  };

  // Standard Ctrl+` shortcut toggles the OCP-style bottom terminal drawer.
  useEffect(() => {
    if (!access.terminal.enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey &&
        event.key === "`"
      ) {
        event.preventDefault();
        if (renderedTab === "terminal") {
          setDrawerOpen(true);
          setDrawerMinimized(false);
          void navigate({
            to: "/$projectId/instances/$instanceId",
            params: { projectId, instanceId: agentId },
            search: { tab: "overview" },
          });
          return;
        }
        setDrawerOpen((open) => {
          if (!open) {
            terminalWorkspace.ensureAtLeastOneTab();
            setDrawerMinimized(false);
            return true;
          }
          setDrawerMinimized((minimized) => !minimized);
          return true;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    access.terminal.enabled,
    agentId,
    navigate,
    projectId,
    renderedTab,
    terminalWorkspace.ensureAtLeastOneTab,
  ]);

  const showBottomDrawer =
    access.terminal.enabled &&
    renderedTab !== "terminal" &&
    drawerOpen &&
    terminalWorkspace.tabs.length > 0;

  const bottomPaddingStyle = showBottomDrawer
    ? {
        paddingBottom: drawerMinimized
          ? "3.25rem"
          : terminalWorkspace.drawerExpanded
            ? "82dvh"
            : `${terminalWorkspace.drawerHeight + 24}px`,
      }
    : undefined;

  const platform = getAgentPlatformPresentation(agent.agentPlatform);
  return (
    <div style={bottomPaddingStyle}>
      <InstanceHeader
        access={access}
        agent={visibleAgent}
        canDelete={permissions.canDeleteAgents}
        canPublishCard={permissions.canCreateAgents && visibleAgent.status === "READY"}
        platform={platform}
        terminalDrawerOpen={showBottomDrawer && !drawerMinimized}
        onDelete={() => setDeleteOpen(true)}
        onPublishCard={() => setPublishCardOpen(true)}
        onOpenTerminalDrawer={openOrToggleDrawer}
      />
      <InstanceTabs
        active={renderedTab}
        instanceId={agentId}
        logs={logsAccess}
        showTerminal={showTerminalTab}
        terminal={access.terminal}
      />
      {terminalNotice ? (
        <p
          role="status"
          className="mt-4 border-l-2 border-amber-500 bg-amber-500/5 px-4 py-3 text-sm"
        >
          {terminalNotice}
        </p>
      ) : null}
      {renderedTab === "overview" ? (
        <InstanceOverviewTab
          agent={visibleAgent}
          includeSandboxAudit={permissions.canViewSensitiveAgentAudit}
          runtimeView={detail.runtimeView}
          {...(modelRouting.data?.name
            ? { modelRoutingName: modelRouting.data.name }
            : {})}
        />
      ) : null}
      {renderedTab === "tools" ? (
        <InstanceCapabilitiesTab
          agent={visibleAgent}
          capabilities={detail.capabilities}
          protocol={detail.protocols[0]}
        />
      ) : null}
      {renderedTab === "identity" ? (
        <InstanceConfigurationTab
          agent={visibleAgent}
          form={detail.form}
          {...(detail.protocols[0] ? { protocol: detail.protocols[0] } : {})}
          role={detail.role}
        />
      ) : null}
      {renderedTab === "logs" ? (
        <div role="tabpanel" aria-label="Logs" className="space-y-4 pt-5">
          {(() => {
            const podName = detail.runtimeView.podName ?? detail.runtimeView.workloadName;
            const canStreamConsole =
              visibleAgent.status === "READY" &&
              detail.capabilities.liveLogs &&
              Boolean(podName);

            if (canStreamConsole && podName) {
              return (
                <AgentLiveLogs
                  instanceId={visibleAgent.id}
                  podName={podName}
                  streamLabel={visibleAgent.name}
                  containers={["agent"]}
                  extraActions={isAuditor && permissions.canViewAuditLogs ? (
                    <Button
                      asChild
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                    >
                      <Link
                        to="/$projectId/audit-logs"
                        params={{ projectId }}
                        search={{ view: "sandbox", instanceId: visibleAgent.id }}
                      >
                        <ShieldCheck className="size-3.5" />
                        {t("openSandboxAudit")}
                      </Link>
                    </Button>
                  ) : undefined}
                />
              );
            }

            const creationSearch = {
              creating: true as const,
              ...(visibleAgent.operationId
                ? { operationId: visibleAgent.operationId }
                : {}),
            };
            const isProvisioning = visibleAgent.status === "PROVISIONING";
            const isFailed = visibleAgent.status === "FAILED";
            const isDestroying = visibleAgent.status === "DESTROYING";

            return (
              <Card>
                <CardContent className="flex flex-col items-start gap-4 px-6 py-8 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    {isProvisioning || isDestroying ? (
                      <Spinner className="mt-0.5 size-4 shrink-0 text-link" />
                    ) : (
                      <AlertCircle
                        className={cn(
                          "mt-0.5 size-4 shrink-0",
                          isFailed ? "text-destructive" : "text-muted-foreground",
                        )}
                      />
                    )}
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-foreground">
                        {isProvisioning
                          ? "Agent console logs become available once creation completes."
                          : isFailed
                            ? "Agent console logs are unavailable because creation failed."
                            : isDestroying
                              ? "Agent console logs are unavailable while the Agent is being removed."
                              : "Agent console logs are currently unavailable."}
                      </p>
                      {isFailed && visibleAgent.error ? (
                        <p className="max-w-2xl font-mono text-xs text-destructive">
                          {visibleAgent.error}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {isProvisioning || isFailed ? (
                    <Button asChild variant={isProvisioning ? "default" : "outline"} size="sm">
                      <Link
                        to="/$projectId/instances/$instanceId"
                        params={{ projectId, instanceId: visibleAgent.id }}
                        search={creationSearch}
                      >
                        {isProvisioning ? "View creation progress" : "View creation logs"}
                        <ArrowRight />
                      </Link>
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            );
          })()}
        </div>
      ) : null}
      {renderedTab === "terminal" && terminalWorkspace.tabs.length > 0 ? (
        <div role="tabpanel" aria-label="Terminal" className="pt-4">
          <AgentTerminalWorkspace
            activeTabId={terminalWorkspace.activeTabId}
            agentId={visibleAgent.id}
            agentPlatform={visibleAgent.agentPlatform}
            mode="tab"
            tabs={terminalWorkspace.tabs}
            targets={terminalWorkspace.availableTargets}
            onActiveTabChange={terminalWorkspace.setActiveTabId}
            onAddTab={terminalWorkspace.addTab}
            onCloseTab={(tabId) => {
              terminalWorkspace.closeTab(tabId);
            }}
            onConnectionChange={terminalWorkspace.updateConnection}
            onDockToDrawer={() => {
              setDrawerOpen(true);
              setDrawerMinimized(false);
              void navigate({
                to: "/$projectId/instances/$instanceId",
                params: { projectId, instanceId: agentId },
                search: { tab: "overview" },
              });
            }}
            onReconnectTab={terminalWorkspace.reconnectTab}
          />
        </div>
      ) : null}
      {showBottomDrawer ? (
        <div
          className={cn(
            "fixed right-0 bottom-0 left-0 z-30 transition-[left] duration-200 ease-linear",
            sidebar.state === "expanded"
              ? "md:left-(--sidebar-width)"
              : "md:left-(--sidebar-width-icon)",
          )}
        >
          <div className={drawerMinimized ? "hidden" : "block"}>
            <AgentTerminalWorkspace
              activeTabId={terminalWorkspace.activeTabId}
              agentId={visibleAgent.id}
              agentPlatform={visibleAgent.agentPlatform}
              drawerExpanded={terminalWorkspace.drawerExpanded}
              drawerHeight={terminalWorkspace.drawerHeight}
              mode="drawer"
              tabs={terminalWorkspace.tabs}
              targets={terminalWorkspace.availableTargets}
              onActiveTabChange={terminalWorkspace.setActiveTabId}
              onAddTab={terminalWorkspace.addTab}
              onCloseDrawer={() => {
                setDrawerOpen(false);
                setDrawerMinimized(false);
                terminalWorkspace.closeAllTabs();
              }}
              onCloseTab={(tabId) => {
                const becameEmpty = terminalWorkspace.closeTab(tabId);
                if (becameEmpty) {
                  setDrawerOpen(false);
                  setDrawerMinimized(false);
                }
              }}
              onConnectionChange={terminalWorkspace.updateConnection}
              onDrawerHeightChange={terminalWorkspace.updateDrawerHeight}
              onExpandFullTab={() => {
                setDrawerOpen(false);
                setDrawerMinimized(false);
                void navigate({
                  to: "/$projectId/instances/$instanceId",
                  params: { projectId, instanceId: agentId },
                  search: { tab: "terminal" },
                });
              }}
              onMinimizeDrawer={() => setDrawerMinimized(true)}
              onReconnectTab={terminalWorkspace.reconnectTab}
              onToggleDrawerExpanded={() =>
                terminalWorkspace.setDrawerExpanded((value) => !value)
              }
            />
          </div>
          {drawerMinimized ? (
            <AgentTerminalDockBar
              activeTabId={terminalWorkspace.activeTabId}
              tabs={terminalWorkspace.tabs}
              onAddTab={() => terminalWorkspace.addTab()}
              onCloseDrawer={() => {
                setDrawerOpen(false);
                setDrawerMinimized(false);
                terminalWorkspace.closeAllTabs();
              }}
              onRestore={() => setDrawerMinimized(false)}
              onSelectTab={terminalWorkspace.setActiveTabId}
            />
          ) : null}
        </div>
      ) : null}
      {permissions.canCreateAgents ? (
        <PublishInstanceCardSheet
          open={publishCardOpen}
          onOpenChange={setPublishCardOpen}
          agent={visibleAgent}
        />
      ) : null}
      {permissions.canDeleteAgents ? (
        <DeleteInstanceSheet
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          instanceName={visibleAgent.name}
          retainsMemory={Boolean(visibleAgent.durableMemoryId)}
          deleting={remove.isPending}
          onConfirm={() => remove.mutate()}
          {...(remove.error instanceof Error
            ? { error: remove.error.message }
            : {})}
        />
      ) : null}
    </div>
  );
}
