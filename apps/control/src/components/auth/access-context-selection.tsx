import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  ChevronDown,
  CircleHelp,
  CircleUserRound,
  FolderKanban,
  LoaderCircle,
  LogOut,
  Search,
  ServerCog,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AccountAvatar } from "@/components/account/account-avatar";
import { hermesChatReturnPath } from "@/features/works/hermes-chat-route";
import { BrandLogo } from "@/components/brand/brand-logo";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { storeProjectId } from "@/lib/project-storage";
import { classifyAccessContextError, type AccessContextErrorKind } from "@/lib/access-context-error";
import type {
  AccessContextLevel,
  AccessContextOption,
} from "@/services/access-context";
import { useAccessContext } from "./access-context-provider";
import { useAuth, type AuthUser } from "./auth-provider";
import { rolePresentationMap } from "./role-presentation";

const groupPresentation: Record<AccessContextLevel, {
  icon: LucideIcon;
  titleKey:
    | "groups.platform.title"
    | "groups.department.title"
    | "groups.project.title";
}> = {
  platform: {
    icon: ServerCog,
    titleKey: "groups.platform.title",
  },
  department: {
    icon: Building2,
    titleKey: "groups.department.title",
  },
  project: {
    icon: FolderKanban,
    titleKey: "groups.project.title",
  },
};

const levels: AccessContextLevel[] = ["platform", "department", "project"];

type ScopeFilter = "all" | AccessContextLevel;

interface ResourceGroup {
  key: string;
  level: AccessContextLevel;
  options: AccessContextOption[];
  resourceId: string | null;
  resourceName: string;
}

function groupByResource(options: readonly AccessContextOption[]): ResourceGroup[] {
  const map = new Map<string, ResourceGroup>();
  for (const option of options) {
    const key = `${option.level}:${option.resourceId ?? option.resourceName}`;
    const existing = map.get(key);
    if (existing) {
      existing.options.push(option);
    } else {
      map.set(key, {
        key,
        level: option.level,
        options: [option],
        resourceId: option.resourceId,
        resourceName: option.resourceName,
      });
    }
  }
  return [...map.values()];
}

function AccessAccountMenu({
  onLogout,
  user,
}: {
  onLogout: () => void | Promise<void>;
  user: AuthUser | null;
}) {
  const { t } = useTranslation("sidebar");
  const displayName = user?.displayName || user?.username || t("account.user");
  const accountType = user?.hasPassword
    ? t("account.localAccount")
    : t("account.ssoAccount");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t("account.openMenu", { displayName })}
          className="group flex min-h-11 min-w-0 items-center gap-2 rounded-md px-1.5 text-left outline-none transition-colors hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/30 data-[state=open]:bg-secondary sm:gap-2.5 sm:px-2"
        >
          <AccountAvatar
            identity={user}
            className="size-8 shrink-0"
          />
          <span className="hidden min-w-0 md:block">
            <strong className="block max-w-40 truncate text-xs font-semibold leading-4">
              {displayName}
            </strong>
            <span className="block max-w-40 truncate text-[11px] leading-4 text-muted-foreground">
              {accountType}
            </span>
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="flex items-center gap-3 px-3 py-2.5 font-normal">
          <AccountAvatar identity={user} className="size-10 shrink-0" />
          <span className="min-w-0">
            <strong className="block truncate text-sm font-semibold">
              {displayName}
            </strong>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {user?.email || user?.username}
            </span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/account">
            <CircleUserRound className="size-4" />
            {t("account.account")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link
            to="/document"
            target="_blank"
            rel="noopener noreferrer"
          >
            <CircleHelp className="size-4" />
            <span>{t("help.label")}</span>
            <ArrowUpRight className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:bg-destructive/10 focus:text-destructive"
          onSelect={() => void onLogout()}
        >
          <LogOut className="size-4" />
          {t("account.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AccessHeader({
  onLogout,
  user,
}: {
  onLogout: () => void | Promise<void>;
  user: AuthUser | null;
}) {
  return (
    <header className="border-b bg-card/50">
      <div className="mx-auto flex min-h-16 max-w-4xl items-center gap-3 px-6">
        <BrandLogo className="shrink-0" />
        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          <LanguageSwitcher
            compactOnMobile
            size="default"
            className="h-10 bg-background sm:min-w-32"
          />
          <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-border sm:block" />
          <AccessAccountMenu onLogout={onLogout} user={user} />
        </div>
      </div>
    </header>
  );
}

function ResourceAccessRow({
  activeId,
  group,
  onSelect,
  selectingId,
  selectionPending,
}: {
  activeId: string | null;
  group: ResourceGroup;
  onSelect: (option: AccessContextOption) => void;
  selectingId: string | null;
  selectionPending: boolean;
}) {
  const { t } = useTranslation("access");
  const ResourceIcon = groupPresentation[group.level].icon;
  const hasCurrent = group.options.some((option) => option.id === activeId);

  if (group.options.length === 1) {
    const option = group.options[0]!;
    const role = rolePresentationMap[option.roleId];
    const RoleIcon = role.icon;
    const current = activeId === option.id;
    const selecting = selectingId === option.id;

    return (
      <button
        type="button"
        aria-busy={selecting}
        disabled={selectionPending}
        onClick={() => onSelect(option)}
        className={cn(
          "group flex min-h-16 w-full items-center gap-4 px-5 py-3.5 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/30 disabled:cursor-wait disabled:opacity-60",
          current && "bg-primary/[0.03]",
        )}
      >
        <span
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-md border bg-background text-muted-foreground transition-colors group-hover:text-foreground",
            current && "border-primary/40 text-link",
          )}
        >
          <ResourceIcon className="size-4" />
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <strong className="truncate text-sm font-semibold text-foreground">
              {group.resourceName}
            </strong>
            {group.resourceId && group.level === "project" ? (
              <span className="font-mono text-[11px] text-muted-foreground">
                {group.resourceId}
              </span>
            ) : null}
            {current ? (
              <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                {t("current")}
              </Badge>
            ) : null}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <RoleIcon className={cn("size-3.5 shrink-0", role.iconClass)} />
                <span className="text-foreground/85">{t(role.label)}</span>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start">
              {t(role.description)}
            </TooltipContent>
          </Tooltip>
        </span>

        <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground group-hover:text-foreground">
          {selecting ? <LoaderCircle className="size-4 animate-spin" /> : null}
          <span>{current ? t("actions.continue") : t("actions.useAccess")}</span>
          {!selecting ? (
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" />
          ) : null}
        </span>
      </button>
    );
  }

  return (
    <div
      className={cn(
        "px-5 py-4",
        hasCurrent && "bg-primary/[0.025]",
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-md border bg-background text-muted-foreground",
            hasCurrent && "border-primary/40 text-link",
          )}
        >
          <ResourceIcon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="truncate text-sm font-semibold text-foreground">
              {group.resourceName}
            </strong>
            {group.resourceId && group.level === "project" ? (
              <span className="font-mono text-[11px] text-muted-foreground">
                {group.resourceId}
              </span>
            ) : null}
            {hasCurrent ? (
              <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                {t("current")}
              </Badge>
            ) : null}
          </div>
        </div>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {group.options.length} roles
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-2 pl-12">
        {group.options.map((option) => {
          const role = rolePresentationMap[option.roleId];
          const RoleIcon = role.icon;
          const current = activeId === option.id;
          const selecting = selectingId === option.id;

          return (
            <Tooltip key={option.id}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-busy={selecting}
                  disabled={selectionPending}
                  onClick={() => onSelect(option)}
                  className={cn(
                    "group inline-flex min-h-9 items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-wait disabled:opacity-60",
                    current
                      ? "border-primary bg-primary/[0.08] text-foreground hover:bg-primary/[0.12]"
                      : "border-border bg-background text-foreground/90 hover:border-foreground/30 hover:bg-muted/60",
                  )}
                >
                  {selecting ? (
                    <LoaderCircle className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                  ) : (
                    <RoleIcon className={cn("size-3.5 shrink-0", role.iconClass)} />
                  )}
                  <span>{t(role.label)}</span>
                  {current ? (
                    <Check className="size-3.5 shrink-0 text-link" />
                  ) : (
                    <ArrowRight className="size-3 shrink-0 text-muted-foreground opacity-60 transition-all group-hover:translate-x-0.5 group-hover:opacity-100 motion-reduce:transition-none" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" align="start">
                {t(role.description)}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}

export function AccessContextSelection({ redirect }: { redirect?: string | undefined }) {
  const { t } = useTranslation("access");
  const { logout, user } = useAuth();
  const { active, error: loadError, errorKind: loadErrorKind, loading, options, reload, select } = useAccessContext();
  const [query, setQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [selectionError, setSelectionError] = useState<AccessContextErrorKind | null>(null);
  const errorKind = selectionError ?? loadErrorKind;
  const autoSelectionStarted = useRef(false);
  const refreshButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (selectionError === "contextUnavailable") refreshButton.current?.focus();
  }, [selectionError]);

  const availableLevels = useMemo(
    () => levels.filter((level) => options.some((option) => option.level === level)),
    [options],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return options.filter((option) => {
      if (scopeFilter !== "all" && option.level !== scopeFilter) return false;
      if (!needle) return true;
      const rolePresentation = rolePresentationMap[option.roleId];
      return [
        option.resourceName,
        option.resourceId ?? "",
        option.roleLabel,
        option.description,
        t(rolePresentation.label),
        t(rolePresentation.description),
      ].some((value) => value.toLowerCase().includes(needle));
    });
  }, [options, query, scopeFilter, t]);

  const choose = useCallback(async (option: AccessContextOption) => {
    autoSelectionStarted.current = true;
    setSelectingId(option.id);
    setSelectionError(null);
    try {
      const selected = await select(option);
      if (selected.level === "project" && selected.resourceId) {
        storeProjectId(selected.resourceId);
      }
      const chatReturn = hermesChatReturnPath(redirect);
      const projectChat = `/${encodeURIComponent(selected.resourceId ?? "")}/chat`;
      window.location.assign(selected.level === "project" && selected.roleId === "ROLE_USER" && chatReturn
        && (chatReturn === projectChat || chatReturn.startsWith(`${projectChat}/`)) ? chatReturn : selected.target);
    } catch (reason) {
      setSelectionError(classifyAccessContextError(reason));
      setSelectingId(null);
    }
  }, [redirect, select]);

  const refreshOptions = async () => {
    // Refreshing after failure must not silently submit a newly sole option.
    autoSelectionStarted.current = true;
    setSelectionError(null);
    await reload();
  };

  useEffect(() => {
    if (
      loading
      || loadError
      || selectionError
      || active
      || options.length !== 1
      || autoSelectionStarted.current
    ) {
      return;
    }
    autoSelectionStarted.current = true;
    void choose(options[0]!);
  }, [active, choose, loadError, loading, options, selectionError]);

  const showToolbar = !loading && (options.length > 3 || availableLevels.length > 1);

  return (
    <TooltipProvider delayDuration={200}>
      <main className="min-h-svh bg-background text-foreground">
      <AccessHeader onLogout={logout} user={user} />

      <section className="mx-auto max-w-4xl px-6 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {t("title")}
            </h1>
          </div>
          {active ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={selectingId !== null}
              onClick={() => void choose(active)}
              className="gap-2"
            >
              <span className="truncate max-w-60">
                {active.resourceName} · {t(rolePresentationMap[active.roleId].label)}
              </span>
              <ArrowRight className="size-3.5" />
            </Button>
          ) : null}
        </div>

        {showToolbar ? (
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <label className="relative min-w-60 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label={t("search.label")}
                className="h-10 pl-9"
                placeholder={t("search.placeholder")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {availableLevels.length > 1 ? (
              <div
                role="tablist"
                aria-label="Filter by access scope"
                className="inline-flex rounded-md border bg-muted/35 p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={scopeFilter === "all"}
                  onClick={() => setScopeFilter("all")}
                  className={cn(
                    "rounded-sm px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                    scopeFilter === "all"
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  All
                </button>
                {availableLevels.map((level) => {
                  const Icon = groupPresentation[level].icon;
                  const activeTab = scopeFilter === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      role="tab"
                      aria-selected={activeTab}
                      onClick={() => setScopeFilter(level)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                        activeTab
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="size-3.5" />
                      {t(groupPresentation[level].titleKey)}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {errorKind ? (
          <div className="mt-5 border-l-2 border-destructive bg-destructive-surface px-4 py-3 text-sm text-destructive" role="alert">
            <strong className="font-semibold">{t("error.title")}</strong>
            <span className="mt-1 block">{t(`error.messages.${errorKind}`)}</span>
            {errorKind === "authentication" ? (
              <Button asChild className="mt-3" size="sm" variant="outline">
                <Link to="/login">{t("actions.signIn")}</Link>
              </Button>
            ) : loadError || errorKind === "contextUnavailable" ? (
              <Button ref={refreshButton} className="mt-3" size="sm" variant="outline" disabled={loading} onClick={() => void refreshOptions()}>
                {t("actions.refreshAccess")}
              </Button>
            ) : null}
          </div>
        ) : null}

        {loading ? (
          <div className="mt-8 flex min-h-40 items-center justify-center rounded-md border text-sm text-muted-foreground">
            <LoaderCircle className="mr-2 size-4 animate-spin" />
            {t("loading")}
          </div>
        ) : null}

        {!loading && !options.length && !loadError ? (
          <div className="mt-8 rounded-md border px-6 py-10 text-center">
            <h2 className="text-lg font-semibold">
              {t("empty.title")}
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
              {t("empty.description")}
            </p>
          </div>
        ) : null}

        {!loading ? (
          <div className="mt-6 space-y-6">
            {levels.map((level) => {
              const levelOptions = filtered.filter((option) => option.level === level);
              if (!levelOptions.length) return null;
              const resourceGroups = groupByResource(levelOptions);
              const presentation = groupPresentation[level];
              const Icon = presentation.icon;
              return (
                <section key={level} aria-labelledby={`access-${level}`}>
                  <div className="mb-2.5 flex items-center gap-2">
                    <Icon className="size-4 text-muted-foreground" />
                    <h2 id={`access-${level}`} className="text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                      {t(presentation.titleKey)}
                    </h2>
                    <Badge variant="secondary" className="ml-auto h-5 px-1.5 text-[11px] tabular-nums">
                      {resourceGroups.length}
                    </Badge>
                  </div>
                  <div className="divide-y overflow-hidden rounded-md border bg-card">
                    {resourceGroups.map((group) => (
                      <ResourceAccessRow
                        key={group.key}
                        activeId={active?.id ?? null}
                        group={group}
                        onSelect={(selected) => void choose(selected)}
                        selectingId={selectingId}
                        selectionPending={selectingId !== null || errorKind === "contextUnavailable"}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : null}

        {!loading && options.length && !filtered.length ? (
          <p className="mt-8 rounded-md border px-5 py-8 text-center text-sm text-muted-foreground">
            {t("search.noMatches", { query })}
          </p>
        ) : null}
      </section>
      </main>
    </TooltipProvider>
  );
}
