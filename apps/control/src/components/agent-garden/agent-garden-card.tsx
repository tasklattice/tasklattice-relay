import type { AgentGardenEntry } from "@tali/contracts";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ExternalLink,
  FlaskConical,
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

export interface AgentGardenEvalBadge {
  suiteId: string;
  suiteName: string;
  passRate: number;
  passedCases: number;
  totalCases: number;
}

export function AgentGardenCard({
  agent,
  canCreateInstance,
  canManage,
  evalSummary,
  existingInstanceId,
  instanceCount,
  onCreateInstance,
  onDetails,
  onTry,
  projectId,
}: {
  agent: AgentGardenEntry;
  canCreateInstance?: boolean;
  canManage: boolean;
  evalSummary?: AgentGardenEvalBadge | undefined;
  existingInstanceId?: string | undefined;
  instanceCount: number;
  onCreateInstance: () => void;
  onDetails: () => void;
  onTry: () => void;
  projectId: string;
}) {
  const ready = agent.status === "READY";
  const managedBlueprint =
    agent.source === "PROJECT_REGISTERED" &&
    agent.configuration.onboardingSource === "MANAGED_BLUEPRINT";
  const allowCreate = canCreateInstance ?? canManage;
  const interactiveAction = agent.usageCapabilities.interactive && ready;
  const callableAction = agent.usageCapabilities.acceptsDelegation && ready;
  const singleInstanceA2a =
    agent.integrationType === "a2a" &&
    agent.source !== "PROJECT_DEVELOPED" &&
    !managedBlueprint;
  const canInstantiate =
    ready &&
    (managedBlueprint ||
      agent.source === "PROJECT_DEVELOPED" ||
      (interactiveAction && agent.source === "BUILT_IN") ||
      callableAction);
  const live = isLiveAgent(agent);
  const tryable = canTryAgent(agent);
  const meta = classifyAgentEntry(agent);

  const sourceLabel =
    agent.source === "BUILT_IN"
      ? "Built-in"
      : agent.source === "PROJECT_DEVELOPED"
        ? "Developed"
        : managedBlueprint
          ? "Developer Card"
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

  const detailLinkProps = {
    to: "/$projectId/agent-garden/$agentId" as const,
    params: { projectId, agentId: agent.id },
  };

  return (
    <article
      onClick={(event) => {
        const target = event.target as HTMLElement | null;
        if (target?.closest("a, button")) return;
        onDetails();
      }}
      className={cn(
        CATALOG_CARD_CLASS,
        "cursor-pointer",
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
            <Link
              {...detailLinkProps}
              title={agent.name}
              className="block max-w-full rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <h2 className={`${CATALOG_CARD_TITLE_CLASS} truncate`}>
                {agent.name}
              </h2>
            </Link>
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

      <Link
        {...detailLinkProps}
        className="mt-2.5 block min-w-0 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="line-clamp-2 min-h-10 text-xs leading-5 text-muted-foreground">
          {agent.description}
        </span>
      </Link>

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
        {evalSummary ? (
          <Badge
            variant="outline"
            className={cn(
              "shrink-0 whitespace-nowrap font-mono text-[10px]",
              evalSummary.passRate >= 0.8
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
            )}
            title={`${evalSummary.suiteName}: ${evalSummary.passedCases}/${evalSummary.totalCases} passed`}
          >
            <FlaskConical aria-hidden="true" className="size-3" />
            Eval {Math.round(evalSummary.passRate * 100)}%
          </Badge>
        ) : meta.domainLabel ? (
          <Badge variant="secondary" className="min-w-0 truncate font-normal text-muted-foreground">
            {meta.domainLabel}
          </Badge>
        ) : null}
      </div>

      <footer className="mt-auto flex flex-nowrap items-center justify-between gap-1.5 border-t border-border/60 pt-3">
        <Button
          asChild
          variant="ghost"
          className="h-8 shrink-0 px-1.5 text-xs"
        >
          <Link {...detailLinkProps}>
            Details
          </Link>
        </Button>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {tryable ? (
            <Button
              type="button"
              variant="outline"
              className="h-8 gap-1 px-2 text-xs"
              onClick={onTry}
            >
              <Play className="size-3.5" /> {live ? "Try" : "Try demo"}
            </Button>
          ) : null}
          {!managedBlueprint &&
          !callableAction &&
          interactiveAction &&
          agent.source === "PROJECT_REGISTERED" &&
          agent.endpoint ? (
            <Button
              asChild
              variant="outline"
              className="h-8 gap-1 px-2 text-xs"
            >
              <a
                href={agent.endpoint}
                target="_blank"
                rel="noreferrer"
              >
                Open <ExternalLink className="size-3.5" />
              </a>
            </Button>
          ) : null}
          {canInstantiate && singleInstanceA2a && existingInstanceId ? (
            <Button
              asChild
              variant="outline"
              className="h-8 gap-1 px-2.5 text-xs"
            >
              <Link
                to="/$projectId/instances/$instanceId"
                params={{ projectId, instanceId: existingInstanceId }}
              >
                View Instance <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          ) : canInstantiate ? (
            <Button
              type="button"
              className="h-8 gap-1 px-2.5 text-xs"
              disabled={!allowCreate}
              title={
                allowCreate
                  ? undefined
                  : "Agent creation permission is required."
              }
              onClick={onCreateInstance}
            >
              Create Instance <ArrowRight className="size-3.5" />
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
              asChild
              variant="outline"
              className="h-8 px-2.5 text-xs"
            >
              <Link {...detailLinkProps}>
                Review status
              </Link>
            </Button>
          ) : null}
        </div>
      </footer>
    </article>
  );
}
