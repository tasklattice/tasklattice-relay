import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type DepartmentInferenceResourceAssignmentView,
  type ModelDeployment,
  type ModelRouting,
} from "@tali/contracts";
import {
  BrainCircuit,
  Building2,
  Check,
  Info,
  Plus,
  RefreshCw,
  Trash2,
  Workflow,
} from "lucide-react";
import { useInferenceManagement } from "@/components/providers/inference-management-context";
import { DeleteEntitySheet } from "@/components/shared/delete-entity-sheet";
import { EntitySheet } from "@/components/shared/entity-sheet";
import {
  SectionEmptyState,
  SectionErrorState,
  SectionLoadingState,
} from "@/components/shared/query-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useControlMutation } from "@/hooks/use-control-mutation";
import { api, departmentInferenceApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { modelTypeLabels, routingSummary } from "./model-routing-tables";

export function DepartmentRoutingConfigurationSheet({
  onOpenChange,
  open,
  routing,
}: {
  onOpenChange: (open: boolean) => void;
  open: boolean;
  routing: ModelRouting;
}) {
  const { client, key } = useInferenceManagement();
  const [name, setName] = useState(routing.name);
  const [description, setDescription] = useState(routing.description);
  const [deleteOpen, setDeleteOpen] = useState(false);
  useEffect(() => {
    setName(routing.name);
    setDescription(routing.description);
  }, [routing]);
  const routingsKey = [key("model-routings")] as const;
  const update = useControlMutation({
    mutationFn: () => client.updateModelRouting(routing.id, { name, description }),
    invalidateKeys: routingsKey,
    onSuccess: () => onOpenChange(false),
  });
  const refresh = useControlMutation({
    mutationFn: () => client.refreshModelRouting(routing.id),
    invalidateKeys: routingsKey,
  });
  const remove = useControlMutation({
    mutationFn: () => client.deleteModelRouting(routing.id),
    invalidateKeys: routingsKey,
    onSuccess: () => {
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

export function DepartmentResourceAssignmentSheet({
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
  const assign = useControlMutation({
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
  const remove = useControlMutation({
    mutationFn: (projectId: string) => isModel
      ? client.removeModelAssignment(resource.id, projectId)
      : client.removeRoutingAssignment(resource.id, projectId),
    invalidateKeys: [queryKey],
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
        <SectionLoadingState label="Loading Department Projects…" />
      ) : assignments.error ? (
        <SectionErrorState message={assignments.error.message} onRetry={() => void assignments.refetch()} />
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
        <SectionEmptyState
          icon={<Building2 className="size-4" />}
          title="No Projects in this Department"
          description="Create a Project before assigning Department resources."
        />
      )}
    </EntitySheet>
  );
}

export function DepartmentInheritanceSheet({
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
  const mutation = useControlMutation({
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
    invalidateKeys: [
      key("model-deployments"),
      key("model-routings"),
      key("department-inheritable-models"),
      key("department-inheritable-routings"),
    ],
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
        <SectionLoadingState label={`Loading Department ${view}…`} />
      ) : queryError ? (
        <SectionErrorState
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
        <SectionEmptyState
          icon={<Building2 className="size-4" />}
          title={`No Department ${view === "models" ? "models" : "routing"} available`}
          description="Ask a Department administrator to configure shared inference resources first."
        />
      )}
    </EntitySheet>
  );
}
