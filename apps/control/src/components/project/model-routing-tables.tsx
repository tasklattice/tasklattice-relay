import { Link } from "@tanstack/react-router";
import {
  type ModelCapability,
  type ModelDeployment,
  type ModelRouting,
  type ModelType,
} from "@tali/contracts";
import {
  AudioLines,
  BrainCircuit,
  Building2,
  Check,
  Database,
  Ellipsis,
  FileScan,
  LockKeyhole,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { GatewaySyncStatus } from "@/components/providers/gateway-sync-status";
import { ProviderIcon } from "@/components/providers/provider-icon";
import { DataBoundaryLabel } from "@/components/shared/data-boundary-label";
import { InfoTooltip } from "@/components/shared/query-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type ModelTypeFilter = "all" | ModelType;
export type ManagementView = "providers" | "models" | "routing";

export const modelTypeLabels: Record<ModelType, string> = {
  llm: "Text generation",
  "text-embedding": "Embedding",
  "speech-to-text": "Speech to text",
};

export const capabilityLabels: Record<ModelCapability, string> = {
  reasoning: "Reasoning",
  vision: "Vision",
  ocr: "OCR",
  "document-understanding": "Documents",
  "tool-calling": "Tools",
  "structured-output": "Structured output",
  code: "Code",
  multilingual: "Multilingual",
};

export function ModelTable({
  canDelete,
  models,
  onAssign,
  onRemove,
  removingId,
  total,
  usage,
}: {
  canDelete: boolean;
  models: ModelDeployment[];
  onAssign?: (model: ModelDeployment) => void;
  onRemove: (model: ModelDeployment) => void;
  removingId?: string;
  total: number;
  usage: Map<string, number>;
}) {
  if (!models.length) {
    return (
      <div className="border-t bg-muted/[0.08] px-5 py-10 text-center">
        <Search className="mx-auto size-5 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium">No models match these filters</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Try a different name, Provider, type, or capability.
        </p>
      </div>
    );
  }
  return (
    <>
      <div className="hidden overflow-x-auto border-t md:block">
        <table className="w-full min-w-[800px] text-left">
          <thead className="border-b bg-muted/20 text-xs text-muted-foreground">
            <tr>
              <th className="px-5 py-2.5 font-medium">Model</th>
              <th className="px-4 py-2.5 font-medium">Provider</th>
              <th className="px-4 py-2.5 font-medium">
                <span className="inline-flex items-center gap-1.5">
                  Type & capabilities
                  <InfoTooltip content="Type is the model's primary task. Capabilities describe features such as reasoning, vision, OCR, and tool calling. Multimodal inputs are shown as capabilities, not a separate model type." />
                </span>
              </th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-5 py-2.5 text-right font-medium">Used by</th>
              <th className="w-36">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {models.map((model) => {
              const useCount = usage.get(model.id) ?? 0;
              const removalBlocked = useCount > 0;
              return (
                <tr key={model.id} className="hover:bg-muted/[0.12]">
                  <td className="px-5 py-3">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm font-medium">
                        {model.displayName}
                      </strong>
                      <InheritedBadge resource={model} />
                      {model.origin?.projectDefault ? (
                        <Badge variant="secondary">
                          {model.origin.projectDefault.slot === "EMBEDDING"
                            ? "Embedding"
                            : model.origin.projectDefault.slot === "SPEECH_TO_TEXT"
                              ? "Speech"
                              : "Chat"} default
                        </Badge>
                      ) : null}
                    </span>
                    <code className="mt-0.5 block max-w-xs truncate text-[11px] text-muted-foreground">
                      {model.modelId}
                    </code>
                  </td>
                  <td className="px-4 py-3">
                    <ProviderCell model={model} />
                  </td>
                  <td className="px-4 py-3">
                    <ModelClassification model={model} />
                  </td>
                  <td className="px-4 py-3">
                    <Availability model={model} />
                  </td>
                  <td className="px-5 py-3 text-right text-xs tabular-nums">
                    {useCount} Routing{useCount === 1 ? "" : "s"}
                  </td>
                  <td className="px-2 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {onAssign ? (
                        <Button
                          aria-label={`Assign ${model.displayName} to Projects`}
                          size="sm"
                          variant="outline"
                          onClick={() => onAssign(model)}
                        >
                          <Building2 /> Assign
                        </Button>
                      ) : null}
                      {canDelete && model.origin?.editable !== false ? (
                        <Button
                          aria-label={`Remove ${model.displayName}`}
                          disabled={
                            removalBlocked || removingId === model.id
                          }
                          size="icon"
                          title={
                            removalBlocked
                              ? "Remove this model from its routing configurations first."
                              : "Remove registered model"
                          }
                          variant="ghost"
                          onClick={() => onRemove(model)}
                        >
                          {removingId === model.id
                            ? <Spinner />
                            : <Trash2 />}
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="divide-y border-t md:hidden">
        {models.map((model) => {
          const useCount = usage.get(model.id) ?? 0;
          return (
            <article key={model.id} className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <strong className="truncate text-sm font-medium">
                      {model.displayName}
                    </strong>
                    <InheritedBadge resource={model} />
                    {model.origin?.projectDefault ? (
                      <Badge variant="secondary">
                        {model.origin.projectDefault.slot === "EMBEDDING"
                          ? "Embedding"
                          : model.origin.projectDefault.slot === "SPEECH_TO_TEXT"
                            ? "Speech"
                            : "Chat"} default
                      </Badge>
                    ) : null}
                  </span>
                  <code className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                    {model.modelId}
                  </code>
                </div>
                <Availability model={model} compact />
              </div>
              <ProviderCell model={model} />
              <ModelClassification model={model} />
              <div className="flex items-center justify-between gap-3 border-t pt-3">
                <span className="ml-auto text-xs text-muted-foreground">
                  Used by {useCount} Routing{useCount === 1 ? "" : "s"}
                </span>
                {canDelete && model.origin?.editable !== false ? (
                  <Button
                    aria-label={`Remove ${model.displayName}`}
                    disabled={useCount > 0 || removingId === model.id}
                    size="icon"
                    title={
                      useCount
                        ? "Remove this model from its routing configurations first."
                        : "Remove registered model"
                    }
                    variant="ghost"
                    onClick={() => onRemove(model)}
                  >
                    {removingId === model.id ? <Spinner /> : <Trash2 />}
                  </Button>
                ) : null}
                {onAssign ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => onAssign(model)}
                  >
                    <Building2 /> Assign
                  </Button>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
      <div className="border-t px-5 py-2.5 text-xs text-muted-foreground">
        Showing {models.length} of {total} registered models
      </div>
    </>
  );
}

export function RoutingTable({
  canDelete,
  canReconcile,
  canUpdate,
  modelById,
  onDelete,
  onRefresh,
  onSelectDefault,
  onConfigure,
  onAssign,
  routings,
  refreshingId,
  selectingId,
  projectId,
  scopeLabel,
  total,
}: {
  canDelete: boolean;
  canReconcile: boolean;
  canUpdate: boolean;
  modelById: Map<string, ModelDeployment>;
  onDelete: (routing: ModelRouting) => void;
  onRefresh: (routing: ModelRouting) => void;
  onSelectDefault: (routing: ModelRouting) => void;
  onConfigure?: (routing: ModelRouting) => void;
  onAssign?: (routing: ModelRouting) => void;
  routings: ModelRouting[];
  refreshingId?: string;
  selectingId?: string;
  projectId?: string;
  scopeLabel: "Project" | "Department";
  total: number;
}) {
  if (!routings.length) {
    return (
      <div className="rounded-lg border bg-card px-5 py-10 text-center">
        <Search className="mx-auto size-5 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium">No routings match this search</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Try a different routing name, alias, or target model.
        </p>
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="border-b bg-muted/25 text-xs text-muted-foreground">
            <tr>
              <th className="px-5 py-2.5 font-medium">Routing</th>
              <th className="px-4 py-2.5 font-medium">Target & strategy</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium">Boundary & use</th>
              <th className="w-14 px-3 py-2.5 text-right font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {routings.map((routing) => (
              <RoutingRow
                key={routing.id}
                canDelete={canDelete}
                canReconcile={canReconcile}
                canUpdate={canUpdate}
                modelById={modelById}
                routing={routing}
                refreshing={refreshingId === routing.id}
                selecting={selectingId === routing.id}
                scopeLabel={scopeLabel}
                {...(projectId ? { projectId } : {})}
                onDelete={() => onDelete(routing)}
                onRefresh={() => onRefresh(routing)}
                onSelectDefault={() => onSelectDefault(routing)}
                {...(onConfigure ? { onConfigure: () => onConfigure(routing) } : {})}
                {...(onAssign ? { onAssign: () => onAssign(routing) } : {})}
              />
            ))}
          </tbody>
        </table>
      </div>
      {total > 4 ? (
        <div className="border-t bg-muted/15 px-5 py-2.5 text-xs text-muted-foreground">
          Showing {routings.length} of {total} routings
        </div>
      ) : null}
    </div>
  );
}

export function RoutingRow({
  canDelete,
  canReconcile,
  canUpdate,
  modelById,
  onDelete,
  onRefresh,
  onSelectDefault,
  onConfigure,
  onAssign,
  routing,
  refreshing,
  selecting,
  projectId,
  scopeLabel,
}: {
  canDelete: boolean;
  canReconcile: boolean;
  canUpdate: boolean;
  modelById: Map<string, ModelDeployment>;
  onDelete: () => void;
  onRefresh: () => void;
  onSelectDefault: () => void;
  onConfigure?: () => void;
  onAssign?: () => void;
  routing: ModelRouting;
  refreshing: boolean;
  selecting: boolean;
  projectId?: string;
  scopeLabel: "Project" | "Department";
}) {
  const summary = routingSummary(routing, modelById);
  const fallbackCount =
    routing.routingPolicy.fallbackModelDeploymentIds.length;
  const retries = routing.routingPolicy.retries;
  const canBecomeDefault =
    canUpdate && routing.status === "READY" && !routing.isDefault;
  const editable = routing.origin?.editable !== false;
  const hasDetailLink = Boolean(editable && projectId);
  const hasConfigureAction = Boolean(editable && (projectId || onConfigure));
  const hasDefaultAction = Boolean(!routing.isDefault && canUpdate);
  const hasRefreshAction = Boolean(canReconcile && editable);
  const hasDeleteAction = Boolean(canDelete && editable);
  const hasMenu = Boolean(
    hasConfigureAction
    || hasDefaultAction
    || hasRefreshAction
    || onAssign
    || hasDeleteAction,
  );
  const busy = refreshing || selecting;

  return (
    <tr
      className={cn(
        "transition-colors hover:bg-muted/[0.18]",
        routing.isDefault && "bg-primary/[0.025]",
      )}
    >
      <td className="px-5 py-3.5 align-top">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {hasDetailLink && projectId ? (
              <Link
                to="/$projectId/setting/model-routings/$routingId"
                params={{ projectId, routingId: routing.id }}
                className="rounded-sm text-sm font-semibold text-foreground underline-offset-4 hover:text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {routing.name}
              </Link>
            ) : editable && onConfigure ? (
              <button
                type="button"
                onClick={onConfigure}
                className="rounded-sm text-left text-sm font-semibold text-foreground underline-offset-4 hover:text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {routing.name}
              </button>
            ) : (
              <strong className="text-sm font-semibold">{routing.name}</strong>
            )}
            {routing.isDefault ? (
              <Badge variant="secondary">{scopeLabel} default</Badge>
            ) : null}
            <InheritedBadge resource={routing} />
          </div>
          <code className="mt-1 block max-w-xs truncate font-mono text-[11px] text-muted-foreground">
            {routing.publicModelAlias}
          </code>
          {routing.description && routing.description !== routing.publicModelAlias ? (
            <p className="mt-0.5 max-w-xs truncate text-[11px] text-muted-foreground/80">
              {routing.description}
            </p>
          ) : null}
        </div>
      </td>
      <td className="px-4 py-3.5 align-top">
        <strong className="block max-w-[16rem] truncate text-xs font-medium text-foreground" title={summary.targetText}>
          {summary.targetText}
        </strong>
        <span className="mt-1 block text-[11px] text-muted-foreground">
          {summary.label}
          {fallbackCount > 0
            ? ` · +${fallbackCount} fallback${fallbackCount === 1 ? "" : "s"}`
            : ""}
          {retries > 0 ? ` · ${retries} ${retries === 1 ? "retry" : "retries"}` : ""}
        </span>
      </td>
      <td className="px-4 py-3.5 align-top">
        <GatewaySyncStatus
          message={routing.validationMessage}
          status={routing.status}
        />
        {routing.status !== "READY" && routing.validationMessage ? (
          <p className="mt-1 max-w-[14rem] truncate text-[11px] text-muted-foreground" title={routing.validationMessage}>
            {routing.validationMessage}
          </p>
        ) : null}
      </td>
      <td className="px-4 py-3.5 align-top">
        <Boundary domain={routing.complianceDomain} />
        <span className="mt-1 block text-[11px] tabular-nums text-muted-foreground">
          {routing.consumers} active {routing.consumers === 1 ? "Instance" : "Instances"}
        </span>
      </td>
      <td className="px-3 py-3.5 align-top text-right">
        {hasMenu ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                disabled={busy}
                aria-label={`Actions for ${routing.name}`}
              >
                {busy ? <Spinner /> : <Ellipsis />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {hasDetailLink && projectId ? (
                <DropdownMenuItem asChild>
                  <Link
                    to="/$projectId/setting/model-routings/$routingId"
                    params={{ projectId, routingId: routing.id }}
                  >
                    <SlidersHorizontal />
                    Configure
                  </Link>
                </DropdownMenuItem>
              ) : editable && onConfigure ? (
                <DropdownMenuItem onSelect={onConfigure}>
                  <SlidersHorizontal />
                  Configure
                </DropdownMenuItem>
              ) : null}
              {hasDefaultAction ? (
                <DropdownMenuItem
                  disabled={!canBecomeDefault || selecting}
                  onSelect={onSelectDefault}
                >
                  <Check />
                  Set as {scopeLabel} default
                </DropdownMenuItem>
              ) : null}
              {hasRefreshAction ? (
                <DropdownMenuItem disabled={refreshing} onSelect={onRefresh}>
                  <RefreshCw />
                  Refresh sync
                </DropdownMenuItem>
              ) : null}
              {onAssign ? (
                <DropdownMenuItem onSelect={onAssign}>
                  <Building2 />
                  Assign to Projects
                </DropdownMenuItem>
              ) : null}
              {hasDeleteAction ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    disabled={routing.isDefault}
                    onSelect={onDelete}
                  >
                    <Trash2 />
                    {routing.isDefault ? "Default cannot be deleted" : "Delete routing"}
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="inline-flex size-8 items-center justify-center text-muted-foreground"
                aria-label="Read-only inherited routing"
              >
                <LockKeyhole className="size-3.5" />
              </span>
            </TooltipTrigger>
            <TooltipContent>
              Inherited Department Routing is managed at the Department level.
            </TooltipContent>
          </Tooltip>
        )}
      </td>
    </tr>
  );
}

export function ProviderCell({
  model,
}: {
  model: ModelDeployment;
}) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <ProviderIcon
        presetId={model.providerPresetId}
        className="size-8 [&_img]:size-5"
      />
      <span className="min-w-0">
        <strong className="block truncate text-xs font-medium">
          {model.providerName}
        </strong>
      </span>
    </span>
  );
}

export function InheritedBadge({
  resource,
}: {
  resource: {
    origin?: {
      accessSources?: Array<
        "PROJECT_INHERITANCE" | "DEPARTMENT_ASSIGNMENT" | "ROUTING_DEPENDENCY"
      >;
      inherited: boolean;
      routingDependencyIds?: string[];
      scopeName?: string;
    };
  };
}) {
  if (!resource.origin?.inherited) return null;
  const sources = resource.origin.accessSources;
  const assigned = sources?.includes("DEPARTMENT_ASSIGNMENT");
  const activelyInherited = sources?.includes("PROJECT_INHERITANCE");
  const viaRouting = sources?.includes("ROUTING_DEPENDENCY");
  const label = assigned
    ? activelyInherited
      ? "Assigned and inherited from Department"
      : "Assigned by Department"
    : activelyInherited
      ? `Inherited from ${resource.origin.scopeName ?? "Department"}`
      : viaRouting
        ? "Required by Department Routing"
        : `Inherited from ${resource.origin.scopeName ?? "Department"}`;
  return (
    <Badge
      className="gap-1 border-sky-500/20 bg-sky-500/8 text-sky-800 dark:text-sky-300"
      title="Referenced by ID. Department updates apply automatically."
      variant="outline"
    >
      <Building2 className="size-3" />
      {label}
    </Badge>
  );
}

export function ModelClassification({ model }: { model: ModelDeployment }) {
  const capabilities = model.capabilities ?? [];
  const Icon =
    model.modelType === "text-embedding"
      ? Database
      : model.modelType === "speech-to-text"
        ? AudioLines
        : capabilities.includes("vision")
          ? FileScan
          : BrainCircuit;
  const visible = capabilities.slice(0, 2);
  const remaining = capabilities.length - visible.length;
  return (
    <span>
      <span className="inline-flex items-center gap-2 text-xs font-medium">
        <Icon className="size-3.5 text-muted-foreground" />
        {modelTypeLabels[model.modelType]}
      </span>
      {visible.length ? (
        <span className="mt-1.5 flex flex-wrap gap-1">
          {visible.map((capability) => (
            <Badge key={capability} variant="outline">
              {capabilityLabels[capability]}
            </Badge>
          ))}
          {remaining > 0 ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="outline">+{remaining}</Badge>
              </TooltipTrigger>
              <TooltipContent>
                {capabilities
                  .slice(2)
                  .map((capability) => capabilityLabels[capability])
                  .join(", ")}
              </TooltipContent>
            </Tooltip>
          ) : null}
        </span>
      ) : (
        <span className="mt-1 block text-[11px] text-muted-foreground">
          No additional capabilities declared
        </span>
      )}
    </span>
  );
}

export function Availability({
  compact = false,
  model,
}: {
  compact?: boolean;
  model: ModelDeployment;
}) {
  const ready = model.status === "VALIDATED";
  const degraded = model.status === "DEGRADED";
  return (
    <span>
      <span
        className={cn(
          "inline-flex items-center gap-2 text-xs font-medium",
          ready
            ? "text-emerald-700"
            : degraded
              ? "text-amber-700"
              : "text-destructive",
        )}
      >
        <span
          className={cn(
            "size-1.5 rounded-full",
            ready
              ? "bg-emerald-500"
              : degraded
                ? "bg-amber-500"
                : "bg-current",
          )}
        />
        {ready ? "Ready" : degraded ? "Degraded" : "Unavailable"}
      </span>
      {!compact && model.validationLatencyMs !== undefined ? (
        <span className="mt-0.5 block text-[11px] tabular-nums text-muted-foreground">
          {model.validationLatencyMs} ms validation
        </span>
      ) : null}
    </span>
  );
}

export function Boundary({
  domain,
}: {
  domain: ModelDeployment["complianceDomain"];
}) {
  return <DataBoundaryLabel className="text-xs" domain={domain} />;
}

export function routingSummary(
  routing: ModelRouting,
  modelById?: Map<string, ModelDeployment>,
): {
  label: string;
  targetText: string;
} {
  const resolveModel = (id: string) => {
    const model = modelById?.get(id);
    return model ? model.displayName : id;
  };
  if (routing.routingPolicy.mode === "SINGLE") {
    return {
      label: "Fixed model",
      targetText: resolveModel(routing.routingPolicy.modelDeploymentId),
    };
  }
  if (routing.routingPolicy.mode === "COMPLEXITY") {
    return {
      label: "By complexity",
      targetText: `${resolveModel(routing.routingPolicy.simpleModelDeploymentId)} → ${resolveModel(routing.routingPolicy.complexModelDeploymentId)}`,
    };
  }
  const routeCount = routing.routingPolicy.routes.length;
  return {
    label: `By intent · ${routeCount} ${routeCount === 1 ? "route" : "routes"}`,
    targetText: resolveModel(routing.routingPolicy.defaultModelDeploymentId),
  };
}

export function deploymentIds(routing: ModelRouting): Set<string> {
  const policy = routing.routingPolicy;
  if (policy.mode === "SINGLE") {
    return new Set([
      policy.modelDeploymentId,
      ...policy.fallbackModelDeploymentIds,
    ]);
  }
  if (policy.mode === "COMPLEXITY") {
    return new Set([
      policy.simpleModelDeploymentId,
      policy.complexModelDeploymentId,
      ...policy.fallbackModelDeploymentIds,
    ]);
  }
  return new Set([
    policy.defaultModelDeploymentId,
    policy.embeddingModelDeploymentId,
    ...policy.routes.map((route) => route.modelDeploymentId),
    ...policy.fallbackModelDeploymentIds,
  ]);
}
