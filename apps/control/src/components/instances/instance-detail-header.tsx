import { isServiceServingMode, type Instance as Agent } from "@tali/contracts";
import { Link } from "@tanstack/react-router";
import {
  ExternalLink,
  FileText,
  MoreHorizontal,
  SquareTerminal,
  Trash2,
} from "lucide-react";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { AgentPlatformPresentation } from "@/lib/agent-platforms";
import {
  formatUptime,
  type InstanceAccessState,
} from "./instance-detail-model";
import { RelativeTime } from "./instance-detail-shared";
import { InstanceDetailHeader } from "./instance-detail-layout";
import { useCurrentProjectId } from "@/hooks/use-project";

function DisabledAction({
  children,
  reason,
}: {
  children: React.ReactElement;
  reason: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{children}</span>
      </TooltipTrigger>
      <TooltipContent>{reason}</TooltipContent>
    </Tooltip>
  );
}

export function InstanceHeader({
  access,
  agent,
  canDelete,
  onDelete,
  onOpenTerminalDrawer,
  platform,
  terminalDrawerOpen = false,
}: {
  access: InstanceAccessState;
  agent: Agent;
  canDelete: boolean;
  onDelete: () => void;
  onOpenTerminalDrawer?: () => void;
  platform: AgentPlatformPresentation;
  terminalDrawerOpen?: boolean;
}) {
  const projectId = useCurrentProjectId();
  const memorySummary = agent.durableMemoryId
    ? "Durable Memory"
    : agent.memory
      ? "Native Memory"
      : null;
  const uptime = formatUptime(agent);
  return (
    <InstanceDetailHeader
      name={agent.name}
      status={agent.status}
      icon={
        <AgentPlatformIcon
          platform={platform}
          className="size-11 shrink-0"
          imageClassName="size-8"
        />
      }
      metadata={
        <>
          <span>{platform.name}</span>
          {isServiceServingMode(agent.servingMode) ? (
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-medium">
              {agent.servingMode === "service" ? "Service" : "Hybrid"}
            </Badge>
          ) : null}
          {agent.model ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] text-foreground/85">
                {agent.model}
              </span>
            </>
          ) : null}
          {memorySummary ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{memorySummary}</span>
            </>
          ) : null}
          <span aria-hidden="true">·</span>
          {agent.status === "READY" && uptime !== "—" ? (
            <span>Up {uptime}</span>
          ) : (
            <span>
              Updated <RelativeTime value={agent.updatedAt} />
            </span>
          )}
        </>
      }
      actions={
        <>
          {platform.interactionSurface === "terminal" &&
          access.terminal.enabled ? (
            onOpenTerminalDrawer ? (
              <Button
                type="button"
                className="min-h-11"
                aria-pressed={terminalDrawerOpen}
                onClick={onOpenTerminalDrawer}
              >
                Open TUI <SquareTerminal />
              </Button>
            ) : (
              <Button asChild className="min-h-11">
                <Link
                  to="/$projectId/instances/$instanceId"
                  params={{ projectId, instanceId: agent.id }}
                  search={{ tab: "terminal" }}
                >
                  Open TUI <SquareTerminal />
                </Link>
              </Button>
            )
          ) : platform.interactionSurface === "terminal" ? (
            <DisabledAction
              reason={access.terminal.disabledReason ?? "Terminal unavailable"}
            >
              <Button disabled className="min-h-11">
                Open TUI <SquareTerminal />
              </Button>
            </DisabledAction>
          ) : access.webUI.enabled && access.webUI.url ? (
            <>
              <Button asChild className="min-h-11">
                <a
                  href={access.webUI.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open Agent <ExternalLink />
                </a>
              </Button>
              {access.terminal.enabled && onOpenTerminalDrawer ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      aria-pressed={terminalDrawerOpen}
                      aria-label="Toggle terminal drawer (Ctrl+`)"
                      onClick={onOpenTerminalDrawer}
                    >
                      <SquareTerminal />
                      Terminal
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Toggle terminal drawer (Ctrl+`)</TooltipContent>
                </Tooltip>
              ) : null}
            </>
          ) : (
            <DisabledAction
              reason={access.webUI.disabledReason ?? "Agent unavailable"}
            >
              <Button disabled className="min-h-11">
                Open Agent <ExternalLink />
              </Button>
            </DisabledAction>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="min-h-11">
                More <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem asChild>
                <Link
                  to="/$projectId/instances/$instanceId"
                  params={{ projectId, instanceId: agent.id }}
                  search={{ tab: "logs" }}
                >
                  <FileText />
                  View logs
                </Link>
              </DropdownMenuItem>
              {canDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    disabled={agent.status === "DESTROYING"}
                    onSelect={onDelete}
                  >
                    <Trash2 />
                    {agent.status === "DESTROYING"
                      ? "Deletion in progress"
                      : "Delete Instance"}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      }
    />
  );
}
