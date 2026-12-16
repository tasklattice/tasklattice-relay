import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  type ModelDeployment,
  type ModelRemovalDependencyKind,
  type ModelRouting,
  type ProviderAccount,
} from "@tali/contracts";
import {
  Building2,
  CircleAlert,
  Database,
  Plus,
  Search,
  Workflow,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { CreateModelRoutingSheet } from "@/components/providers/create-model-routing-sheet";
import { DeleteModelRoutingSheet } from "@/components/providers/delete-model-routing-sheet";
import {
  InferenceManagementProvider,
  useInferenceManagement,
} from "@/components/providers/inference-management-context";
import { ProviderManagement } from "@/components/providers/provider-management";
import { RegisterModelsDrawer } from "@/components/providers/register-models-drawer";
import { DeleteEntitySheet } from "@/components/shared/delete-entity-sheet";
import {
  SectionEmptyState,
  SectionErrorState,
  SectionLoadingState,
} from "@/components/shared/query-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useControlMutation } from "@/hooks/use-control-mutation";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api, departmentInferenceApi } from "@/lib/api";
import type { Project } from "@/types/project";
import {
  DepartmentInheritanceSheet,
  DepartmentResourceAssignmentSheet,
  DepartmentRoutingConfigurationSheet,
} from "./model-routing-sheets";
import {
  capabilityLabels,
  deploymentIds,
  ModelTable,
  modelTypeLabels,
  RoutingTable,
  routingSummary,
  type ManagementView,
  type ModelTypeFilter,
} from "./model-routing-tables";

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
  const setDefault = useControlMutation({
    mutationFn: (routing: ModelRouting) =>
      client.updateModelRouting(routing.id, { isDefault: true }),
    invalidateKeys: [key("model-routings")],
    onSuccess: (routing) => {
      setSuccessMessage(`${routing.name} is now the ${scopeLabel} default.`);
    },
  });
  const refresh = useControlMutation({
    mutationFn: client.refreshModelRouting,
    invalidateKeys: [key("model-routings")],
  });
  const removeRouting = useControlMutation({
    mutationFn: (routing: ModelRouting) => client.deleteModelRouting(routing.id),
    invalidateKeys: [key("model-routings")],
    onSuccess: (_result, routing) => {
      setRemovingRouting(undefined);
      setSuccessMessage(`Deleted ${routing.name}.`);
    },
  });
  const removeModel = useControlMutation({
    mutationFn: (model: ModelDeployment) =>
      client.deleteModelDeployment(model.id),
    invalidateKeys: [key("model-deployments"), key("provider-accounts")],
    onSuccess: () => {
      setRemovingModel(undefined);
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
              <SectionLoadingState label="Loading registered models…" />
            ) : deployments.error || accounts.error ? (
              <SectionErrorState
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
              <SectionEmptyState
                icon={<Database className="size-4" />}
                title="No models registered"
                description={
                  providerAccounts.length
                    ? "Register models from a Provider before configuring routing."
                    : "Register models to choose a Provider and select models from its catalog."
                }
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
              <SectionLoadingState label="Loading routing…" />
            </div>
          ) : routings.error ? (
            <div className="overflow-hidden rounded-lg border bg-card">
              <SectionErrorState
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
              <SectionEmptyState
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
