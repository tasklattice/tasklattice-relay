import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import type { ModelDeployment, ModelRouting } from "@tali/contracts";
import {
  ArrowLeft,
  Boxes,
  Check,
  CircleAlert,
  Ellipsis,
  ExternalLink,
  FileClock,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { DeleteModelRoutingSheet } from "@/components/providers/delete-model-routing-sheet";
import { GatewaySyncStatus } from "@/components/providers/gateway-sync-status";
import { ProviderIcon } from "@/components/providers/provider-icon";
import { DataBoundaryLabel } from "@/components/shared/data-boundary-label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/$projectId/setting/model-routings/$routingId")({
  component: ModelRoutingDetailPage,
});

type Tab = "overview" | "consumers" | "audit" | "settings";

function ModelRoutingDetailPage() {
  const { routingId, projectId } = Route.useParams();
  const [tab, setTab] = useState<Tab>("overview");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const queryClient = useQueryClient();
  const scope = useProjectQueryScope();
  const navigate = useNavigate();

  const routing = useQuery({
    queryKey: scope.key("model-routing", routingId),
    queryFn: () => api.getModelRouting(routingId),
  });
  const models = useQuery({
    queryKey: scope.key("model-deployments"),
    queryFn: api.listModelDeployments,
  });
  const gateways = useQuery({
    queryKey: scope.key("inference-gateways"),
    queryFn: api.listInferenceGateways,
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: scope.key("model-routing", routingId) }),
      queryClient.invalidateQueries({ queryKey: scope.key("model-routings") }),
    ]);
  };

  const refresh = useMutation({
    mutationFn: () => api.refreshModelRouting(routingId),
    onSuccess: invalidate,
  });
  const toggleSuspend = useMutation({
    mutationFn: (suspended: boolean) => api.updateModelRouting(routingId, { suspended }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteModelRouting(routingId),
    onSuccess: () =>
      navigate({
        to: "/$projectId/setting",
        params: { projectId },
        search: { section: "routing" },
      }),
  });

  const modelById = useMemo(
    () => new Map((models.data ?? []).map((model) => [model.id, model])),
    [models.data],
  );

  if (routing.isPending) {
    return (
      <div className="flex min-h-72 items-center justify-center gap-2 text-sm text-muted-foreground">
        <Spinner />
        Loading routing…
      </div>
    );
  }
  if (routing.error || !routing.data) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-destructive/25 bg-destructive/5 p-4 text-sm text-destructive"
      >
        {routing.error?.message ?? "Routing not found."}
      </div>
    );
  }

  const current = routing.data;
  const gateway = gateways.data?.find((item) => item.id === current.gatewayId);
  const ready = current.status === "READY";
  const suspended = current.status === "SUSPENDED";
  const actionError = refresh.error ?? toggleSuspend.error;

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <div>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="-ml-2.5 h-8 text-muted-foreground hover:text-foreground"
          >
            <Link
              to="/$projectId/setting"
              params={{ projectId }}
              search={{ section: "routing" }}
            >
              <ArrowLeft className="size-3.5" />
              Routing
            </Link>
          </Button>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-semibold leading-8 tracking-[-0.025em]">
                {current.name}
              </h1>
              <GatewaySyncStatus
                message={current.validationMessage}
                status={current.status}
              />
              {current.isDefault ? (
                <Badge variant="secondary">Project default</Badge>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                {current.publicModelAlias}
              </code>
              {current.description ? (
                <span className="truncate">{current.description}</span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              disabled={refresh.isPending}
              onClick={() => refresh.mutate()}
            >
              <RefreshCw className={cn(refresh.isPending && "animate-spin")} />
              Refresh
            </Button>
            {gateway ? (
              <Button asChild variant="outline">
                <a href={gateway.adminUiUrl} target="_blank" rel="noreferrer">
                  Gateway
                  <ExternalLink />
                </a>
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label={`Actions for ${current.name}`}
                >
                  <Ellipsis />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem
                  disabled={current.isDefault || toggleSuspend.isPending}
                  onSelect={() => toggleSuspend.mutate(!suspended)}
                >
                  {suspended ? <PlayCircle /> : <PauseCircle />}
                  {suspended ? "Resume routing" : "Suspend routing"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  disabled={current.isDefault}
                  onSelect={() => {
                    remove.reset();
                    setDeleteOpen(true);
                  }}
                >
                  <Trash2 />
                  {current.isDefault
                    ? "Default cannot be deleted"
                    : "Delete routing"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {!ready ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-sm"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
          <div className="min-w-0">
            <strong className="block font-medium">
              {suspended ? "Routing is suspended" : "Routing needs attention"}
            </strong>
            {current.validationMessage ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {current.validationMessage}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {actionError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {actionError.message}
        </p>
      ) : null}

      <dl className="grid divide-y overflow-hidden rounded-lg border bg-card sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 xl:divide-x">
        <SummaryCell
          label="Public alias"
          value={current.publicModelAlias}
          mono
        />
        <SummaryCell
          label="Strategy"
          value={routingModeLabel(current)}
          className="sm:border-l xl:border-l-0"
        />
        <SummaryCell
          label="Data boundary"
          value={<DataBoundaryLabel domain={current.complianceDomain} />}
          className="sm:border-t xl:border-t-0"
        />
        <SummaryCell
          label="Active consumers"
          value={`${current.consumers} ${current.consumers === 1 ? "Instance" : "Instances"}`}
          tabular
          className="sm:border-l sm:border-t xl:border-l-0 xl:border-t-0"
        />
      </dl>

      <Tabs
        value={tab}
        onValueChange={(value) => setTab(value as Tab)}
        className="space-y-5"
      >
        <div className="border-b">
          <TabsList variant="line" aria-label="Routing sections">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="consumers">
              Consumers
              {current.consumers > 0 ? (
                <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[11px] tabular-nums text-muted-foreground">
                  {current.consumers}
                </span>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="audit">Audit</TabsTrigger>
            <TabsTrigger value="settings">Settings</TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="overview" className="mt-0">
          <OverviewTab
            routing={current}
            modelById={modelById}
            {...(gateway?.name ? { gatewayName: gateway.name } : {})}
          />
        </TabsContent>
        <TabsContent value="consumers" className="mt-0">
          <ConsumersTab routingId={current.id} />
        </TabsContent>
        <TabsContent value="audit" className="mt-0">
          <AuditTab routingId={current.id} />
        </TabsContent>
        <TabsContent value="settings" className="mt-0">
          <SettingsTab
            routing={current}
            onDelete={() => {
              remove.reset();
              setDeleteOpen(true);
            }}
          />
        </TabsContent>
      </Tabs>

      <DeleteModelRoutingSheet
        consumers={current.consumers}
        deleting={remove.isPending}
        {...(remove.error?.message ? { error: remove.error.message } : {})}
        onConfirm={() => remove.mutate()}
        onOpenChange={setDeleteOpen}
        onViewConsumers={() => setTab("consumers")}
        open={deleteOpen}
        routingName={current.name}
      />
    </div>
  );
}

function SummaryCell({
  className,
  label,
  mono = false,
  tabular = false,
  value,
}: {
  className?: string;
  label: string;
  mono?: boolean;
  tabular?: boolean;
  value: ReactNode;
}) {
  return (
    <div className={cn("min-w-0 px-5 py-4", className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-1 truncate text-sm font-medium text-foreground",
          mono && "font-mono text-[13px]",
          tabular && "tabular-nums",
        )}
        title={typeof value === "string" ? value : undefined}
      >
        {value}
      </dd>
    </div>
  );
}

function OverviewTab({
  gatewayName,
  modelById,
  routing,
}: {
  gatewayName?: string;
  modelById: Map<string, ModelDeployment>;
  routing: ModelRouting;
}) {
  const { formatDateTime: formatPlatformDateTime } = usePlatformFormatting();
  const capabilities = [
    ["Automatic model selection", routing.capabilities.automaticRouting],
    ["Provider failover", routing.capabilities.failover],
    ["Context fallback", routing.capabilities.contextWindowFallback],
    ["Content policy fallback", routing.capabilities.contentPolicyFallback],
    ["Retries", routing.capabilities.retries],
    ["Request audit", routing.capabilities.requestAudit],
  ] as const;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,1fr)]">
      <div className="min-w-0 space-y-6">
        <Card variant="data">
          <CardHeader className="border-b">
            <CardTitle>Routing policy</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <RoutingPolicyRows routing={routing} modelById={modelById} />
          </CardContent>
        </Card>

        <Card variant="data">
          <CardHeader className="border-b">
            <CardTitle>Gateway capabilities</CardTitle>
          </CardHeader>
          <CardContent className="grid divide-y p-0 sm:grid-cols-2 sm:divide-y-0">
            {capabilities.map(([label, state], index) => {
              const enabled = state === "ENABLED";
              return (
                <div
                  key={label}
                  className={cn(
                    "flex items-center justify-between gap-3 px-5 py-3 text-xs",
                    index >= 2 && "sm:border-t",
                    index % 2 === 1 && "sm:border-l",
                  )}
                >
                  <span className="font-medium text-foreground">{label}</span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 whitespace-nowrap font-medium",
                      enabled
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-muted-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "size-1.5 rounded-full",
                        enabled ? "bg-emerald-500" : "bg-muted-foreground/40",
                      )}
                    />
                    {enabled ? "Enabled" : state === "DISABLED" ? "Disabled" : "Not reported"}
                  </span>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <div className="min-w-0 space-y-6">
        <Card variant="data">
          <CardHeader className="border-b">
            <CardTitle>Readiness checks</CardTitle>
          </CardHeader>
          <CardContent className="divide-y p-0">
            {routing.conditions.length ? (
              routing.conditions.map((condition) => (
                <div
                  key={condition.type}
                  className="flex items-start gap-3 px-5 py-3.5"
                >
                  <span
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      condition.status === "PASS"
                        ? "bg-emerald-500"
                        : condition.status === "UNKNOWN"
                          ? "bg-amber-500"
                          : "bg-destructive",
                    )}
                  />
                  <div className="min-w-0">
                    <strong className="block text-xs font-medium text-foreground">
                      {conditionLabel(condition.type)}
                    </strong>
                    <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                      {condition.reason}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <p className="px-5 py-6 text-xs text-muted-foreground">
                Refresh routing to run readiness checks.
              </p>
            )}
          </CardContent>
        </Card>

        <Card variant="data">
          <CardHeader className="border-b">
            <CardTitle>Sync & access</CardTitle>
          </CardHeader>
          <CardContent className="divide-y p-0">
            <DetailRow label="Gateway" value={gatewayName ?? "Managed LiteLLM"} />
            <DetailRow label="Access isolation" value="Virtual Key per Instance" />
            <DetailRow
              label="Last synchronized"
              value={
                routing.lastSynchronizedAt
                  ? formatPlatformDateTime(routing.lastSynchronizedAt)
                  : "Never"
              }
            />
            <DetailRow
              label="LiteLLM version"
              value={routing.liteLLMVersion ?? "Not reported"}
              mono={Boolean(routing.liteLLMVersion)}
            />
            <DetailRow
              label="Policy version"
              value={`v${routing.routingPolicy.version}`}
              mono
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function RoutingPolicyRows({
  modelById,
  routing,
}: {
  modelById: Map<string, ModelDeployment>;
  routing: ModelRouting;
}) {
  const policy = routing.routingPolicy;
  const fallbackIds = policy.fallbackModelDeploymentIds;

  return (
    <dl className="divide-y">
      {policy.mode === "SINGLE" ? (
        <PolicyRow
          label="Primary model"
          value={<ModelBadge id={policy.modelDeploymentId} modelById={modelById} />}
        />
      ) : policy.mode === "COMPLEXITY" ? (
        <>
          <PolicyRow
            label="SIMPLE / MEDIUM"
            value={<ModelBadge id={policy.simpleModelDeploymentId} modelById={modelById} />}
          />
          <PolicyRow
            label="COMPLEX / REASONING"
            value={<ModelBadge id={policy.complexModelDeploymentId} modelById={modelById} />}
          />
        </>
      ) : (
        <>
          <PolicyRow
            label="Default model"
            value={<ModelBadge id={policy.defaultModelDeploymentId} modelById={modelById} />}
          />
          <PolicyRow
            label="Embedding model"
            value={<ModelBadge id={policy.embeddingModelDeploymentId} modelById={modelById} />}
          />
          {policy.routes.map((route) => (
            <PolicyRow
              key={route.intent}
              label={`Intent · ${route.intent}`}
              value={(
                <div className="flex flex-wrap items-center gap-2">
                  <ModelBadge id={route.modelDeploymentId} modelById={modelById} />
                  <span className="text-xs text-muted-foreground">
                    · {route.utterances.length} examples
                  </span>
                </div>
              )}
            />
          ))}
        </>
      )}

      <PolicyRow
        label="Fallback chain"
        value={
          fallbackIds.length ? (
            <div className="flex flex-wrap items-center gap-2">
              {fallbackIds.map((id, index) => (
                <span key={id} className="inline-flex items-center gap-2">
                  {index > 0 ? <span className="text-muted-foreground">→</span> : null}
                  <ModelBadge id={id} modelById={modelById} />
                </span>
              ))}
            </div>
          ) : (
            <span className="text-muted-foreground">None</span>
          )
        }
      />
      <PolicyRow
        label="Retries before failover"
        value={<span className="tabular-nums">{policy.retries}</span>}
      />
    </dl>
  );
}

function ModelBadge({
  id,
  modelById,
}: {
  id: string;
  modelById: Map<string, ModelDeployment>;
}) {
  const model = modelById.get(id);
  if (!model) {
    return <code className="font-mono text-xs text-foreground">{id}</code>;
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <ProviderIcon
        presetId={model.providerPresetId}
        className="size-6 shrink-0 [&_img]:size-4"
      />
      <span className="min-w-0">
        <strong className="font-medium text-foreground">{model.displayName}</strong>
        <span className="ml-1.5 text-xs text-muted-foreground">
          {model.providerName}
        </span>
      </span>
    </span>
  );
}

function PolicyRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="grid gap-1.5 px-5 py-3.5 text-sm sm:grid-cols-[12rem_minmax(0,1fr)] sm:items-center sm:gap-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{value}</dd>
    </div>
  );
}

function DetailRow({
  label,
  mono = false,
  value,
}: {
  label: string;
  mono?: boolean;
  value: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-3 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <strong
        className={cn(
          "truncate text-right font-medium text-foreground",
          mono && "font-mono",
        )}
      >
        {value}
      </strong>
    </div>
  );
}

function ConsumersTab({ routingId }: { routingId: string }) {
  const { formatDateTime: formatPlatformDateTime } = usePlatformFormatting();
  const scope = useProjectQueryScope();
  const query = useQuery({
    queryKey: scope.key("model-routing-consumers", routingId),
    queryFn: () => api.listModelRoutingConsumers(routingId),
  });

  return (
    <Card variant="data">
      <CardHeader className="border-b">
        <CardTitle>Active Instances</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {query.isPending ? (
          <div className="flex min-h-36 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Spinner />
            Loading consumers…
          </div>
        ) : query.data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b bg-muted/25 text-xs text-muted-foreground">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Instance</th>
                  <th className="px-4 py-2.5 font-medium">Virtual Key fingerprint</th>
                  <th className="px-5 py-2.5 text-right font-medium">Attached</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {query.data.map((binding) => (
                  <tr key={binding.id} className="hover:bg-muted/[0.15]">
                    <td className="px-5 py-3 font-medium text-foreground">
                      {binding.agentId}
                    </td>
                    <td className="px-4 py-3 font-mono text-muted-foreground">
                      {binding.keyFingerprint}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">
                      {formatPlatformDateTime(binding.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex min-h-40 flex-col items-center justify-center px-6 py-10 text-center">
            <Boxes className="size-5 text-muted-foreground" />
            <p className="mt-2.5 text-sm font-medium">No active consumers</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Instances bound to this routing appear here with their Virtual Key fingerprint.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function AuditTab({ routingId }: { routingId: string }) {
  const { formatDateTime: formatPlatformDateTime } = usePlatformFormatting();
  const scope = useProjectQueryScope();
  const query = useQuery({
    queryKey: scope.key("model-routing-audit", routingId),
    queryFn: () => api.listModelRoutingAudit(routingId),
  });

  return (
    <Card variant="data">
      <CardHeader className="border-b">
        <CardTitle>Control-plane audit</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {query.isPending ? (
          <div className="flex min-h-36 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Spinner />
            Loading audit events…
          </div>
        ) : query.data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="border-b bg-muted/25 text-xs text-muted-foreground">
                <tr>
                  <th className="w-44 px-5 py-2.5 font-medium">Time</th>
                  <th className="px-4 py-2.5 font-medium">Event</th>
                  <th className="w-28 px-5 py-2.5 text-right font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y text-xs">
                {query.data.map((event) => (
                  <tr key={event.eventId} className="hover:bg-muted/[0.15]">
                    <td className="px-5 py-3 align-top tabular-nums text-muted-foreground">
                      {formatPlatformDateTime(event.timestamp)}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <strong className="block font-medium text-foreground">
                        {event.type}
                      </strong>
                      {event.reason ? (
                        <span className="mt-0.5 block text-muted-foreground">
                          {event.reason}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 align-top text-right font-medium">
                      <span
                        className={
                          event.result === "SUCCESS"
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-destructive"
                        }
                      >
                        {event.result}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex min-h-40 flex-col items-center justify-center px-6 py-10 text-center">
            <FileClock className="size-5 text-muted-foreground" />
            <p className="mt-2.5 text-sm font-medium">No audit events</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SettingsTab({
  onDelete,
  routing,
}: {
  onDelete: () => void;
  routing: ModelRouting;
}) {
  const queryClient = useQueryClient();
  const scope = useProjectQueryScope();
  const [name, setName] = useState(routing.name);
  const [description, setDescription] = useState(routing.description);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setName(routing.name);
    setDescription(routing.description);
  }, [routing]);

  const update = useMutation({
    mutationFn: (input: Parameters<typeof api.updateModelRouting>[1]) =>
      api.updateModelRouting(routing.id, input),
    onSuccess: async () => {
      setSaved(true);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: scope.key("model-routing", routing.id) }),
        queryClient.invalidateQueries({ queryKey: scope.key("model-routings") }),
      ]);
    },
  });

  const dirty =
    name.trim() !== routing.name || description.trim() !== routing.description;
  const suspended = routing.status === "SUSPENDED";

  return (
    <div className="max-w-3xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Identity</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="routing-name">Name</Label>
            <Input
              id="routing-name"
              value={name}
              onChange={(event) => {
                setSaved(false);
                setName(event.target.value);
              }}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="routing-description">Description</Label>
            <Textarea
              id="routing-description"
              rows={3}
              value={description}
              onChange={(event) => {
                setSaved(false);
                setDescription(event.target.value);
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button
              variant="edit"
              disabled={!dirty || name.trim().length < 2 || update.isPending}
              onClick={() => update.mutate({ name: name.trim(), description: description.trim() })}
            >
              {update.isPending ? <Spinner /> : <Check />}
              Save changes
            </Button>
            {saved && !dirty ? (
              <span className="text-xs text-emerald-700 dark:text-emerald-400">
                Saved
              </span>
            ) : null}
          </div>
          {update.error ? (
            <p role="alert" className="text-sm text-destructive">
              {update.error.message}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card variant="data" className="border-destructive/30">
        <CardHeader className="border-b">
          <CardTitle>Lifecycle & danger zone</CardTitle>
        </CardHeader>
        <CardContent className="divide-y p-0">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="min-w-0">
              <strong className="block text-sm font-medium">
                {suspended ? "Resume routing" : "Suspend routing"}
              </strong>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {routing.isDefault
                  ? "Choose another Project default before suspending."
                  : suspended
                    ? "Allow new Instances to bind this routing again."
                    : "Block new Instance bindings while preserving audit history."}
              </p>
            </div>
            <Button
              variant="outline"
              disabled={routing.isDefault || update.isPending}
              onClick={() => update.mutate({ suspended: !suspended })}
            >
              {suspended ? <PlayCircle /> : <PauseCircle />}
              {suspended ? "Resume" : "Suspend"}
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="min-w-0">
              <strong className="block text-sm font-medium text-destructive">
                Delete routing
              </strong>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {routing.isDefault
                  ? "Choose another Project default before deleting."
                  : routing.consumers > 0
                    ? `Reassign ${routing.consumers} active ${routing.consumers === 1 ? "Instance" : "Instances"} first.`
                    : "Remove this routing permanently while keeping registered models."}
              </p>
            </div>
            <Button
              variant="destructive"
              disabled={routing.isDefault}
              onClick={onDelete}
            >
              <Trash2 />
              Delete
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function conditionLabel(type: ModelRouting["conditions"][number]["type"]) {
  return type === "BINDING"
    ? "Routing binding"
    : type === "GATEWAY"
      ? "Gateway health"
      : type === "COMPLIANCE"
        ? "Compliance boundary"
        : "Capabilities";
}

function routingModeLabel(routing: ModelRouting) {
  return routing.routingPolicy.mode === "SINGLE"
    ? "Fixed model"
    : routing.routingPolicy.mode === "COMPLEXITY"
      ? "By complexity"
      : "By intent";
}
