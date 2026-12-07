import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Database, PanelRight, SquarePen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import { WorksSidebarSlot } from "@/components/layout/works-sidebar-slot";
import { Button } from "@/components/ui/button";
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { cn } from "@/lib/utils";
import type { PersonalHermesMemory } from "./personal-hermes-api";

const hermesPlatform = getAgentPlatformPresentation("hermes");

export function HermesWorkspaceSidebar({ onNewChat, busy, children }: {
  projectId: string;
  visible: boolean;
  onNewChat: () => void;
  busy?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation(["workPortal", "sidebar"]);
  const slot = useContext(WorksSidebarSlot);
  const { setOpenMobile } = useSidebar();
  if (!slot) return null;

  return createPortal(
    <nav className="py-3" aria-label={t("sidebar:navigation.title")}>
      <SidebarGroup className="gap-1">
        <SidebarMenu className="gap-1">
          <SidebarMenuItem>
            <SidebarMenuButton
              type="button"
              size="lg"
              className="border border-border bg-card font-medium text-foreground shadow-2xs hover:bg-accent"
              tooltip={t("hermes.newConversation")}
              aria-label={t("hermes.newConversation")}
              disabled={busy}
              onClick={() => { setOpenMobile(false); onNewChat(); }}
            >
              <SquarePen aria-hidden="true" className="text-primary" />
              <span>{t("hermes.newConversation")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
      {children}
    </nav>,
    slot,
  );
}

export function HermesWorkspaceHeader({
  title,
  instanceName,
  memory,
  memoryCount,
  memoryOpen,
  onToggleMemory,
  onNewChat,
}: {
  title?: string | undefined;
  instanceName?: string | undefined;
  memory?: PersonalHermesMemory;
  memoryCount?: number | undefined;
  memoryOpen?: boolean | undefined;
  onToggleMemory?: (() => void) | undefined;
  onNewChat?: (() => void) | undefined;
}) {
  const { t } = useTranslation(["workPortal", "sidebar"]);
  const memoryLabel = memory === "durable" && typeof memoryCount === "number" && memoryCount > 0
    ? `${t("hermes.durable")} · ${memoryCount}`
    : memory
      ? t(`hermes.${memory}`)
      : null;

  return (
    <header className="hermes-workspace-header">
      <SidebarTrigger label={t("sidebar:navigation.toggle")} />
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <AgentPlatformIcon
          platform={hermesPlatform}
          className="size-7 rounded-md"
          imageClassName="size-5"
        />
        <div className="flex min-w-0 items-center gap-2">
          <h1
            title={title || t("hermes.chatTitle")}
            className="truncate text-sm font-semibold text-foreground"
          >
            {title || t("hermes.chatTitle")}
          </h1>
          {instanceName && (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
              <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              {instanceName}
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {title && onNewChat && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground hover:text-foreground"
            onClick={onNewChat}
          >
            <SquarePen className="size-3.5" aria-hidden="true" />
            <span>{t("hermes.newConversation")}</span>
          </Button>
        )}
        {memoryLabel && onToggleMemory ? (
          <Button
            type="button"
            variant={memoryOpen ? "secondary" : "outline"}
            size="sm"
            aria-pressed={Boolean(memoryOpen)}
            onClick={onToggleMemory}
            className={cn(
              "h-8 gap-1.5 px-2.5 text-xs font-medium",
              memoryOpen && "border border-primary/30 bg-primary/10 text-primary hover:bg-primary/15",
            )}
          >
            <Database aria-hidden="true" className="size-3.5" />
            <span>{memoryLabel}</span>
            <PanelRight aria-hidden="true" className="size-3.5 opacity-70" />
          </Button>
        ) : memoryLabel ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
            <Database aria-hidden="true" className="size-3.5" />
            {memoryLabel}
          </span>
        ) : null}
      </div>
    </header>
  );
}
