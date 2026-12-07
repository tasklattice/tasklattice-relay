import { PageHeader } from "@/components/layout/page-header";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  type ModelCapability,
  type DepartmentInferenceResourceAssignmentView,
  type ModelDeployment,
  type ModelRemovalDependencyKind,
  type ModelRouting,
  type ModelType,
  type ProviderAccount,
} from "@tali/contracts";
import {
  AudioLines,
  BrainCircuit,
  Building2,
  Check,
  CircleAlert,
  Database,
  Ellipsis,
  FileScan,
  Info,
  LockKeyhole,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Workflow,
} from "lucide-react";
import { CreateModelRoutingSheet } from "@/components/providers/create-model-routing-sheet";
import { DeleteModelRoutingSheet } from "@/components/providers/delete-model-routing-sheet";
import { GatewaySyncStatus } from "@/components/providers/gateway-sync-status";
import {
  InferenceManagementProvider,
  useInferenceManagement,
} from "@/components/providers/inference-management-context";
import { ProviderIcon } from "@/components/providers/provider-icon";
import { ProviderManagement } from "@/components/providers/provider-management";
import { RegisterModelsDrawer } from "@/components/providers/register-models-drawer";
import { DataBoundaryLabel } from "@/components/shared/data-boundary-label";
import { DeleteEntitySheet } from "@/components/shared/delete-entity-sheet";
import { EntitySheet } from "@/components/shared/entity-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api, departmentInferenceApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { Project } from "@/types/project";

type ModelTypeFilter = "all" | ModelType;
type ManagementView = "providers" | "models" | "routing";

const modelTypeLabels: Record<ModelType, string> = {
  llm: "Text generation",
  "text-embedding": "Embedding",
  "speech-to-text": "Speech to text",
};

const modelRemovalDependencyLabels: Record<ModelRemovalDependencyKind, string> = {
  DURABLE_MEMORY: "Durable Memory",
  INSTANCE: "Instance",
  MODEL_ROUTING: "Model Routing",
  PROJECT: "Project",
  VECTOR_DATABASE: "Vector Database",
};

function modelRemovalDependencyLabel(
  kind: ModelRemovalDependencyKind,
): string {
  return modelRemovalDependencyLabels[kind] ?? kind;
}

const capabilityLabels: Record<ModelCapability, string> = {
  reasoning: "Reasoning",
  vision: "Vision",
  ocr: "OCR",
  "document-understanding": "Documents",
  "tool-calling": "Tools",
  "structured-output": "Structured output",
  code: "Code",
  multilingual: "Multilingual",
};

export function ProjectModelRoutingsSettings(props: {
  onViewChange: (view: ManagementView) => void;
  project: Project;
  view: ManagementView;
}) {
  const scope = useProjectQueryScope();
  return (
    <InferenceManagementProvider
      value={{ client: api, key: scope.key, scopeLabel: "Project" }}
    >
      <ModelRoutingsSettingsContent {...props} />
    </InferenceManagementProvider>
  );
}

export function DepartmentModelRoutingsSettings({
  departmentId,
  onViewChange,
  view,
}: {
  departmentId: string;
  onViewChange: (view: ManagementView) => void;
  view: ManagementView;
}) {
  const client = useMemo(
    () => departmentInferenceApi(departmentId),
    [departmentId],
  );
  const key = useMemo(
    () => (...parts: string[]) => ["department", departmentId, ...parts] as const,
    [departmentId],
  );
  return (
    <InferenceManagementProvider
      value={{ client, key, scopeLabel: "Department" }}
    >
      <ModelRoutingsSettingsContent
        departmentId={departmentId}
        onViewChange={onViewChange}
        view={view}
      />
    </InferenceManagementProvider>
  );
}

function ModelRoutingsSettingsContent({
  departmentId,
  onViewChange,
  project,
  view,
}: {
  departmentId?: string;
  onViewChange: (view: ManagementView) => void;
  project?: Project;
  view: ManagementView;
}) {
  const { client, key, scopeLabel } = useInferenceManagement();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [createOpen, setCreateOpen] = useState(false);
  const [registerOpen, setRegisterOpen] = useState(false);
  const [registerAccount, setRegisterAccount] = useState<ProviderAccount>();
  const [removingModel, setRemovingModel] = useState<ModelDeployment>();
  const [removingRouting, setRemovingRouting] = useState<ModelRouting>();
  const [routingSearch, setRoutingSearch] = useState("");
  const [registrationMode, setRegistrationMode] =
    useState<"existing" | "new">("existing");
  const [registrationIntent, setRegistrationIntent] =
    useState<"add-provider" | "register-models">("register-models");
  const [successMessage, setSuccessMessage] = useState("");
  const [inheritanceOpen, setInheritanceOpen] = useState(false);
  const [editingRouting, setEditingRouting] = useState<ModelRouting>();
  const [assigningResource, setAssigningResource] = useState<
    ModelDeployment | ModelRouting
  >();
  const [modelSearch, setModelSearch] = useState("");
  const [modelType, setModelType] = useState<ModelTypeFilter>("all");
  const capabilities = new Set(project?.effectiveCapabilities ?? []);
  const departmentManaged = scopeLabel === "Department";
  const canConfigureProvider =
    departmentManaged || (
      capabilities.has("CAP_PROVIDER_CREATE")
      && capabilities.has("CAP_PROVIDER_DISCOVER")
    );
  const canRegisterModels =
    departmentManaged || (
      capabilities.has("CAP_MODEL_CREATE")
      && capabilities.has("CAP_PROVIDER_DISCOVER")
    );
  const canValidateProvider =
    departmentManaged || capabilities.has("CAP_PROVIDER_VALIDATE");
  const canDeleteProvider =
    departmentManaged || capabilities.has("CAP_PROVIDER_DELETE");
  const canDeleteModels = departmentManaged || capabilities.has("CAP_MODEL_DELETE");
  const canCreateRouting = departmentManaged || capabilities.has("CAP_MODEL_ROUTING_CREATE");
  const canUpdateRouting = departmentManaged || capabilities.has("CAP_MODEL_ROUTING_UPDATE");
  const canReconcileRouting = departmentManaged || capabilities.has("CAP_MODEL_ROUTING_RECONCILE");
  const canDeleteRouting = departmentManaged || capabilities.has("CAP_MODEL_ROUTING_DELETE");
  const routings = useQuery({
    queryKey: key("model-routings"),
    queryFn: client.listModelRoutings,
  });
  const deployments = useQuery({
    queryKey: key("model-deployments"),
    queryFn: client.listModelDeployments,
  });
  const accounts = useQuery({
    queryKey: key("provider-accounts"),
    queryFn: client.listProviderAccounts,
  });
  const modelRemovalImpact = useQuery({
    queryKey: key("model-removal-impact", removingModel?.id ?? "none"),
    queryFn: () => client.getModelRemovalImpact(removingModel!.id),
    enabled: Boolean(removingModel),
  });
  const setDefault = useMutation({
    mutationFn: (routing: ModelRouting) =>
      client.updateModelRouting(routing.id, { isDefault: true }),
    onSuccess: async (routing) => {
      setSuccessMessage(`${routing.name} is now the ${scopeLabel} default.`);
      await queryClient.invalidateQueries({
        queryKey: key("model-routings"),
      });
    },
  });
  const refresh = useMutation({
    mutationFn: client.refreshModelRouting,
    onSuccess: async () =>
      queryClient.invalidateQueries({
        queryKey: key("model-routings"),
      }),
  });
  const removeRouting = useMutation({
    mutationFn: (routing: ModelRouting) => client.deleteModelRouting(routing.id),
    onSuccess: async (_result, routing) => {
      setRemovingRouting(undefined);
      setSuccessMessage(`Deleted ${routing.name}.`);
      await queryClient.invalidateQueries({
        queryKey: key("model-routings"),
      });
    },
  });
  const removeModel = useMutation({
    mutationFn: (model: ModelDeployment) =>
      client.deleteModelDeployment(model.id),
    onSuccess: async () => {
      setRemovingModel(undefined);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: key("model-deployments"),
        }),
        queryClient.invalidateQueries({
          queryKey: key("provider-accounts"),
        }),
      ]);
    },
  });
  const routingItems = routings.data ?? [];
  const models = deployments.data ?? [];
  const providerAccounts = accounts.data ?? [];
  const defaultRouting = routingItems.find((routing) => routing.isDefault);
  const readyChatModels = models.filter(
    (model) => model.status === "VALIDATED" && model.modelType === "llm",
  );
  const visibleModels = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    return models.filter((model) => {
      return (
        (modelType === "all" || model.modelType === modelType)
        && (
          !query
          || [
            model.displayName,
            model.modelId,
            model.providerName,
            modelTypeLabels[model.modelType],
            ...(model.capabilities ?? []).map(
              (capability) => capabilityLabels[capability],
            ),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query)
        )
      );
    });
  }, [modelSearch, modelType, models]);
  const modelById = useMemo(
    () => new Map(models.map((model) => [model.id, model])),
    [models],
  );
  const visibleRoutings = useMemo(() => {
    const query = routingSearch.trim().toLowerCase();
    if (!query) return routingItems;
    return routingItems.filter((routing) => {
      const target = routingSummary(routing, modelById);
      return [
        routing.name,
        routing.publicModelAlias,
        routing.description,
        target.label,
        target.targetText,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [modelById, routingItems, routingSearch]);
  const modelUsage = useMemo(
    () =>
      new Map(
        models.map((model) => [
          model.id,
          routingItems.filter((routing) =>
            deploymentIds(routing).has(model.id),
          ).length,
        ]),
      ),
    [models, routingItems],
  );
  const openModelRegistration = (account?: ProviderAccount) => {
    setRegistrationIntent("register-models");
    setRegisterAccount(account);
    setRegistrationMode(
      account || providerAccounts.length ? "existing" : "new",
    );
    setRegisterOpen(true);
  };
  const openProviderRegistration = () => {
    setRegistrationIntent("add-provider");
    setRegisterAccount(undefined);
    setRegistrationMode("new");
    setRegisterOpen(true);
  };
  const canOpenModelRegistration = canRegisterModels
    && (providerAccounts.length > 0 || canConfigureProvider);

  return (
    <div>
      {view === "providers" ? (
        <ProviderManagement
          accounts={providerAccounts}
          canAdd={canConfigureProvider && canRegisterModels}
          canDelete={canDeleteProvider}
          canRegisterModels={canRegisterModels}
          canValidate={canValidateProvider}
          error={(accounts.error ?? deployments.error)?.message}
          loading={accounts.isPending || deployments.isPending}
          models={models}
          onAddProvider={openProviderRegistration}
          onRegisterModels={openModelRegistration}
          onRetry={() => {
            void accounts.refetch();
            void deployments.refetch();
          }}
        />
      ) : view === "models" ? (
        <div className="divide-y">
          <section aria-label="Models">
            <div className="pb-6">
              <PageHeader
                title="Models"
                badge={<Badge variant="outline">{models.filter((model) => model.status === "VALIDATED").length} ready</Badge>}
                actions={canOpenModelRegistration || project ? (
                  <div className="flex flex-wrap gap-2">
                    {project ? (
                      <Button variant="outline" onClick={() => setInheritanceOpen(true)}>
                        <Building2 />Department models
                      </Button>
                    ) : null}
                    {canOpenModelRegistration ? (
                      <Button variant="create" onClick={() => openModelRegistration()}>
                        <Plus />Register models
                      </Button>
                    ) : null}
                  </div>
                ) : undefined}
              />
            </div>
            {models.length ? (
              <div className="flex flex-wrap gap-3 border-t px-5 py-4">
                <div className="relative sm:w-64">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    aria-label="Search registered models"
                    placeholder="Search models…"
                    value={modelSearch}
                    onChange={(event) => setModelSearch(event.target.value)}
                  />
                </div>
                <Select value={modelType} onValueChange={(value) => setModelType(value as ModelTypeFilter)}>
                  <SelectTrigger className="w-full sm:w-44" aria-label="Filter by model type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All model types</SelectItem>
                    <SelectItem value="llm">Text generation</SelectItem>
                    <SelectItem value="text-embedding">Embedding</SelectItem>
                    <SelectItem value="speech-to-text">Speech to text</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {removeModel.error ? (
              <p
                role="alert"
                className="border-y border-destructive/20 bg-destructive/5 px-5 py-3 text-sm text-destructive"
              >
                {removeModel.error.message}
              </p>
            ) : null}
            {deployments.isPending || accounts.isPending ? (
              <LoadingState label="Loading registered models…" />
            ) : deployments.error || accounts.error ? (
              <ErrorState
                message={(deployments.error ?? accounts.error)!.message}
                onRetry={() => {
                  void deployments.refetch();
                  void accounts.refetch();
                }}
              />
            ) : models.length ? (
              <ModelTable
                canDelete={canDeleteModels}
                models={visibleModels}
                total={models.length}
                usage={modelUsage}
                {...(departmentManaged ? { onAssign: setAssigningResource } : {})}
                {...(removeModel.isPending && removeModel.variables
                  ? { removingId: removeModel.variables.id }
                  : {})}
                onRemove={(model) => {
                  removeModel.reset();
                  setRemovingModel(model);
                }}
              />
            ) : (
              <EmptyState
                icon={<Database className="size-4" />}
                title="No models registered"
                description={
                  providerAccounts.length
                    ? "Register models from a Provider before configuring routing."
                    : "Register models to choose a Provider and select models from its catalog."
                }
                action={null}
              />
            )}
          </section>
        </div>
      ) : (
        <section aria-label="Routing" className="space-y-4">
          <PageHeader
            title="Routing"
            badge={<Badge variant="outline">{routingItems.length}</Badge>}
            actions={(
              <div className="flex flex-wrap gap-2">
                {project ? (
                  <Button variant="outline" onClick={() => setInheritanceOpen(true)}>
                    <Building2 />Department routing
                  </Button>
                ) : null}
                {canCreateRouting ? (
                  readyChatModels.length ? (
                    <Button variant="create" onClick={() => setCreateOpen(true)}>
                      <Plus />Create Routing
                    </Button>
                  ) : (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span tabIndex={0} className="inline-flex">
                          <Button variant="create" disabled>
                            <Plus />Create Routing
                          </Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>
                        Register or inherit a validated text generation model first.
                      </TooltipContent>
                    </Tooltip>
                  )
                ) : null}
              </div>
            )}
          />

          {routings.isPending ? (
            <div className="overflow-hidden rounded-lg border bg-card">
              <LoadingState label="Loading routing…" />
            </div>
          ) : routings.error ? (
            <div className="overflow-hidden rounded-lg border bg-card">
              <ErrorState
                message={routings.error.message}
                onRetry={() => void routings.refetch()}
              />
            </div>
          ) : routingItems.length ? (
            <div className="space-y-3">
              {!defaultRouting ? (
                <div
                  role="alert"
                  className="flex gap-3 rounded-lg border border-amber-500/25 bg-amber-500/5 px-4 py-3 text-sm"
                >
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
                  <span>
                    <strong className="block">No default routing</strong>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      New Instances cannot receive model access until a synchronized routing is set as default.
                    </span>
                  </span>
                </div>
              ) : null}
              {successMessage ? (
                <p
                  role="status"
                  className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-4 py-2.5 text-sm text-emerald-800 dark:text-emerald-300"
                >
                  {successMessage}
                </p>
              ) : null}
              {setDefault.error || refresh.error ? (
                <p
                  role="alert"
                  className="rounded-lg border border-destructive/25 bg-destructive/5 px-4 py-2.5 text-sm text-destructive"
                >
                  {(setDefault.error ?? refresh.error)?.message}
                </p>
              ) : null}
              {routingItems.length > 4 ? (
                <div className="relative sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    aria-label="Search routings"
                    placeholder="Search routings or models…"
                    value={routingSearch}
                    onChange={(event) => setRoutingSearch(event.target.value)}
                  />
                </div>
              ) : null}
              <RoutingTable
                canDelete={canDeleteRouting}
                canReconcile={canReconcileRouting}
                canUpdate={canUpdateRouting}
                modelById={modelById}
                routings={visibleRoutings}
                total={routingItems.length}
                {...(refresh.isPending && refresh.variables
                  ? { refreshingId: refresh.variables }
                  : {})}
                {...(setDefault.isPending && setDefault.variables?.id
                  ? { selectingId: setDefault.variables.id }
                  : {})}
                onDelete={(routing) => {
                  removeRouting.reset();
                  setRemovingRouting(routing);
                }}
                onRefresh={(routing) => {
                  refresh.reset();
                  setSuccessMessage("");
                  refresh.mutate(routing.id);
                }}
                onSelectDefault={(routing) => {
                  setDefault.reset();
                  setSuccessMessage("");
                  setDefault.mutate(routing);
                }}
                {...(departmentManaged
                  ? { onConfigure: setEditingRouting }
                  : {})}
                {...(departmentManaged ? { onAssign: setAssigningResource } : {})}
                scopeLabel={scopeLabel}
                {...(project ? { projectId: project.id } : {})}
              />
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border bg-card">
              <EmptyState
                icon={<Workflow className="size-4" />}
                title="No routing configured"
                description={
                  readyChatModels.length
                    ? "Create a fixed, complexity-aware, or semantic routing policy from registered models."
                    : "Register a validated text generation model before configuring routing."
                }
                action={
                  canCreateRouting ? (
                    <Button
                      className="mt-4 h-11"
                      onClick={() => {
                        if (readyChatModels.length) {
                          setCreateOpen(true);
                        } else {
                          onViewChange("models");
                        }
                      }}
                    >
                      <Plus />
                      {readyChatModels.length
                        ? "Create first routing"
                        : "View Models"}
                    </Button>
                  ) : null
                }
              />
            </div>
          )}
        </section>
      )}

      <CreateModelRoutingSheet
        open={createOpen}
        onOpenChange={setCreateOpen}
        availableModels={models}
        defaultIsDefault={!defaultRouting}
        modelsLoading={deployments.isPending}
        {...(deployments.error?.message
          ? { modelsError: deployments.error.message }
          : {})}
        onRegisterModels={() => {
          setCreateOpen(false);
          onViewChange("models");
          openModelRegistration();
        }}
      />
      {removingModel ? (
        <DeleteEntitySheet
          open
          onOpenChange={(open) => {
            if (!open) setRemovingModel(undefined);
          }}
          title="Delete registered model"
          description={<>Remove <strong>{removingModel.displayName}</strong> from this {scopeLabel}.</>}
          entityName={removingModel.displayName}
          blocked={
            modelRemovalImpact.isPending
            || modelRemovalImpact.isError
            || Boolean(modelRemovalImpact.data?.blocking)
          }
          {...(modelRemovalImpact.isPending
            ? { eyebrow: "Checking dependencies" }
            : modelRemovalImpact.isError
              ? { eyebrow: "Dependency check failed" }
              : modelRemovalImpact.data?.blocking
                ? { eyebrow: "Deletion blocked" }
                : {})}
          {...(modelRemovalImpact.isError
            ? {
                blockedAction: () => void modelRemovalImpact.refetch(),
                blockedActionLabel: "Retry dependency check",
              }
            : {})}
          confirmLabel="Delete model"
          deleting={removeModel.isPending}
          onConfirm={() => removeModel.mutate(removingModel)}
          {...(removeModel.error instanceof Error ? { error: removeModel.error.message } : {})}
          impactDescription="The registered model disappears from this scope and its LiteLLM registration is permanently removed. Dependency checks run again when deletion is confirmed."
        >
          {modelRemovalImpact.isPending ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner /> Checking Instances, Routings, Durable Memories, and Vector Databases…
            </p>
          ) : null}
          {modelRemovalImpact.isError ? (
            <p role="alert" className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {modelRemovalImpact.error.message}
            </p>
          ) : null}
          {modelRemovalImpact.data?.blocking ? (
            <div className="space-y-3">
              <p className="flex gap-2 border-l-2 border-amber-500 bg-amber-500/5 px-3 py-2 text-sm">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
                Reconfigure or migrate these dependencies before removing the model.
              </p>
              <div className="divide-y border">
                {modelRemovalImpact.data.dependencies.map((dependency) => (
                  <div key={`${dependency.kind}:${dependency.id}`} className="flex min-h-12 items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate font-medium">{dependency.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {modelRemovalDependencyLabel(dependency.kind)}{dependency.direct ? " · Direct" : ""}
                    </span>
                  </div>
                ))}
              </div>
              {removingModel.modelType === "text-embedding" ? (
                <p className="text-xs leading-5 text-muted-foreground">
                  Validated replacement Embedding models remaining: {modelRemovalImpact.data.remainingValidatedEmbeddingModels}
                </p>
              ) : null}
            </div>
          ) : null}
        </DeleteEntitySheet>
      ) : null}
      <RegisterModelsDrawer
        registeredModels={models}
        canConfigureProvider={canConfigureProvider}
        accounts={providerAccounts}
        initialAccount={registerAccount}
        initialMode={registrationMode}
        intent={registrationIntent}
        open={registerOpen}
        onOpenChange={setRegisterOpen}
      />
      {project && view !== "providers" ? (
        <DepartmentInheritanceSheet
          canAdd={view === "models" ? canRegisterModels : canCreateRouting}
          canRemove={view === "models" ? canDeleteModels : canDeleteRouting}
          open={inheritanceOpen}
          onOpenChange={setInheritanceOpen}
          view={view}
        />
      ) : null}
      {editingRouting ? (
        <DepartmentRoutingConfigurationSheet
          open
          routing={editingRouting}
          onOpenChange={(open) => {
            if (!open) setEditingRouting(undefined);
          }}
        />
      ) : null}
      {departmentId && assigningResource ? (
        <DepartmentResourceAssignmentSheet
          departmentId={departmentId}
          open
          resource={assigningResource}
          onOpenChange={(open) => {
            if (!open) setAssigningResource(undefined);
          }}
        />
      ) : null}
      {removingRouting ? (
        <DeleteModelRoutingSheet
          consumers={removingRouting.consumers}
          deleting={removeRouting.isPending}
          {...(removeRouting.error instanceof Error
            ? { error: removeRouting.error.message }
            : {})}
          onConfirm={() => removeRouting.mutate(removingRouting)}
          onOpenChange={(open) => {
            if (!open) setRemovingRouting(undefined);
          }}
          onViewConsumers={() => {
            const targetId = removingRouting.id;
            setRemovingRouting(undefined);
            if (project) {
              void navigate({
                to: "/$projectId/setting/model-routings/$routingId",
                params: { projectId: project.id, routingId: targetId },
              });
            }
          }}
          open
          routingName={removingRouting.name}
        />
      ) : null}
    </div>
  );
}

function DepartmentRoutingConfigurationSheet({
  onOpenChange,
  open,
  routing,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  routing: ModelRouting;
}) {
  const { client, key } = useInferenceManagement();
  const queryClient = useQueryClient();
  const [name, setName] = useState(routing.name);
  const [description, setDescription] = useState(routing.description);
  const [deleteOpen, setDeleteOpen] = useState(false);
  useEffect(() => {
    setName(routing.name);
    setDescription(routing.description);
  }, [routing]);
  const invalidate = async () => {
    await queryClient.invalidateQueries({ queryKey: key("model-routings") });
  };
  const update = useMutation({
    mutationFn: () => client.updateModelRouting(routing.id, { name, description }),
    onSuccess: async () => {
      await invalidate();
      onOpenChange(false);
    },
  });
  const refresh = useMutation({
    mutationFn: () => client.refreshModelRouting(routing.id),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: () => client.deleteModelRouting(routing.id),
    onSuccess: async () => {
      await invalidate();
      setDeleteOpen(false);
      onOpenChange(false);
    },
  });
  const dirty = name.trim() !== routing.name || description.trim() !== routing.description;
  const canDelete = !routing.isDefault && routing.consumers === 0;

  return (
    <>
      <EntitySheet
        open={open}
        onOpenChange={(next) => !update.isPending && onOpenChange(next)}
        eyebrow="Department routing"
        title={routing.name}
        description="Manage the shared Routing identity. Saved changes are resolved live by every Project that inherits this Routing ID."
        footer={(
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              disabled={!dirty || name.trim().length < 2 || update.isPending}
              onClick={() => update.mutate()}
            >
              {update.isPending ? <Spinner /> : <Check />}
              Save changes
            </Button>
          </>
        )}
      >
        <div className="space-y-6">
          <div className="flex gap-3 border border-sky-500/20 bg-sky-500/5 p-3 text-xs leading-5 text-muted-foreground">
            <Building2 className="mt-0.5 size-4 shrink-0 text-sky-700" />
            Project references stay read-only and receive these changes automatically; no snapshot or version copy is created.
          </div>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="department-routing-name">Name</Label>
              <Input
                id="department-routing-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="department-routing-description">Description</Label>
              <Textarea
                id="department-routing-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>
          </div>
          <dl className="grid gap-px overflow-hidden border bg-border sm:grid-cols-2">
            <div className="bg-background p-4">
              <dt className="text-xs text-muted-foreground">Public alias</dt>
              <dd className="mt-1 break-all font-mono text-xs font-semibold">{routing.publicModelAlias}</dd>
            </div>
            <div className="bg-background p-4">
              <dt className="text-xs text-muted-foreground">Routing strategy</dt>
              <dd className="mt-1 text-xs font-semibold">{routingSummary(routing).label}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-3 border-y py-4">
            <span>
              <strong className="block text-sm">Reconcile shared routing</strong>
              <span className="text-xs text-muted-foreground">Refresh readiness and LiteLLM desired state.</span>
            </span>
            <Button
              disabled={refresh.isPending}
              variant="outline"
              onClick={() => refresh.mutate()}
            >
              <RefreshCw className={cn(refresh.isPending && "animate-spin")} />
              Refresh
            </Button>
          </div>
          <div className="border border-destructive/25 p-4">
            <strong className="text-sm text-destructive">Danger zone</strong>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {routing.isDefault
                ? "Choose another Department default before deleting."
                : routing.consumers
                  ? `Reassign ${routing.consumers} active Instance${routing.consumers === 1 ? "" : "s"} before deleting.`
                  : "Deletion is blocked while any Project still inherits this Routing."}
            </p>
            <Button
              className="mt-3"
              disabled={!canDelete}
              variant="destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 /> Delete routing
            </Button>
          </div>
          {update.error || refresh.error ? (
            <p className="border-l-2 border-destructive bg-destructive/5 p-3 text-sm text-destructive" role="alert">
              {(update.error ?? refresh.error)?.message}
            </p>
          ) : null}
        </div>
      </EntitySheet>
      {deleteOpen ? (
        <DeleteEntitySheet
          open
          onOpenChange={setDeleteOpen}
          title="Delete Department routing"
          description={<>Delete <strong>{routing.name}</strong> from this Department.</>}
          entityName={routing.name}
          confirmLabel="Delete routing"
          deleting={remove.isPending}
          onConfirm={() => remove.mutate()}
          {...(remove.error ? { error: remove.error.message } : {})}
          impactDescription="The shared routing disappears from this Department and can no longer be inherited by Projects."
        />
      ) : null}
    </>
  );
}

function DepartmentResourceAssignmentSheet({
  departmentId,
  onOpenChange,
  open,
  resource,
}: {
  departmentId: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  resource: ModelDeployment | ModelRouting;
}) {
  const client = useMemo(() => departmentInferenceApi(departmentId), [departmentId]);
  const queryClient = useQueryClient();
  const isModel = "modelType" in resource;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  useEffect(() => setSelected(new Set()), [resource.id]);
  const queryKey = [
    "department",
    departmentId,
    isModel ? "model-assignments" : "routing-assignments",
    resource.id,
  ] as const;
  const assignments = useQuery({
    queryKey,
    queryFn: () => isModel
      ? client.listModelAssignments(resource.id)
      : client.listRoutingAssignments(resource.id),
    enabled: open,
  });
  const updateCachedAssignments = (
    value: DepartmentInferenceResourceAssignmentView,
  ) => {
    queryClient.setQueryData(queryKey, value);
    setSelected(new Set());
  };
  const assign = useMutation({
    mutationFn: (setAsProjectDefault: boolean) => {
      const input = {
        projectIds: [...selected],
        setAsProjectDefault,
      };
      return isModel
        ? client.assignModel(resource.id, input)
        : client.assignRouting(resource.id, input);
    },
    onSuccess: updateCachedAssignments,
  });
  const remove = useMutation({
    mutationFn: (projectId: string) => isModel
      ? client.removeModelAssignment(resource.id, projectId)
      : client.removeRoutingAssignment(resource.id, projectId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const data = assignments.data;
  const pending = assign.isPending || remove.isPending;
  const defaultLabel = isModel
    ? resource.modelType === "text-embedding"
      ? "Embedding default"
      : resource.modelType === "speech-to-text"
        ? "Speech default"
        : "Chat default"
    : "Routing default";

  return (
    <EntitySheet
      open={open}
      onOpenChange={(next) => !pending && onOpenChange(next)}
      eyebrow="Department resource assignment"
      title={isModel ? resource.displayName : resource.name}
      description="Assign this live Department resource reference to one or more Projects. Project bindings resolve the Department definition by ID, so later Department changes apply automatically."
      footer={(
        <>
          <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            variant="outline"
            disabled={!selected.size || pending}
            onClick={() => assign.mutate(false)}
          >
            {assign.isPending && assign.variables === false ? <Spinner /> : <Building2 />}
            Assign
          </Button>
          <Button
            disabled={!selected.size || pending}
            onClick={() => assign.mutate(true)}
          >
            {assign.isPending && assign.variables === true ? <Spinner /> : <Check />}
            Assign & set {defaultLabel}
          </Button>
        </>
      )}
    >
      {!isModel && data?.dependencies.length ? (
        <div className="mb-5 border border-sky-500/20 bg-sky-500/5 p-4">
          <div className="flex gap-3">
            <Workflow className="mt-0.5 size-4 shrink-0 text-sky-700" />
            <div>
              <strong className="text-sm">Model dependencies included</strong>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                Assigning this Routing makes all referenced Department Models available to the same Project automatically.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {data.dependencies.map((dependency) => (
                  <Badge key={dependency.id} variant="outline">
                    {dependency.name} · {modelTypeLabels[dependency.modelType]}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
      {assign.error || remove.error ? (
        <p className="mb-4 border-l-2 border-destructive bg-destructive/5 p-3 text-sm text-destructive" role="alert">
          {(assign.error ?? remove.error)?.message}
        </p>
      ) : null}
      {assignments.isPending ? (
        <LoadingState label="Loading Department Projects…" />
      ) : assignments.error ? (
        <ErrorState message={assignments.error.message} onRetry={() => void assignments.refetch()} />
      ) : data?.projects.length ? (
        <div className="divide-y border-y">
          {data.projects.map((project) => {
            const checked = selected.has(project.projectId);
            const removing = remove.isPending && remove.variables === project.projectId;
            return (
              <article className="flex items-center gap-3 py-4" key={project.projectId}>
                <input
                  aria-label={`Select ${project.projectName}`}
                  checked={checked}
                  className="size-4 accent-primary"
                  disabled={pending}
                  type="checkbox"
                  onChange={(event) => {
                    setSelected((current) => {
                      const next = new Set(current);
                      if (event.target.checked) next.add(project.projectId);
                      else next.delete(project.projectId);
                      return next;
                    });
                  }}
                />
                <div className="min-w-0 flex-1">
                  <strong className="block truncate text-sm">{project.projectName}</strong>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {project.departmentAssigned ? (
                      <Badge variant="secondary">Department assigned</Badge>
                    ) : null}
                    {project.projectInherited ? (
                      <Badge variant="outline">Project inherited</Badge>
                    ) : null}
                    {project.isProjectDefault ? (
                      <Badge variant="outline">
                        {defaultLabel} · {project.defaultManagedBy === "DEPARTMENT" ? "Department managed" : "Project managed"}
                      </Badge>
                    ) : null}
                    {!project.departmentAssigned && !project.projectInherited ? (
                      <span className="text-xs text-muted-foreground">Not linked</span>
                    ) : null}
                  </div>
                </div>
                {project.departmentAssigned ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => remove.mutate(project.projectId)}
                  >
                    {removing ? <Spinner /> : <Trash2 />}
                    Unassign
                  </Button>
                ) : null}
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          action={null}
          icon={<Building2 className="size-4" />}
          title="No Projects in this Department"
          description="Create a Project before assigning Department resources."
        />
      )}
    </EntitySheet>
  );
}

function DepartmentInheritanceSheet({
  canAdd,
  canRemove,
  onOpenChange,
  open,
  view,
}: {
  canAdd: boolean;
  canRemove: boolean;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  view: "models" | "routing";
}) {
  const { key } = useInferenceManagement();
  const queryClient = useQueryClient();
  const models = useQuery({
    queryKey: key("department-inheritable-models"),
    queryFn: api.listInheritableModels,
    enabled: open && view === "models",
  });
  const routings = useQuery({
    queryKey: key("department-inheritable-routings"),
    queryFn: api.listInheritableRoutings,
    enabled: open && view === "routing",
  });
  const mutation = useMutation({
    mutationFn: async ({ id, inherited }: { id: string; inherited: boolean }) => {
      if (view === "models") {
        return inherited
          ? api.removeDepartmentModelInheritance(id)
          : api.inheritDepartmentModel(id);
      }
      return inherited
        ? api.removeDepartmentRoutingInheritance(id)
        : api.inheritDepartmentRouting(id);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: key("model-deployments") }),
        queryClient.invalidateQueries({ queryKey: key("model-routings") }),
        queryClient.invalidateQueries({ queryKey: key("department-inheritable-models") }),
        queryClient.invalidateQueries({ queryKey: key("department-inheritable-routings") }),
      ]);
    },
  });
  const availability = view === "models" ? models.data : routings.data;
  const resources = view === "models"
    ? models.data?.models ?? []
    : routings.data?.routings ?? [];
  const pending = view === "models" ? models.isPending : routings.isPending;
  const queryError = view === "models" ? models.error : routings.error;

  return (
    <EntitySheet
      open={open}
      onOpenChange={(next) => !mutation.isPending && onOpenChange(next)}
      eyebrow="Live inheritance"
      title={`Department ${view === "models" ? "models" : "routing"}`}
      description={(
        <>
          Reference resources from <strong>{availability?.departmentName ?? "the parent Department"}</strong> by ID.
          Inherited definitions stay read-only here and reflect Department updates automatically.
        </>
      )}
      footer={(
        <Button variant="outline" onClick={() => onOpenChange(false)}>
          Done
        </Button>
      )}
    >
      {view === "routing" ? (
        <div className="mb-4 flex gap-3 border border-sky-500/20 bg-sky-500/5 p-3 text-xs leading-5 text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-sky-700" />
          Inheriting a Routing also links the Department models referenced by that Routing.
        </div>
      ) : null}
      {mutation.error ? (
        <p className="mb-4 border-l-2 border-destructive bg-destructive/5 p-3 text-sm text-destructive" role="alert">
          {mutation.error.message}
        </p>
      ) : null}
      {pending ? (
        <LoadingState label={`Loading Department ${view}…`} />
      ) : queryError ? (
        <ErrorState
          message={queryError.message}
          onRetry={() => void (view === "models" ? models.refetch() : routings.refetch())}
        />
      ) : resources.length ? (
        <div className="divide-y border-y">
          {resources.map((resource) => {
            const sources = resource.origin?.accessSources;
            const inherited = sources
              ? sources.includes("PROJECT_INHERITANCE")
              : Boolean(resource.origin?.inherited);
            const assigned = sources?.includes("DEPARTMENT_ASSIGNMENT") ?? false;
            const viaRouting = sources?.includes("ROUTING_DEPENDENCY") ?? false;
            const actionAllowed = inherited ? canRemove : canAdd;
            const isPending = mutation.isPending && mutation.variables?.id === resource.id;
            const isModel = "modelType" in resource;
            return (
              <article className="flex items-start gap-4 py-4" key={resource.id}>
                <span className="grid size-9 shrink-0 place-items-center border text-muted-foreground">
                  {view === "models" ? <BrainCircuit /> : <Workflow />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm">
                      {isModel ? resource.displayName : resource.name}
                    </strong>
                    {inherited ? (
                      <Badge className="gap-1" variant="secondary">
                        <Check className="size-3" /> Inherited
                      </Badge>
                    ) : assigned ? (
                      <Badge className="gap-1" variant="secondary">
                        <Building2 className="size-3" /> Assigned by Department
                      </Badge>
                    ) : viaRouting ? (
                      <Badge className="gap-1" variant="secondary">
                        <Workflow className="size-3" /> Routing dependency
                      </Badge>
                    ) : (
                      <Badge variant="outline">Available</Badge>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {isModel
                      ? `${resource.providerName} · ${modelTypeLabels[resource.modelType]}`
                      : `${routingSummary(resource).label} · ${resource.publicModelAlias}`}
                  </p>
                </div>
                {actionAllowed ? (
                  <Button
                    disabled={isPending}
                    variant={inherited ? "outline" : "default"}
                    onClick={() => mutation.mutate({ id: resource.id, inherited })}
                  >
                    {isPending ? <Spinner /> : inherited ? <Trash2 /> : <Plus />}
                    {inherited ? "Remove" : "Inherit"}
                  </Button>
                ) : (
                  <Badge variant="outline">View only</Badge>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          action={null}
          icon={<Building2 className="size-4" />}
          title={`No Department ${view === "models" ? "models" : "routing"} available`}
          description="Ask a Department administrator to configure shared inference resources first."
        />
      )}
    </EntitySheet>
  );
}

function ModelTable({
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
                  <Tip content="Type is the model's primary task. Capabilities describe features such as reasoning, vision, OCR, and tool calling. Multimodal inputs are shown as capabilities, not a separate model type." />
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
                    <ProviderCell
                      model={model}
                    />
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

function RoutingTable({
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

function RoutingRow({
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

function ProviderCell({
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

function InheritedBadge({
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

function ModelClassification({ model }: { model: ModelDeployment }) {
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

function Availability({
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

function Boundary({
  domain,
}: {
  domain: ModelDeployment["complianceDomain"];
}) {
  return <DataBoundaryLabel className="text-xs" domain={domain} />;
}

function Tip({ content }: { content: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Info
          className="size-3.5 cursor-help text-muted-foreground"
          aria-label="More information"
        />
      </TooltipTrigger>
      <TooltipContent>{content}</TooltipContent>
    </Tooltip>
  );
}

function EmptyState({
  action,
  description,
  icon,
  title,
}: {
  action: ReactNode;
  description: string;
  icon: ReactNode;
  title: string;
}) {
  return (
    <div className="grid min-h-48 place-items-center border-t bg-muted/[0.08] p-6 text-center">
      <div>
        <span className="mx-auto grid size-9 place-items-center rounded-md border bg-background text-muted-foreground">
          {icon}
        </span>
        <h4 className="mt-3 text-sm font-semibold">{title}</h4>
        <p className="mt-1 max-w-md text-xs leading-5 text-muted-foreground">
          {description}
        </p>
        {action}
      </div>
    </div>
  );
}

function LoadingState({ label }: { label: string }) {
  return (
    <div className="flex min-h-36 items-center justify-center gap-2 border-t text-sm text-muted-foreground">
      <Spinner />
      {label}
    </div>
  );
}

function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex min-h-36 flex-col items-center justify-center border-t p-5 text-center">
      <CircleAlert className="size-5 text-destructive" />
      <p className="mt-2 max-w-lg text-sm text-destructive">{message}</p>
      <Button className="mt-4" variant="outline" onClick={onRetry}>
        <RefreshCw />
        Retry
      </Button>
    </div>
  );
}

function routingSummary(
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

function deploymentIds(routing: ModelRouting): Set<string> {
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
