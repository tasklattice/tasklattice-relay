import { useContext, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  Clock,
  CreditCard,
  Database,
  Download,
  FolderOpen,
  KanbanSquare,
  MessageSquare,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Puzzle,
  Search,
  Sparkles,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import { WorksSidebarSlot } from "@/components/layout/works-sidebar-slot";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { cn } from "@/lib/utils";
import type {
  PersonalHermesMemory,
  PersonalHermesOverview,
  PersonalHermesPortalView,
} from "./personal-hermes-api";

const hermesPlatform = getAgentPlatformPresentation("hermes");

function formatUsd(value: number): string {
  if (value === 0) return "$0.00";
  if (value < 0.01) return "<$0.01";
  return `$${value.toFixed(2)}`;
}

function formatCompactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

export function HermesWorkspaceSidebar({
  activeView = "chat",
  onViewChange,
  onNewChat,
  busy,
  searchQuery = "",
  onSearchChange,
  overview,
  onOpenBudget,
  children,
}: {
  projectId: string;
  visible: boolean;
  activeView?: PersonalHermesPortalView;
  onViewChange?: (view: PersonalHermesPortalView) => void;
  onNewChat: () => void;
  busy?: boolean;
  searchQuery?: string;
  onSearchChange?: (value: string) => void;
  overview?: PersonalHermesOverview | undefined;
  onOpenBudget?: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation(["workPortal", "sidebar"]);
  const slot = useContext(WorksSidebarSlot);
  const { setOpenMobile } = useSidebar();
  const searchRef = useRef<HTMLInputElement>(null);
  if (!slot) return null;

  const navItems: Array<{
    id: PersonalHermesPortalView;
    label: string;
    icon: typeof MessageSquare;
    badge?: number | undefined;
  }> = [
    { id: "chat", label: "Chat", icon: MessageSquare },
    { id: "schedules", label: "Schedules", icon: Clock, badge: overview?.counts.activeSchedules },
    { id: "tasks", label: "Tasks", icon: KanbanSquare, badge: overview?.counts.activeTasks },
    { id: "files", label: "Files", icon: FolderOpen },
    { id: "capabilities", label: "Capabilities", icon: Puzzle },
  ];

  const budget = overview?.budget;
  const pct = budget?.percentUsed ?? null;
  const budgetTone =
    pct !== null && pct >= 100
      ? "bg-destructive"
      : pct !== null && pct >= 80
        ? "bg-amber-500"
        : "bg-emerald-500";

  return createPortal(
    <div className="flex h-full min-h-0 flex-col">
      <nav className="flex-1 overflow-y-auto py-2.5" aria-label={t("sidebar:navigation.title")}>
        <SidebarGroup className="gap-1.5 py-0">
          <SidebarMenu className="gap-1">
            <SidebarMenuItem>
              <SidebarMenuButton
                type="button"
                size="default"
                className="border border-border/80 bg-card font-medium text-foreground shadow-2xs hover:bg-accent"
                tooltip={t("hermes.newConversation")}
                aria-label={t("hermes.newConversation")}
                disabled={busy}
                onClick={() => {
                  setOpenMobile(false);
                  onViewChange?.("chat");
                  onNewChat();
                }}
              >
                <SquarePen aria-hidden="true" className="text-primary" />
                <span>{t("hermes.newConversation")}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>

          {onSearchChange && (
            <div className="relative px-0.5 pt-0.5 group-data-[collapsible=icon]:hidden">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <input
                ref={searchRef}
                type="text"
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder="Search chats…"
                aria-label="Search chats"
                className="h-8 w-full rounded-md border border-transparent bg-muted/50 pr-7 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-border focus:bg-background focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => onSearchChange("")}
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
          )}
        </SidebarGroup>

        {onViewChange && (
          <SidebarGroup className="py-2">
            <SidebarGroupLabel className="h-6 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/80">
              Workspace
            </SidebarGroupLabel>
            <SidebarMenu className="gap-0.5">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeView === item.id;
                return (
                  <SidebarMenuItem key={item.id}>
                    <SidebarMenuButton
                      type="button"
                      isActive={active}
                      tooltip={item.label}
                      onClick={() => {
                        setOpenMobile(false);
                        onViewChange(item.id);
                      }}
                    >
                      <Icon className="size-4" aria-hidden="true" />
                      <span className="flex-1 truncate">{item.label}</span>
                      {typeof item.badge === "number" && item.badge > 0 ? (
                        <span className="ml-auto rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums text-muted-foreground group-data-[collapsible=icon]:hidden">
                          {item.badge}
                        </span>
                      ) : null}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroup>
        )}

        {children}
      </nav>

      {/* Bottom Budget & Usage Capsule (ChatGPT Plan/Usage feel) */}
      {onOpenBudget && (
        <div className="shrink-0 border-t border-sidebar-border p-2 group-data-[collapsible=icon]:p-1.5">
          <button
            type="button"
            onClick={() => {
              setOpenMobile(false);
              onOpenBudget();
            }}
            className="w-full rounded-lg border border-border/70 bg-card/80 px-2.5 py-2 text-left transition-colors hover:border-border hover:bg-accent/60 group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-1.5"
            title="Budget & Usage"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <CreditCard className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="group-data-[collapsible=icon]:hidden">Budget & Usage</span>
              </span>
              {budget && (
                <span className="font-mono text-[11px] font-medium tabular-nums text-foreground group-data-[collapsible=icon]:hidden">
                  {budget.hardBudgetUsd !== null
                    ? `${formatUsd(budget.projectSpendUsd)} / ${formatUsd(budget.hardBudgetUsd)}`
                    : formatUsd(budget.instanceSpendUsd)}
                </span>
              )}
            </div>
            <div className="mt-1.5 group-data-[collapsible=icon]:hidden">
              {budget?.hardBudgetUsd !== null && pct !== null ? (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={cn("h-full rounded-full transition-[width]", budgetTone)}
                    style={{ width: `${Math.max(2, Math.min(100, pct))}%` }}
                  />
                </div>
              ) : null}
              <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                <span>
                  {budget
                    ? `${formatCompactNumber(budget.instanceTotalTokens)} tokens`
                    : "Loading usage…"}
                </span>
                <span>
                  {budget?.budgetDuration
                    ? budget.budgetDuration
                    : overview?.analytics.periodDays
                      ? `${overview.analytics.periodDays}d`
                      : ""}
                </span>
              </div>
            </div>
          </button>
        </div>
      )}
    </div>,
    slot,
  );
}

export function HermesWorkspaceHeader({
  title,
  viewLabel,
  instanceName,
  overview,
  memory,
  memoryCount,
  inspectorOpen,
  onToggleInspector,
  onOpenBudget,
  onOpenCapabilities,
  onRenameConversation,
  onExportConversation,
  onDeleteConversation,
}: {
  title?: string | undefined;
  viewLabel?: string | undefined;
  instanceName?: string | undefined;
  overview?: PersonalHermesOverview | undefined;
  memory?: PersonalHermesMemory;
  memoryCount?: number | undefined;
  inspectorOpen?: boolean | undefined;
  onToggleInspector?: (() => void) | undefined;
  onOpenBudget?: (() => void) | undefined;
  onOpenCapabilities?: (() => void) | undefined;
  onRenameConversation?: (() => void) | undefined;
  onExportConversation?: (() => void) | undefined;
  onDeleteConversation?: (() => void) | undefined;
}) {
  const { t } = useTranslation(["workPortal", "sidebar"]);
  const modelDisplay =
    overview?.instance.modelRoutingName
    || overview?.instance.personaName
    || "Personal Hermes";
  const hasConversationMenu = Boolean(
    onRenameConversation || onExportConversation || onDeleteConversation,
  );

  return (
    <header className="hermes-workspace-header">
      <SidebarTrigger label={t("sidebar:navigation.toggle")} />

      <div className="flex min-w-0 flex-1 items-center gap-2">
        {viewLabel ? (
          <h1 className="truncate text-sm font-semibold text-foreground">{viewLabel}</h1>
        ) : (
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex max-w-full items-center gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-muted/80"
              >
                <AgentPlatformIcon
                  platform={hermesPlatform}
                  className="size-6 shrink-0 rounded-md"
                  imageClassName="size-4"
                />
                <span className="truncate text-sm font-semibold text-foreground">
                  {modelDisplay}
                </span>
                {title && (
                  <span className="hidden max-w-[16rem] truncate text-xs text-muted-foreground md:inline">
                    · {title}
                  </span>
                )}
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    {overview?.instance.personaName ?? "Personal Hermes"}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                    {instanceName ?? overview?.instance.name ?? "personal-hermes"}
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                  <span className="size-1.5 rounded-full bg-emerald-500" />
                  Ready
                </span>
              </div>
              <dl className="mt-3 space-y-1.5 border-t border-border pt-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Model Routing</dt>
                  <dd className="truncate font-mono text-[11px] text-foreground">
                    {overview?.instance.modelRoutingName ?? "Default"}
                  </dd>
                </div>
                {overview?.instance.contextLength ? (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">Context Window</dt>
                    <dd className="font-mono text-[11px] tabular-nums text-foreground">
                      {formatCompactNumber(overview.instance.contextLength)} tokens
                    </dd>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Memory</dt>
                  <dd className="text-foreground">
                    {memory === "durable" ? "Durable (Hindsight)" : "Native"}
                  </dd>
                </div>
              </dl>
              <div className="mt-3 flex items-center gap-1.5 border-t border-border pt-2.5">
                {onOpenBudget && (
                  <Button type="button" size="sm" variant="outline" className="h-7 flex-1 text-xs" onClick={onOpenBudget}>
                    <CreditCard className="size-3" />
                    Budget & Usage
                  </Button>
                )}
                {onOpenCapabilities && (
                  <Button type="button" size="sm" variant="outline" className="h-7 flex-1 text-xs" onClick={onOpenCapabilities}>
                    <Sparkles className="size-3" />
                    Capabilities
                  </Button>
                )}
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {onToggleInspector && (
          <Button
            type="button"
            variant={inspectorOpen ? "secondary" : "ghost"}
            size="sm"
            aria-pressed={Boolean(inspectorOpen)}
            onClick={onToggleInspector}
            className={cn(
              "h-8 gap-1.5 px-2.5 text-xs font-medium",
              inspectorOpen
                ? "border border-primary/25 bg-primary/10 text-primary hover:bg-primary/15"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Database aria-hidden="true" className="size-3.5" />
            <span className="hidden sm:inline">
              {memory === "durable" && typeof memoryCount === "number" && memoryCount > 0
                ? `Memory · ${memoryCount}`
                : "Inspector"}
            </span>
            <PanelRight aria-hidden="true" className="size-3.5 opacity-70" />
          </Button>
        )}

        {hasConversationMenu && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground hover:text-foreground"
                aria-label="Conversation options"
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              {onRenameConversation && (
                <DropdownMenuItem onClick={onRenameConversation}>
                  <Pencil className="size-3.5" />
                  Rename chat
                </DropdownMenuItem>
              )}
              {onExportConversation && (
                <DropdownMenuItem onClick={onExportConversation}>
                  <Download className="size-3.5" />
                  Export Markdown
                </DropdownMenuItem>
              )}
              {onDeleteConversation && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onClick={onDeleteConversation}
                  >
                    <Trash2 className="size-3.5" />
                    Delete chat
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </header>
  );
}
