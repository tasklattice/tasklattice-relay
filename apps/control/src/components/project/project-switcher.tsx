import { useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeftRight,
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
import { useProject } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { defaultLanguage, normalizeLanguage } from "@/i18n/config";
import { storeProjectId } from "@/lib/project-storage";
import { cn } from "@/lib/utils";
import type { AccessContextOption } from "@/services/access-context";

// A personal container uses an opaque unique database name; show a human label.
function departmentLabel(department: { id: string; name: string }, language: string) {
  return department.id.startsWith("personal-")
    ? language.startsWith("zh") ? "个人资源" : "Personal"
    : department.name;
}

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
  const [switchError, setSwitchError] = useState("");
  const [switchingRoleId, setSwitchingRoleId] = useState<string | null>(null);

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
      return left.department.name.localeCompare(
        right.department.name,
        language,
      );
    });
  }, [currentProject?.department.id, currentProject?.id, language, projects]);

  const filteredDepartmentGroups = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase(language);
    if (!normalizedQuery) return departmentGroups;

    return departmentGroups
      .map((group) => ({
        ...group,
        projects: group.projects.filter((project) =>
          `${project.name} ${departmentLabel(project.department, language)}`
            .toLocaleLowerCase(language)
            .includes(normalizedQuery),
        ),
      }))
      .filter((group) => group.projects.length > 0);
  }, [departmentGroups, language, query]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery("");
      setSwitchError("");
    }
  };

  const handleSelect = async (projectId: string, projectName: string) => {
    if (projectId === currentProject?.id || isSwitching) return;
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

  const handleSelectRole = async (option: AccessContextOption) => {
    if (option.id === activeProjectAccess?.id || switchingRoleId !== null) return;
    setSwitchError("");
    setSwitchingRoleId(option.id);
    try {
      const selected = await selectAccess(option);
      if (selected.level === "project" && selected.resourceId) {
        storeProjectId(selected.resourceId);
      }
      setOpen(false);
      window.location.assign(selected.target);
    } catch (reason) {
      setSwitchError(
        reason instanceof Error
          ? reason.message
          : t("projectSwitcher.switchError"),
      );
      setSwitchingRoleId(null);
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

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={
            currentProject
              ? t("projectSwitcher.currentProject", {
                  projectName: `${departmentLabel(currentProject.department, language)}/${currentProject.name}`,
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
          disabled={isSwitching || switchingRoleId !== null}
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
                    {departmentLabel(currentProject.department, language)}
                  </span>
                ) : null}
              </span>
              {isSwitching || switchingRoleId !== null ? (
                <LoaderCircle className="size-4 shrink-0 animate-spin text-sidebar-foreground/55" />
              ) : (
                <ChevronsUpDown className="size-3.5 shrink-0 text-sidebar-foreground/55 transition-colors group-hover:text-sidebar-foreground" />
              )}
            </>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        side={collapsed ? "right" : "bottom"}
        className="w-80 max-w-[calc(100vw-1rem)] overflow-hidden p-0 shadow-lg"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          searchInputRef.current?.focus();
        }}
      >
        {currentProjectRoles.length > 1 ? (
          <div className="border-b bg-muted/25 p-2.5">
            <div className="mb-1.5 px-1 text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
              Role in {currentProject?.name}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {currentProjectRoles.map((option) => {
                const role = rolePresentationMap[option.roleId];
                const RoleIcon = role.icon;
                const isCurrentRole = option.id === activeProjectAccess?.id;
                const roleBusy = switchingRoleId === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={switchingRoleId !== null}
                    onClick={() => void handleSelectRole(option)}
                    className={cn(
                      "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/35",
                      isCurrentRole
                        ? "border-primary bg-primary/[0.08] text-foreground"
                        : "border-border bg-background text-foreground/85 hover:bg-muted/60",
                    )}
                  >
                    {roleBusy ? (
                      <LoaderCircle className="size-3.5 animate-spin text-muted-foreground" />
                    ) : (
                      <RoleIcon className={cn("size-3.5 shrink-0", role.iconClass)} />
                    )}
                    <span>{tAccess(role.label)}</span>
                    {isCurrentRole ? (
                      <Check className="size-3 shrink-0 text-link" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="border-b p-2.5">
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
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("projectSwitcher.searchPlaceholder")}
              className="h-9 bg-background pl-8 pr-3 text-xs shadow-none"
            />
          </div>
        </div>

        <div
          aria-label={t("projectSwitcher.projects")}
          className="max-h-72 overflow-y-auto overscroll-contain p-2"
        >
          {filteredDepartmentGroups.length ? (
            filteredDepartmentGroups.map((group, groupIndex) => (
              <section
                key={group.department.id}
                aria-labelledby={`project-group-${group.department.id}`}
                className={cn(groupIndex > 0 && "mt-2 border-t pt-2")}
              >
                <div className="flex min-h-7 items-center gap-1.5 px-2 text-[11px] font-medium text-muted-foreground">
                  <Building2 className="size-3" aria-hidden="true" />
                  <h3
                    id={`project-group-${group.department.id}`}
                    className="min-w-0 flex-1 truncate font-medium"
                  >
                    {departmentLabel(group.department, language)}
                  </h3>
                  <span className="font-mono text-[10px] tabular-nums">
                    {t("projectSwitcher.projectCount", {
                      count: group.projects.length,
                    })}
                  </span>
                </div>

                <ul className="space-y-0.5">
                  {group.projects.map((project) => {
                    const current = project.id === currentProject?.id;
                    const switching = project.id === switchingProjectId;
                    return (
                      <li key={project.id}>
                        <div
                          className={cn(
                            "group/project flex min-h-10 items-stretch rounded-md transition-colors",
                            current
                              ? "bg-primary/[0.07] text-link"
                              : "hover:bg-muted/65",
                          )}
                        >
                          <button
                            type="button"
                            aria-pressed={current}
                            aria-disabled={current || isSwitching}
                            className={cn(
                              "flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/35",
                              isSwitching && "cursor-wait",
                            )}
                            onClick={() => {
                              void handleSelect(project.id, project.name);
                            }}
                          >
                            <ProjectAvatar
                              className="size-6"
                              project={project}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-medium text-foreground">
                                {project.name}
                              </span>
                              <span className="block truncate text-[11px] leading-4 text-muted-foreground">
                                {t("projectSwitcher.members", {
                                  count: project.memberCount,
                                })}
                              </span>
                            </span>
                            {switching ? (
                              <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                            ) : current ? (
                              <Check
                                aria-label={t("projectSwitcher.current")}
                                className="size-3.5 shrink-0 text-link"
                              />
                            ) : null}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          ) : (
            <div className="px-4 py-6 text-center">
              <Search
                aria-hidden="true"
                className="mx-auto size-4 text-muted-foreground/60"
              />
              <p className="mt-2 text-xs font-medium text-foreground">
                {t("projectSwitcher.noMatches", { query: query.trim() })}
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                {t("projectSwitcher.tryAnotherSearch")}
              </p>
            </div>
          )}
        </div>

        {switchError ? (
          <p
            className="mx-2.5 mb-2 border-l-2 border-destructive bg-destructive/5 px-2.5 py-2 text-xs text-destructive"
            role="alert"
          >
            {switchError}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2 border-t bg-muted/20 px-2.5 py-2">
          {currentProject && permissions.canManageProject ? (
            <Link
              to="/$projectId/setting"
              params={{ projectId: currentProject.id }}
              onClick={() => {
                setOpen(false);
                onProjectSettingsOpen();
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Settings className="size-3.5" />
              Project settings
            </Link>
          ) : (
            <span />
          )}
          <a
            href="/access"
            className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-link transition-colors hover:bg-primary/[0.08] focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ArrowLeftRight className="size-3.5" />
            All access
          </a>
        </div>
      </PopoverContent>
    </Popover>
  );
}
