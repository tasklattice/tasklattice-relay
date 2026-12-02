import type { AgentGardenEntry } from "@tali/contracts";
import {
  ArrowRight,
  ExternalLink,
  Globe,
  Play,
  Server,
  Terminal,
  User,
  Waypoints,
  Workflow,
} from "lucide-react";
import { classifyAgentEntry } from "./agent-garden-facets";
import { AgentGardenIcon } from "./agent-garden-icon";
import {
  agentStatusLabel,
  canTryAgent,
  isLiveAgent,
} from "./agent-garden-presentation";
import {
  CATALOG_CARD_CLASS,
  CATALOG_CARD_TITLE_CLASS,
} from "@/components/shared/catalog-primitives";
import { StatusDot } from "@/components/shared/status-dot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function AgentGardenCard({
  agent,
  canManage,
  instanceCount,
  onCreateInstance,
  onDetails,
  onTry,
}: {
  agent: AgentGardenEntry;
  canManage: boolean;
  instanceCount: number;
  onCreateInstance: () => void;
  onDetails: () => void;
  onTry: () => void;
}) {
  const ready = agent.status === "READY";
  const interactiveAction = agent.usageCapabilities.interactive && ready;
  const callableAction = agent.usageCapabilities.acceptsDelegation && ready;
  const live = isLiveAgent(agent);
  const tryable = canTryAgent(agent);
  const meta = classifyAgentEntry(agent);

  const sourceLabel =
    agent.source === "BUILT_IN"
      ? "Built-in"
      : agent.source === "PROJECT_DEVELOPED"
        ? "Developed"
        : "Registered";

  const statusTone =
    agent.status === "READY"
      ? "success"
      : agent.status === "UNAVAILABLE"
        ? "danger"
        : agent.status === "COMING_SOON"
          ? "neutral"
          : "warning";

  const ModeIcon =
    meta.modeKind === "hybrid"
      ? Workflow
      : meta.modeKind === "interactive"
        ? User
        : Server;

  const ExposureIcon =
    meta.exposureKind === "web-ui"
      ? Globe
      : meta.exposureKind === "terminal"
        ? Terminal
        : Waypoints;

  return (
    <article
      className={cn(
        CATALOG_CARD_CLASS,
        agent.status === "COMING_SOON" && "bg-muted/25",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <AgentGardenIcon
            type={agent.integrationType}
            catalogIcon={agent.configuration.icon}
          />
          <div className="min-w-0">
            <button
              type="button"
              onClick={onDetails}
              title={agent.name}
              className="block max-w-full rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <h2 className={`${CATALOG_CARD_TITLE_CLASS} truncate`}>
                {agent.name}
              </h2>
            </button>
            <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
              {sourceLabel}
              {instanceCount ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-medium tabular-nums text-link">
                    {instanceCount} running
                  </span>
                </>
              ) : null}
            </span>
          </div>
        </div>
        <div className="shrink-0 pt-0.5">
          <StatusDot label={agentStatusLabel(agent.status)} tone={statusTone} />
        </div>
      </div>

      <button
        type="button"
        onClick={onDetails}
        className="mt-2.5 min-w-0 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="line-clamp-2 min-h-10 block text-xs leading-5 text-muted-foreground">
          {agent.description}
        </span>
      </button>

      <div className="mt-3 mb-3.5 flex flex-nowrap items-center gap-1.5 overflow-hidden">
        <Badge
          variant="secondary"
          className={cn(
            "shrink-0 whitespace-nowrap",
            meta.modeKind === "service"
              ? "bg-success-surface text-success"
              : "bg-primary-surface text-link",
          )}
        >
          <ModeIcon aria-hidden="true" />
          {meta.modeLabel}
        </Badge>
        <Badge variant="outline" className="shrink-0 whitespace-nowrap font-normal">
          <ExposureIcon aria-hidden="true" />
          {meta.exposureLabel}
        </Badge>
        {meta.domainLabel ? (
          <Badge variant="secondary" className="min-w-0 truncate font-normal text-muted-foreground">
            {meta.domainLabel}
          </Badge>
        ) : null}
      </div>

      <footer className="mt-auto flex flex-nowrap items-center justify-between gap-2 border-t border-border/60 pt-3">
        <Button
          type="button"
          variant="ghost"
          className="h-8 shrink-0 px-2 text-xs"
          onClick={onDetails}
        >
          Details
        </Button>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {tryable ? (
            <Button
              type="button"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={onTry}
            >
              <Play /> {live ? "Try" : "Try demo"}
            </Button>
          ) : null}
          {interactiveAction &&
          agent.source === "PROJECT_REGISTERED" &&
          agent.endpoint ? (
            <Button
              asChild
              variant="outline"
              className="h-8 px-2.5 text-xs"
            >
              <a
                href={agent.endpoint}
                target="_blank"
                rel="noreferrer"
              >
                Open <ExternalLink />
              </a>
            </Button>
          ) : null}
          {interactiveAction && agent.source === "BUILT_IN" ? (
            <Button
              type="button"
              className="h-8 px-2.5 text-xs"
              onClick={onCreateInstance}
            >
              Create <ArrowRight />
            </Button>
          ) : null}
          {agent.source === "PROJECT_DEVELOPED" ? (
            <Button
              type="button"
              className="h-8 px-2.5 text-xs"
              onClick={onDetails}
            >
              Open <ArrowRight />
            </Button>
          ) : null}
          {callableAction && agent.source !== "PROJECT_DEVELOPED" ? (
            <Button
              type="button"
              className="h-8 px-2.5 text-xs"
              disabled={!canManage}
              title={
                canManage
                  ? undefined
                  : "Project resource management permission is required."
              }
              onClick={onCreateInstance}
            >
              {instanceCount ? "Instance" : "Deploy"} <ArrowRight />
            </Button>
          ) : null}
          {!ready && agent.status === "COMING_SOON" ? (
            <Button
              type="button"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              disabled
            >
              Coming soon
            </Button>
          ) : null}
          {!ready && agent.status !== "COMING_SOON" ? (
            <Button
              type="button"
              variant="outline"
              className="h-8 px-2.5 text-xs"
              onClick={onDetails}
            >
              Review status
            </Button>
          ) : null}
        </div>
      </footer>
    </article>
  );
}
