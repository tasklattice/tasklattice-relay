import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Outlet, useMatch, useRouterState } from "@tanstack/react-router";
import {
  Bot,
  Boxes,
  BrainCircuit,
  CheckCircle2,
  CircleDollarSign,
  Compass,
  Database,
  FileClock,
  FileLock2,
  Fingerprint,
  FlaskConical,
  Layers,
  MessageSquare,
  Plug,
  ShieldCheck,
  Sparkles,
  Waypoints,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AuthUser } from "@/components/auth/auth-provider";
import { useAuth } from "@/components/auth/auth-provider";
import { useAccessContext } from "@/components/auth/access-context-provider";
import {
  AppSidebarBrandLink,
  AppSidebarUtilityFooter,
} from "@/components/layout/app-sidebar-chrome";
import { ContextualHelpLauncher } from "@/components/layout/contextual-help-launcher";
import { SidebarBudgetCard } from "@/components/layout/sidebar-budget-card";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { useActiveProjectRole } from "@/hooks/use-active-project-role";
import { useProject } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { getPlatformTheme } from "@/lib/platform-preferences";
import {
  getPersonalProfile,
  personalProfileQueryKey,
} from "@/services/personal-profile";
import { WorkspaceHeader } from "@/components/layout/workspace-header";
import { WorksSidebarSlot } from "@/components/layout/works-sidebar-slot";
import { hermesChatRoute, hermesConversationId } from "@/features/works/hermes-chat-route";
import { PersonalHermesChat } from "@/features/works/personal-hermes-chat";
import { CreateProjectSheet } from "@/components/project/create-project-sheet";
import { ProjectSwitcher } from "@/components/project/project-switcher";
import type { BuiltinRoleId } from "@tali/contracts";
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast";

type ProjectRoute =
  | "/$projectId"
  | "/$projectId/agent-garden"
  | "/$projectId/cost"
  | "/$projectId/traces"
  | "/$projectId/evaluations"
  | "/$projectId/instances"
  | "/$projectId/requests/new"
  | "/$projectId/access-policies"
  | "/$projectId/audit-logs"
  | "/$projectId/runtime-policies"
  | "/$projectId/workload-identity"
  | "/$projectId/vector-databases"
  | "/$projectId/memory"
  | "/$projectId/mcp-servers"
  | "/$projectId/personas"
  | "/$projectId/skills"
  | "/$projectId/requests"
  | "/$projectId/agents"
  | "/$projectId/works";

type NavItemDefinition = {
  icon: LucideIcon;
  labelKey:
    | "instances"
    | "personas"
    | "memory"
    | "agentGarden"
    | "skills"
    | "mcpConnections"
    | "vectorDatabases"
    | "accessPolicies"
    | "runtimePolicies"
    | "workloadIdentity"
    | "traces"
    | "evaluations"
    | "auditLogs"
    | "cost"
    | "agents"
    | "works";
  to: ProjectRoute;
  exact?: boolean;
};

type NavGroupDefinition = {
  items: NavItemDefinition[];
  labelKey: "agents" | "resources" | "governance" | "observability" | "evidence";
};

const worksNavigationItem: NavItemDefinition = {
  icon: MessageSquare,
  labelKey: "works",
  to: "/$projectId/works",
};

export const navGroups: NavGroupDefinition[] = [
  {
    labelKey: "agents",
    items: [
      { icon: Boxes, labelKey: "instances", to: "/$projectId/instances" },
      { icon: Layers, labelKey: "personas", to: "/$projectId/personas" },
      { icon: Compass, labelKey: "agentGarden", to: "/$projectId/agent-garden" },
    ],
  },
  {
    labelKey: "resources",
    items: [
      { icon: Plug, labelKey: "mcpConnections", to: "/$projectId/mcp-servers" },
      { icon: Sparkles, labelKey: "skills", to: "/$projectId/skills" },
      { icon: Database, labelKey: "vectorDatabases", to: "/$projectId/vector-databases" },
      { icon: BrainCircuit, labelKey: "memory", to: "/$projectId/memory" },
    ],
  },
  {
    labelKey: "governance",
    items: [
      {
        icon: ShieldCheck,
        labelKey: "accessPolicies",
        to: "/$projectId/access-policies",
      },
      { icon: FileLock2, labelKey: "runtimePolicies", to: "/$projectId/runtime-policies" },
      { icon: Fingerprint, labelKey: "workloadIdentity", to: "/$projectId/workload-identity" },
    ],
  },
  {
    labelKey: "observability",
    items: [
      { icon: Waypoints, labelKey: "traces", to: "/$projectId/traces" },
      { icon: CircleDollarSign, labelKey: "cost", to: "/$projectId/cost" },
    ],
  },
];

export const developerNavGroups: NavGroupDefinition[] = [
  {
    labelKey: "agents",
    items: [
      { icon: Bot, labelKey: "agents", to: "/$projectId/agents", exact: true },
      { icon: Layers, labelKey: "personas", to: "/$projectId/personas" },
      { icon: Compass, labelKey: "agentGarden", to: "/$projectId/agent-garden" },
      { icon: Boxes, labelKey: "instances", to: "/$projectId/instances" },
    ],
  },
  {
    labelKey: "resources",
    items: [
      { icon: Plug, labelKey: "mcpConnections", to: "/$projectId/mcp-servers" },
      { icon: Sparkles, labelKey: "skills", to: "/$projectId/skills" },
      { icon: Database, labelKey: "vectorDatabases", to: "/$projectId/vector-databases" },
      { icon: BrainCircuit, labelKey: "memory", to: "/$projectId/memory" },
    ],
  },
  {
    labelKey: "observability",
    items: [
      { icon: Waypoints, labelKey: "traces", to: "/$projectId/traces" },
      { icon: FlaskConical, labelKey: "evaluations", to: "/$projectId/evaluations" },
    ],
  },
];

const auditorNavGroups: NavGroupDefinition[] = [
  {
    labelKey: "evidence",
    items: [
      { icon: FileClock, labelKey: "auditLogs", to: "/$projectId/audit-logs" },
      { icon: Waypoints, labelKey: "traces", to: "/$projectId/traces" },
    ],
  },
];

export function navigationGroupsForRole(role: BuiltinRoleId | null) {
  switch (role) {
    case "ROLE_USER": return [];
    case "ROLE_AUDITOR": return auditorNavGroups;
    case "ROLE_AGENT_DEVELOPER": return developerNavGroups;
    default: return navGroups;
  }
}

export function itemIsActive(item: NavItemDefinition, pathname: string, projectId: string) {
  const target = item.to.replace("$projectId", encodeURIComponent(projectId));
  const normalizedPathname = pathname.replace(/\/$/, "");
  const normalizedTarget = target.replace(/\/$/, "");
  if (normalizedPathname === normalizedTarget) return true;
  if (item.to === "/$projectId/agents") {
    const child = normalizedPathname.startsWith(`${normalizedTarget}/`)
      ? normalizedPathname.slice(normalizedTarget.length + 1).split("/")[0]
      : "";
    return Boolean(child);
  }
  if (item.exact) return false;
  return normalizedPathname.startsWith(`${normalizedTarget}/`);
}

export function navigationItemAvailable(
  item: NavItemDefinition,
  options: { canViewAuditLogs: boolean; durableMemoryEnabled: boolean },
): boolean {
  return (item.to !== "/$projectId/audit-logs" || options.canViewAuditLogs)
    && (item.to !== "/$projectId/memory" || options.durableMemoryEnabled);
}

export function routeUsesFullBleedLayout(pathname: string): boolean {
  const normalizedPathname = pathname.replace(/\/$/, "");
  return normalizedPathname === "/platform/settings"
    || /^\/departments\/[^/]+$/.test(normalizedPathname)
    || /^\/[^/]+\/setting$/.test(normalizedPathname);
}

export function routeUsesWorkspaceLayout(pathname: string): boolean {
  const normalizedPathname = pathname.replace(/\/$/, "");
  return /^\/[^/]+\/vector-databases\/[^/]+$/.test(normalizedPathname);
}

export function routeUsesStandaloneContextSidebar(pathname: string): boolean {
  const normalizedPathname = pathname.replace(/\/$/, "");
  return normalizedPathname === "/platform/settings"
    || /^\/departments\/[^/]+$/.test(normalizedPathname);
}

export function routeIsGlobal(pathname: string): boolean {
  const normalizedPathname = pathname.replace(/\/$/, "");
  return normalizedPathname === "/account"
    || normalizedPathname.startsWith("/departments/")
    || normalizedPathname.startsWith("/platform/");
}

function NavigationItem({ item, pathname, projectId }: {
  item: NavItemDefinition;
  pathname: string;
  projectId: string;
}) {
  const { setOpenMobile } = useSidebar();
  const { t } = useTranslation("sidebar");
  const active = itemIsActive(item, pathname, projectId)
    || (item === worksNavigationItem && pathname.replace(/\/$/, "") === `/${encodeURIComponent(projectId)}`);
  const label = t(`navigation.items.${item.labelKey}`);

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} tooltip={label}>
        <Link
          to={item.to}
          params={{ projectId }}
          onClick={() => setOpenMobile(false)}
          aria-current={active ? "page" : undefined}
          aria-label={label}
        >
          <item.icon />
          <span>{label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function ProjectSidebar({ createProjectOpen, logout, onCreateProjectOpenChange, pathname, user, worksSidebarRef }: {
  createProjectOpen: boolean;
  logout: () => void | Promise<void>;
  onCreateProjectOpenChange: (open: boolean) => void;
  pathname: string;
  user: AuthUser | null;
  worksSidebarRef?: ((element: HTMLDivElement | null) => void) | undefined;
}) {
  const { t } = useTranslation("sidebar");
  const { isMobile, setOpenMobile, state } = useSidebar();
  const {
    currentProject,
    refreshProjects,
    selectProject,
  } = useProject();
  const [toastProject, setToastProject] = useState("");
  const projectId = currentProject?.id ?? "proj1";
  const permissions = useProjectPermissions();
  const selectedRole = useActiveProjectRole(projectId);
  const activeUserContext = selectedRole
    ? selectedRole === "ROLE_USER"
    : currentProject?.activeRole === "user";
  const visibleNavGroups = navigationGroupsForRole(selectedRole);
  const canViewQuota = Boolean(
    currentProject?.effectiveCapabilities?.includes("CAP_PROJECT_QUOTA_VIEW"),
  );
  return (
    <>
      <Sidebar
        collapsible="icon"
        mobileDescription={t("navigation.description")}
        mobileTitle={t("navigation.title")}
      >
        <SidebarHeader className="gap-0 p-0">
          <div className="border-b border-sidebar-border">
            <AppSidebarBrandLink
              compact={!isMobile && state === "collapsed"}
              projectId={projectId}
            />
          </div>
          <div className="border-b border-sidebar-border px-2.5 py-2.5 group-data-[collapsible=icon]:px-2">
            <ProjectSwitcher
              collapsed={!isMobile && state === "collapsed"}
              onProjectSettingsOpen={() => setOpenMobile(false)}
              onProjectSwitchSuccess={(projectName) => {
                setOpenMobile(false);
                setToastProject(projectName);
              }}
            />
          </div>
        </SidebarHeader>
        <SidebarContent>
          {worksSidebarRef ? <div ref={worksSidebarRef} className="flex h-full min-h-0 flex-col" /> : (
            <nav
              aria-label={t("navigation.title")}
              className="flex flex-col gap-2.5 py-2.5 group-data-[collapsible=icon]:gap-1 group-data-[collapsible=icon]:py-2"
            >
              {currentProject && activeUserContext && (
                <SidebarGroup>
                  <SidebarMenu>
                    <NavigationItem item={worksNavigationItem} pathname={pathname} projectId={projectId} />
                  </SidebarMenu>
                </SidebarGroup>
              )}
              {currentProject && !activeUserContext ? visibleNavGroups.map((group) => (
                <SidebarGroup key={group.labelKey} className="py-0.5">
                  <SidebarGroupLabel className="h-6 px-2.5 text-[11px] font-medium normal-case tracking-normal text-muted-foreground/75">
                    {t(`navigation.groups.${group.labelKey}`)}
                  </SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu className="gap-0.5">
                      {group.items
                        .filter((item) => navigationItemAvailable(item, {
                          canViewAuditLogs: permissions.canViewAuditLogs,
                          durableMemoryEnabled:
                            currentProject.features?.durableMemory !== false,
                        }))
                        .map((item) => (
                          <NavigationItem
                            key={item.to}
                            item={item}
                            pathname={pathname}
                            projectId={projectId}
                          />
                        ))}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              )) : null}
            </nav>
          )}
        </SidebarContent>
        {!worksSidebarRef && currentProject && !activeUserContext && selectedRole !== "ROLE_AUDITOR" ? (
          <SidebarBudgetCard
            projectId={currentProject.id}
            collapsed={!isMobile && state === "collapsed"}
            enabled={canViewQuota}
            onNavigate={() => setOpenMobile(false)}
          />
        ) : null}
        <AppSidebarUtilityFooter
          collapsed={!isMobile && state === "collapsed"}
          logout={logout}
          projectId={projectId}
          user={user}
        />
        <SidebarRail label={t("navigation.toggle")} />
      </Sidebar>

      <CreateProjectSheet
        open={createProjectOpen}
        onOpenChange={onCreateProjectOpenChange}
        user={user}
        onCreated={async (createdProjectId, projectName) => {
          await refreshProjects();
          await selectProject(createdProjectId);
          setToastProject(projectName);
        }}
      />

      <Toast
        open={Boolean(toastProject)}
        onOpenChange={(next) => {
          if (!next) setToastProject("");
        }}
        className="border-emerald-500/30 border-l-2"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-emerald-500/10 text-emerald-700">
            <CheckCircle2 className="size-4" />
          </span>
          <span>
            <ToastTitle>{t("switchToast.title")}</ToastTitle>
            <ToastDescription>
              <strong className="block font-medium text-foreground">
                {toastProject}
              </strong>
              {t("switchToast.description")}
            </ToastDescription>
          </span>
        </div>
        <ToastClose />
      </Toast>
    </>
  );
}

export function AppShell() {
  const { logout, user } = useAuth();
  const { active } = useAccessContext();
  const { t } = useTranslation(["sidebar", "common"]);
  const account = useQuery({
    queryKey: personalProfileQueryKey,
    queryFn: getPersonalProfile,
    staleTime: 5 * 60_000,
  });
  const {
    currentProject,
    error: projectError,
    loading: projectLoading,
    refreshProjects,
  } = useProject();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const personalChat = useMatch({ from: hermesChatRoute, shouldThrow: false });
  const userProject = user && currentProject && active?.level === "project"
    && active.resourceId === currentProject.id && active.roleId === "ROLE_USER" ? currentProject.id : null;
  const worksChat = userProject !== null && personalChat?.params.projectId === userProject;
  const userWorks = userProject !== null && (worksChat || pathname.replace(/\/$/, "") === `/${encodeURIComponent(userProject)}/works`);
  const conversationSlug = personalChat?.params.conversationId;
  const [worksSidebar, setWorksSidebar] = useState<HTMLDivElement | null>(null);
  const globalRoute = routeIsGlobal(pathname);
  const fullBleedRoute = routeUsesFullBleedLayout(pathname);
  const workspaceRoute = routeUsesWorkspaceLayout(pathname);
  const standaloneContextSidebar = routeUsesStandaloneContextSidebar(pathname);
  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [nestedSidebarOpen, setNestedSidebarOpen] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncSystemTheme = () => {
      if (getPlatformTheme() === "system") {
        document.documentElement.classList.toggle("dark", media.matches);
        document.documentElement.style.colorScheme = media.matches ? "dark" : "light";
      }
    };
    media.addEventListener("change", syncSystemTheme);
    return () => media.removeEventListener("change", syncSystemTheme);
  }, []);

  useEffect(() => {
    setSidebarOpen(window.localStorage.getItem("tali.sidebar.collapsed") !== "true");
  }, []);

  useEffect(() => {
    if (fullBleedRoute) setNestedSidebarOpen(false);
  }, [fullBleedRoute, pathname]);

  const handleSidebarOpenChange = (open: boolean) => {
    if (fullBleedRoute) {
      setNestedSidebarOpen(open);
      return;
    }
    setSidebarOpen(open);
    window.localStorage.setItem("tali.sidebar.collapsed", String(!open));
  };

  const activeSidebarOpen = fullBleedRoute ? nestedSidebarOpen : sidebarOpen;

  return (
    <ToastProvider duration={3_000} swipeDirection="right">
      <TooltipProvider delayDuration={250}>
        <SidebarProvider open={activeSidebarOpen} onOpenChange={handleSidebarOpenChange}>
          {standaloneContextSidebar ? null : (
            <ProjectSidebar
              createProjectOpen={createProjectOpen}
              logout={logout}
              onCreateProjectOpenChange={setCreateProjectOpen}
              pathname={pathname}
              user={user}
              worksSidebarRef={userWorks ? setWorksSidebar : undefined}
            />
          )}
          <SidebarInset className={worksChat ? "h-svh overflow-hidden" : undefined}>
            {!fullBleedRoute && !worksChat ? <WorkspaceHeader /> : null}
            <main
              id="main-content"
              className={cn(
                "min-w-0 w-full",
                worksChat
                  ? "flex min-h-0 flex-1 flex-col"
                  : fullBleedRoute || workspaceRoute
                    ? "flex-1"
                    : "mx-auto max-w-[1600px] p-4 sm:p-6",
              )}
            >
              {!globalRoute && projectError ? (
                <div role="status" className="mb-5 border-l-2 border-amber-500 bg-amber-500/5 px-4 py-3 text-sm text-amber-900">
                  {projectError}
                </div>
              ) : null}
              {!globalRoute && projectLoading ? (
                <div className="space-y-6" aria-label={t("projectEmptyState.loading")}>
                  <div className="h-20 animate-pulse rounded-md bg-muted/70" />
                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="h-28 animate-pulse rounded-md bg-muted/60" />
                    <div className="h-28 animate-pulse rounded-md bg-muted/60" />
                    <div className="h-28 animate-pulse rounded-md bg-muted/60" />
                  </div>
                  <div className="h-64 animate-pulse rounded-md bg-muted/50" />
                </div>
              ) : !currentProject && !globalRoute ? (
                <section className="mx-auto max-w-md py-20 text-center" aria-labelledby="no-project-title">
                  <h1 id="no-project-title" className="text-lg font-semibold">
                    {t("projectEmptyState.title")}
                  </h1>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {t("projectEmptyState.description")}
                  </p>
                  <div className="mt-5 flex justify-center gap-3">
                    <Button onClick={() => setCreateProjectOpen(true)}>
                      {t("projectEmptyState.create")}
                    </Button>
                    <Button variant="outline" onClick={() => void refreshProjects()}>
                      {t("common:actions.reload")}
                    </Button>
                  </div>
                </section>
              ) : (
                <div
                  key={globalRoute ? pathname : currentProject?.id}
                  className={cn("min-w-0", fullBleedRoute && "min-h-full", worksChat && "flex min-h-0 flex-1 flex-col")}
                >
                  <WorksSidebarSlot.Provider value={userWorks ? worksSidebar : null}>
                    {userWorks && userProject && user && (
                      <PersonalHermesChat
                        key={`${userProject}:${user.id}`}
                        projectId={userProject}
                        userId={user.id}
                        visible={worksChat}
                        conversationId={conversationSlug ? hermesConversationId(conversationSlug) : null}
                      />
                    )}
                    <Outlet />
                  </WorksSidebarSlot.Provider>
                </div>
              )}
            </main>
          </SidebarInset>
          {!worksChat ? (
            <ContextualHelpLauncher
              pathname={pathname}
              projectId={!globalRoute && currentProject ? currentProject.id : null}
              projectName={!globalRoute && currentProject ? currentProject.name : null}
            />
          ) : null}
        </SidebarProvider>
      </TooltipProvider>
      <ToastViewport />
    </ToastProvider>
  );
}
