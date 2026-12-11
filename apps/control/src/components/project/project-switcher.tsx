import { useMemo, useRef, useState } from "react";
import { Link, useRouter } from "@tanstack/react-router";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Building2,
  Check,
  ChevronsUpDown,
  LoaderCircle,
  Search,
  Settings,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAccessContext } from "@/components/auth/access-context-provider";
import { rolePresentationMap } from "@/components/auth/role-presentation";
import { ProjectAvatar } from "@/components/project/project-item";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useProject } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { defaultLanguage, normalizeLanguage } from "@/i18n/config";
import { storeProjectId } from "@/lib/project-storage";
import { cn } from "@/lib/utils";
import type { AccessContextOption } from "@/services/access-context";

const SEARCH_THRESHOLD = 4;

export function ProjectSwitcher({
  collapsed = false,
  onProjectSettingsOpen,
  onProjectSwitchSuccess,
}: {
  collapsed?: boolean;
  onProjectSettingsOpen: () => void;
  onProjectSwitchSuccess: (projectName: string) => void;
}) {
  const { i18n, t } = useTranslation("sidebar");
  const { t: tAccess } = useTranslation("access");
  const router = useRouter();
  const language =
    normalizeLanguage(i18n.resolvedLanguage ?? i18n.language) ??
    defaultLanguage;
  const {
    availableProjects: projects,
    currentProject,
    isSwitching,
    loading,
    selectProject,
    switchingProjectId,
  } = useProject();
  const { active: activeAccess, options: accessOptions, select: selectAccess } =
    useAccessContext();
  const permissions = useProjectPermissions();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [switchError, setSwitchError] = useState("");
  const [switchingContextId, setSwitchingContextId] = useState<string | null>(null);

  const departmentLabel = (department: { id: string; name: string }) =>
    department.id.startsWith("personal-")
      ? t("projectSwitcher.personalDepartment")
      : department.name;

  const currentProjectRoles = useMemo(
    () =>
      currentProject
        ? accessOptions.filter(
            (option) =>
              option.level === "project" && option.resourceId === currentProject.id,
          )
        : [],
    [accessOptions, currentProject],
  );

  const adminScopes = useMemo(
    () =>
      accessOptions.filter(
        (option) => option.level === "platform" || option.level === "department",
      ),
    [accessOptions],
  );

  const activeProjectAccess = useMemo(() => {
    if (
      activeAccess?.level === "project" &&
      activeAccess.resourceId === currentProject?.id
    ) {
      return activeAccess;
    }
    return currentProjectRoles[0] ?? null;
  }, [activeAccess, currentProject?.id, currentProjectRoles]);

  const activeRoleMeta = activeProjectAccess
    ? rolePresentationMap[activeProjectAccess.roleId]
    : null;
  const ActiveRoleIcon = activeRoleMeta?.icon ?? null;

  const departmentGroups = useMemo(() => {
    const groups = Array.from(
      projects.reduce(
        (groupMap, project) => {
          const group = groupMap.get(project.department.id) ?? {
            department: project.department,
            projects: [],
          };
          group.projects.push(project);
          groupMap.set(project.department.id, group);
          return groupMap;
        },
        new Map<
          string,
          {
            department: (typeof projects)[number]["department"];
            projects: typeof projects;
          }
        >(),
      ),
    ).map(([, group]) => ({
      ...group,
      projects: [...group.projects].sort((left, right) => {
        if (left.id === currentProject?.id) return -1;
        if (right.id === currentProject?.id) return 1;
        return left.name.localeCompare(right.name, language);
      }),
    }));

    return groups.sort((left, right) => {
      if (left.department.id === currentProject?.department.id) return -1;
      if (right.department.id === currentProject?.department.id) return 1;
      return left.department.name.localeCompare(right.department.name, language);
    });
  }, [currentProject?.department.id, currentProject?.id, language, projects]);

  const showSearch = projects.length > SEARCH_THRESHOLD;
  const showDepartmentHeaders = departmentGroups.length > 1 || Boolean(query.trim());

  const filteredDepartmentGroups = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase(language);
    if (!normalizedQuery) return departmentGroups;

    return departmentGroups
      .map((group) => ({
        ...group,
        projects: group.projects.filter((project) =>
          `${project.name} ${departmentLabel(project.department)}`
            .toLocaleLowerCase(language)
            .includes(normalizedQuery),
        ),
      }))
      .filter((group) => group.projects.length > 0);
  }, [departmentGroups, language, query]);

  const flatProjects = useMemo(
    () => filteredDepartmentGroups.flatMap((group) => group.projects),
    [filteredDepartmentGroups],
  );
  const boundedIndex = flatProjects.length > 0
    ? Math.min(activeIndex, flatProjects.length - 1)
    : 0;

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery("");
      setActiveIndex(0);
      setSwitchError("");
    }
  };

  const handleSelectProject = async (projectId: string, projectName: string) => {
    if (projectId === currentProject?.id || isSwitching) {
      setOpen(false);
      return;
    }
    setSwitchError("");
    try {
      await selectProject(projectId);
      setOpen(false);
      setQuery("");
      onProjectSwitchSuccess(projectName);
    } catch (reason) {
      setSwitchError(
        reason instanceof Error
          ? reason.message
          : t("projectSwitcher.switchError"),
      );
    }
  };

  const handleSelectContext = async (option: AccessContextOption) => {
    if (option.id === activeAccess?.id || switchingContextId !== null) {
      setOpen(false);
      return;
    }
    setSwitchError("");
    setSwitchingContextId(option.id);
    try {
      const selected = await selectAccess(option);
      if (selected.level === "project" && selected.resourceId) {
        storeProjectId(selected.resourceId);
      }
      setOpen(false);
      // A role switch must reload project capabilities and data for the new access context.
      await router.navigate({ href: selected.target, reloadDocument: true });
    } catch (reason) {
      setSwitchError(
        reason instanceof Error
          ? reason.message
          : t("projectSwitcher.switchError"),
      );
    } finally {
      setSwitchingContextId(null);
    }
  };

  if (loading && !currentProject) {
    return (
      <div
        aria-label={t("projectSwitcher.loading")}
        className={cn(
          "h-11 animate-pulse rounded-md bg-[var(--sidebar-hover)]",
          collapsed ? "w-10" : "w-full",
        )}
      />
    );
  }

  const busy = isSwitching || switchingContextId !== null;
  const triggerTooltip = currentProject
    ? activeRoleMeta
      ? `${currentProject.name} · ${tAccess(activeRoleMeta.label)}`
      : currentProject.name
    : t("projectSwitcher.noProject");

  const triggerButton = (
    <button
      type="button"
      aria-label={
        currentProject
          ? t("projectSwitcher.currentProject", {
              projectName: `${departmentLabel(currentProject.department)}/${currentProject.name}`,
            })
          : t("projectSwitcher.noProject")
      }
      className={cn(
        "group flex min-h-11 items-center rounded-md border border-sidebar-border bg-[var(--sidebar-control)] text-left outline-none transition-[background-color,border-color]",
        "hover:border-sidebar-foreground/20 hover:bg-[var(--sidebar-control-hover)] focus-visible:ring-2 focus-visible:ring-sidebar-ring/60 focus-visible:ring-offset-1 focus-visible:ring-offset-sidebar data-[state=open]:border-sidebar-foreground/20 data-[state=open]:bg-[var(--sidebar-control-hover)] disabled:opacity-45",
        collapsed
          ? "mx-auto size-10 justify-center px-0"
          : "w-full gap-2.5 px-2.5 py-1.5",
      )}
      disabled={busy}
    >
      {currentProject ? (
        <ProjectAvatar
          className="size-7 ring-1 ring-sidebar-border"
          project={currentProject}
        />
      ) : (
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--sidebar-active)] text-xs font-semibold text-sidebar-foreground"
        >
          P
        </span>
      )}
      {collapsed ? null : (
        <>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-semibold leading-4 text-sidebar-foreground">
              {currentProject
                ? currentProject.name
                : t("projectSwitcher.noProject")}
            </span>
            {activeRoleMeta && ActiveRoleIcon ? (
              <span className="mt-0.5 flex items-center gap-1 truncate text-[11px] leading-4 text-sidebar-foreground/65">
                <ActiveRoleIcon
                  className={cn("size-3 shrink-0", activeRoleMeta.iconClass)}
                />
                <span className="truncate">{tAccess(activeRoleMeta.label)}</span>
              </span>
            ) : currentProject ? (
              <span className="mt-0.5 block truncate text-[11px] leading-4 text-sidebar-foreground/55">
                {departmentLabel(currentProject.department)}
              </span>
            ) : null}
          </span>
          {busy ? (
            <LoaderCircle className="size-4 shrink-0 animate-spin text-sidebar-foreground/55" />
          ) : (
            <ChevronsUpDown className="size-3.5 shrink-0 text-sidebar-foreground/55 transition-colors group-hover:text-sidebar-foreground" />
          )}
        </>
      )}
    </button>
  );

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      {collapsed ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            {triggerTooltip}
          </TooltipContent>
        </Tooltip>
      ) : (
        <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      )}

      <PopoverContent
        align="start"
        side={collapsed ? "right" : "bottom"}
        className="w-76 max-w-[calc(100vw-1rem)] overflow-hidden p-0 shadow-lg"
        onOpenAutoFocus={(event) => {
          if (showSearch) {
            event.preventDefault();
            searchInputRef.current?.focus();
          }
        }}
        onKeyDown={(event) => {
          if (!flatProjects.length) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActiveIndex((prev) => (prev + 1) % flatProjects.length);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActiveIndex((prev) => (prev - 1 + flatProjects.length) % flatProjects.length);
          } else if (event.key === "Enter" && document.activeElement === searchInputRef.current) {
            event.preventDefault();
            const target = flatProjects[boundedIndex];
            if (target) void handleSelectProject(target.id, target.name);
          }
        }}
      >
        {showSearch ? (
          <div className="border-b p-2">
            <label className="sr-only" htmlFor="project-switcher-search">
              {t("projectSwitcher.searchPlaceholder")}
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={searchInputRef}
                id="project-switcher-search"
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
                placeholder={t("projectSwitcher.searchPlaceholder")}
                className="h-8 bg-background pl-8 pr-3 text-xs shadow-none"
              />
            </div>
          </div>
        ) : null}

        <div
          aria-label={t("projectSwitcher.projects")}
          className="max-h-56 overflow-y-auto overscroll-contain p-1.5"
        >
          {!showDepartmentHeaders ? (
            <div className="px-2 pb-1 pt-0.5 text-[11px] font-medium text-muted-foreground">
              {t("projectSwitcher.projects")}
            </div>
          ) : null}

          {filteredDepartmentGroups.length ? (
            filteredDepartmentGroups.map((group, groupIndex) => (
              <section
                key={group.department.id}
                aria-labelledby={
                  showDepartmentHeaders
                    ? `project-group-${group.department.id}`
                    : undefined
                }
                className={cn(groupIndex > 0 && "mt-1.5 border-t pt-1.5")}
              >
                {showDepartmentHeaders ? (
                  <div className="flex min-h-6 items-center gap-1.5 px-2 text-[11px] font-medium text-muted-foreground">
                    <Building2 className="size-3 shrink-0" aria-hidden="true" />
                    <h3
                      id={`project-group-${group.department.id}`}
                      className="min-w-0 flex-1 truncate font-medium"
                    >
                      {departmentLabel(group.department)}
                    </h3>
                    <span className="font-mono text-[10px] tabular-nums">
                      {t("projectSwitcher.projectCount", {
                        count: group.projects.length,
                      })}
                    </span>
                  </div>
                ) : null}

                <ul className="space-y-0.5">
                  {group.projects.map((project) => {
                    const current = project.id === currentProject?.id;
                    const switching = project.id === switchingProjectId;
                    const highlighted =
                      showSearch && flatProjects[boundedIndex]?.id === project.id;
                    return (
                      <li key={project.id}>
                        <button
                          type="button"
                          aria-pressed={current}
                          disabled={busy}
                          className={cn(
                            "flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40",
                            current
                              ? "bg-primary/[0.08] font-medium text-foreground"
                              : highlighted
                                ? "bg-muted/80 text-foreground"
                                : "text-foreground/90 hover:bg-muted/65",
                          )}
                          onClick={() => {
                            void handleSelectProject(project.id, project.name);
                          }}
                        >
                          <ProjectAvatar className="size-5.5" project={project} />
                          <span className="min-w-0 flex-1 truncate text-xs">
                            {project.name}
                          </span>
                          {switching ? (
                            <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                          ) : current ? (
                            <Check
                              aria-label={t("projectSwitcher.current")}
                              className="size-3.5 shrink-0 text-primary"
                            />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          ) : (
            <div className="px-4 py-5 text-center">
              <Search
                aria-hidden="true"
                className="mx-auto size-4 text-muted-foreground/60"
              />
              <p className="mt-1.5 text-xs font-medium text-foreground">
                {t("projectSwitcher.noMatches", { query: query.trim() })}
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {t("projectSwitcher.tryAnotherSearch")}
              </p>
            </div>
          )}
        </div>

        {currentProjectRoles.length > 1 ? (
          <div className="border-t bg-muted/20 p-2">
            <div className="mb-1.5 px-1 text-[11px] font-medium text-muted-foreground">
              {t("projectSwitcher.switchRole")}
            </div>
            <div className="grid grid-cols-2 gap-1">
              {currentProjectRoles.map((option) => {
                const role = rolePresentationMap[option.roleId];
                const RoleIcon = role.icon;
                const isCurrentRole = option.id === activeProjectAccess?.id;
                const roleBusy = switchingContextId === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSelectContext(option)}
                    className={cn(
                      "flex h-8 min-w-0 items-center gap-1.5 rounded-md border px-2 text-left text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/40",
                      isCurrentRole
                        ? "border-primary/40 bg-primary/[0.08] text-foreground"
                        : "border-transparent bg-background/80 text-foreground/80 hover:border-border hover:bg-background",
                    )}
                  >
                    {roleBusy ? (
                      <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                    ) : (
                      <RoleIcon className={cn("size-3.5 shrink-0", role.iconClass)} />
                    )}
                    <span className="min-w-0 flex-1 truncate">{tAccess(role.label)}</span>
                    {isCurrentRole ? (
                      <Check className="size-3 shrink-0 text-primary" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {adminScopes.length > 0 ? (
          <div className="border-t p-1.5">
            <div className="px-2 pb-1 pt-0.5 text-[11px] font-medium text-muted-foreground">
              {t("projectSwitcher.adminScopes")}
            </div>
            <ul className="space-y-0.5">
              {adminScopes.map((option) => {
                const role = rolePresentationMap[option.roleId];
                const ScopeIcon = role.icon;
                const scopeBusy = switchingContextId === option.id;
                const label =
                  option.level === "department" && option.resourceName
                    ? `${option.resourceName} · ${tAccess(role.label)}`
                    : tAccess(role.label);
                return (
                  <li key={option.id}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSelectContext(option)}
                      className="group/scope flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-xs text-foreground/85 outline-none transition-colors hover:bg-muted/65 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40"
                    >
                      {scopeBusy ? (
                        <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                      ) : (
                        <ScopeIcon className={cn("size-3.5 shrink-0", role.iconClass)} />
                      )}
                      <span className="min-w-0 flex-1 truncate">{label}</span>
                      <ArrowUpRight className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/scope:opacity-100" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        {switchError ? (
          <p
            className="mx-2 mb-2 border-l-2 border-destructive bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive"
            role="alert"
          >
            {switchError}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2 border-t bg-muted/20 px-2 py-1.5">
          {currentProject && permissions.canManageProject ? (
            <Link
              to="/$projectId/setting"
              params={{ projectId: currentProject.id }}
              onClick={() => {
                setOpen(false);
                onProjectSettingsOpen();
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Settings className="size-3.5" />
              {t("projectSwitcher.settings")}
            </Link>
          ) : (
            <span />
          )}
          <Link
            to="/access"
            onClick={() => setOpen(false)}
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-link transition-colors hover:bg-primary/[0.08] focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ArrowLeftRight className="size-3.5" />
            {t("projectSwitcher.allAccess")}
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
