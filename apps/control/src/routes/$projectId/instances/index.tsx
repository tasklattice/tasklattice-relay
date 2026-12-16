import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useEffect, useMemo, useState } from "react";
import {
  agentPlatformIds,
  type Instance as Agent,
  type A2aAgentInstance,
  type RuntimeInventoryIdentity,
  type RuntimeInventoryItem,
  type RuntimeInventoryStatus,
} from "@tali/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import {
  AlertTriangle,
  Bot,
  Boxes,
  Columns3Cog,
  Eye,
  Globe2,
  Info,
  MoreHorizontal,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SquareTerminal,
  Trash2,
  X,
} from "lucide-react";
import { AccountAvatar } from "@/components/account/account-avatar";
import { AgentGardenIcon } from "@/components/agent-garden/agent-garden-icon";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import {
  CREATE_INSTANCE_STEP_SLUGS,
  CreateInstanceSheet,
  parseCreateInstanceStep,
} from "@/components/agents/create-instance-sheet";
import { resolveProvisioningState } from "@/components/agents/provisioning-state";
import { DeleteInstanceSheet } from "@/components/instances/delete-instance-sheet";
import {
  INSTANCE_COLUMNS_STORAGE_KEY,
  defaultHiddenInstanceColumns,
  instanceListColumns,
  parseHiddenInstanceColumns,
  toggleHiddenInstanceColumn,
  type InstanceListColumnId,
} from "@/components/instances/instance-list-columns";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import {
  ResourceActionTooltip,
  ResourceCopyableId,
  ResourceSortableHeader,
  ResourceTable,
  ResourceTableShell,
  ResourceTimestamp,
  resourceTableBodyClass,
  resourceTableCellClass,
  resourceTableHeaderCellClass,
  resourceTableHeaderRowClass,
  resourceTableRowClass,
  type ResourceSortDirection,
} from "@/components/shared/resource-table";
import { RuntimeStatusBadge, StatusBadge } from "@/components/shared/status";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { cn } from "@/lib/utils";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { useCurrentProjectId, useProject } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { requestPersonalHermes, type PersonalHermesDirectory } from "@/features/works/personal-hermes-api";

export const Route = createFileRoute("/$projectId/instances/")({
  validateSearch: z.object({
    create: z.literal("instance").optional(),
    step: z
      .union([
        z.enum(CREATE_INSTANCE_STEP_SLUGS),
        z.coerce.number().int().min(1).max(CREATE_INSTANCE_STEP_SLUGS.length),
      ])
      .optional(),
    created: z.string().optional(),
    retainedMemory: z.string().uuid().optional(),
    retainedMemoryName: z.string().optional(),
    platform: z.enum(agentPlatformIds).optional(),
    specialization: z.string().trim().min(1).max(64).optional(),
    blueprint: z.string().trim().min(1).max(160).optional(),
  }),
  component: Instances,
});

const statusFilters = [
  "ALL",
  "INACTIVE",
  "ACTIVATING",
  "PROVISIONING",
  "READY",
  "DEGRADED",
  "FAILED",
  "DESTROYING",
] as const satisfies readonly (RuntimeInventoryStatus | "ALL")[];

const sourceFilters = [
  "ALL",
  "WORKSPACE_INSTANCE",
  "PERSONAL_HERMES",
  "MANAGED_A2A",
  "PROJECT_AGENT",
] as const;

type SortField = "name" | "status" | "createdAt" | "updatedAt";
type SortDirection = ResourceSortDirection;

function isProjectAgentSource(sourceType: string): boolean {
  return sourceType === "PROJECT_AGENT";
}

function productFormLabel(form: RuntimeInventoryItem["classification"]["form"]): string {
  if (form === "INTERACTIVE") return "Interactive";
  if (form === "SERVICE") return "Service";
  return "Hybrid";
}

function collaborationRoleLabel(
  role: RuntimeInventoryItem["classification"]["role"],
): string {
  if (role === "SUPERVISOR") return "Supervisor";
  if (role === "SPECIALIST") return "Specialist";
  return "Hybrid";
}

function a2aRoleLabel(item: RuntimeInventoryItem): string {
  const directions = item.classification.a2a.directions;
  if (directions.includes("CLIENT") && directions.includes("SERVER")) {
    return "A2A Client + Server";
  }
  if (directions.includes("SERVER")) return "A2A Server";
  if (directions.includes("CLIENT")) return "A2A Client";
  return "A2A disabled";
}

function InstanceTimestamp({ value }: { value: string | null | undefined }) {
  return <ResourceTimestamp value={value} />;
}

function InstanceIdCell({ id }: { id: string }) {
  return <ResourceCopyableId id={id} label="Agent ID" />;
}

function RuntimePerson({
  identity,
  unavailable = "Unassigned",
}: {
  identity: RuntimeInventoryIdentity | null | undefined;
  unavailable?: string;
}) {
  return (
    <span className="inline-flex max-w-[8.5rem] items-center gap-2">
      <AccountAvatar identity={identity ?? undefined} className="size-6 shrink-0" />
      <span
        className="truncate text-xs font-medium text-foreground"
        title={identity?.username ?? identity?.displayName ?? unavailable}
      >
        {identity?.displayName ?? unavailable}
      </span>
    </span>
  );
}

const SortableHeader = ResourceSortableHeader<SortField>;

function RuntimeInventoryDetail({
  item,
  onOpenChange,
  projectId,
}: {
  item: RuntimeInventoryItem | null;
  onOpenChange: (open: boolean) => void;
  projectId: string;
}) {
  const { formatDateTime: formatPlatformDateTime } = usePlatformFormatting();
  if (!item) return null;
  const ownerNames = item.ownership.owners.map((owner) => owner.displayName).join(", ") || "Unassigned";
  const maintainerNames = item.ownership.maintainers.map((member) => member.displayName).join(", ") || "None";
  return (
    <EntitySheet
      open
      onOpenChange={onOpenChange}
      eyebrow="Runtime Inventory"
      title={item.name}
      description="Unified runtime identity and responsibility. Lifecycle controls remain specific to the source that created this workload."
      footer={isProjectAgentSource(item.sourceType) && item.relation ? (
        <div>
          <Button asChild>
            <Link to="/$projectId/instances/$instanceId" params={{ projectId, instanceId: item.sourceId }}>Open runtime details</Link>
          </Button>
        </div>
      ) : <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>}
    >
      <EntityDetailList items={[
        { label: "Instance ID", value: item.sourceId, mono: true },
        { label: "Source", value: item.sourceType.replaceAll("_", " ") },
        { label: "Mode", value: productFormLabel(item.classification.form) },
        { label: "Collaboration role", value: collaborationRoleLabel(item.classification.role) },
        { label: "Execution strategy", value: item.classification.executionStrategy ?? "Runtime-defined" },
        { label: "A2A role", value: a2aRoleLabel(item) },
        { label: "Agent Card", value: item.classification.a2a.agentCardStatus },
        { label: "Status", value: item.status },
        { label: "Version", value: item.activeVersion ? `v${item.activeVersion.versionNumber}` : "Not version-pinned", mono: Boolean(item.activeVersion) },
        { label: "Runtime", value: item.runtime.label },
        { label: "Namespace", value: item.runtime.namespace ?? "Not recorded", mono: true },
        { label: "Workload", value: item.runtime.workloadName ?? "Not recorded", mono: true },
        { label: "Endpoint", value: item.runtime.endpoint ?? "Not exposed", mono: true },
        { label: "Owned by", value: ownerNames },
        { label: "Maintained by", value: maintainerNames },
        { label: "Created by", value: item.ownership.createdBy?.displayName ?? "Unknown" },
        { label: "Launch time", value: formatPlatformDateTime(item.createdAt) },
        { label: "Last modified", value: formatPlatformDateTime(item.updatedAt) },
      ]} />
    </EntitySheet>
  );
}

function ColumnVisibilityMenu({
  hiddenColumns,
  onReset,
  onToggle,
}: {
  hiddenColumns: readonly InstanceListColumnId[];
  onReset: () => void;
  onToggle: (column: InstanceListColumnId) => void;
}) {
  const hidden = new Set(hiddenColumns);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className="h-9 px-3 text-xs" aria-label="Customize Instance columns">
          <Columns3Cog className="size-3.5" />
          <span className="hidden sm:inline">Columns</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
        {instanceListColumns.map((column) => (
          <DropdownMenuCheckboxItem
            key={column.id}
            checked={!hidden.has(column.id)}
            onCheckedChange={() => onToggle(column.id)}
            onSelect={(event) => event.preventDefault()}
          >
            {column.label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={hiddenColumns.join() === defaultHiddenInstanceColumns.join()} onSelect={onReset}>
          <RotateCcw className="size-4" />
          Restore defaults
        </DropdownMenuItem>
        <p className="px-2 py-2 text-[11px] leading-4 text-muted-foreground">Saved on this device.</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CreationNotice({ onClose }: { onClose: () => void }) {
  return (
    <div role="status" className="flex min-h-14 items-center gap-3 rounded-md border border-primary/20 bg-primary/5 px-4 py-2.5 text-sm">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground"><Info className="size-4" /></span>
      <p className="min-w-0 flex-1"><strong>Instance creation submitted.</strong> Its managed runtime is being provisioned in the background.</p>
      <button type="button" aria-label="Dismiss creation notice" onClick={onClose} className="grid size-8 shrink-0 place-items-center rounded-md text-link hover:bg-primary/10 focus-visible:outline-2"><X className="size-4" /></button>
    </div>
  );
}

function InstanceLifecycleStatus({ instance }: { instance: Agent }) {
  const projectId = useCurrentProjectId();
  if (instance.status === "READY") {
    return <StatusBadge label="Ready" tone="success" />;
  }
  if (instance.status === "FAILED") {
    return (
      <Link
        to="/$projectId/instances/$instanceId"
        params={{ projectId, instanceId: instance.id }}
        search={{
          creating: true,
          ...(instance.operationId ? { operationId: instance.operationId } : {}),
        }}
        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-destructive-border bg-destructive-surface px-2.5 text-xs font-medium text-destructive hover:brightness-[0.98] focus-visible:outline-2"
      >
        <AlertTriangle className="size-3.5" />Failed<span className="sr-only"> — view creation logs</span>
      </Link>
    );
  }
  if (instance.status === "DESTROYING") {
    return <span className="inline-flex h-7 items-center gap-1.5 rounded-md bg-muted px-2.5 text-xs font-medium"><Spinner className="size-3.5" />Removing</span>;
  }

  const state = resolveProvisioningState({
    status: instance.status,
    ...(instance.provisioningStage ? { stage: instance.provisioningStage } : {}),
  });
  const step = Math.min(5, Math.max(1, state.activeIndex));
  return (
    <Link
      to="/$projectId/instances/$instanceId"
      params={{ projectId, instanceId: instance.id }}
      search={{
        creating: true,
        ...(instance.operationId ? { operationId: instance.operationId } : {}),
      }}
      className="inline-flex items-center gap-1.5 rounded-md border border-info-border bg-info-surface px-2.5 py-1 text-xs font-medium text-info-foreground hover:brightness-[0.98] focus-visible:outline-2"
      title={`${state.progress}% complete — view creation logs`}
    >
      <Spinner className="size-3.5 text-info" />
      <span>Creating {step}/5</span>
    </Link>
  );
}

function ManagedA2aLifecycleStatus({ instance }: { instance: A2aAgentInstance }) {
  if (instance.status === "READY") {
    return <StatusBadge label="Ready" tone="success" />;
  }
  if (instance.status === "FAILED") {
    return <StatusBadge label="Failed" tone="danger" />;
  }
  if (instance.status === "DESTROYING") {
    return <span className="inline-flex h-7 items-center gap-1.5 rounded-md bg-muted px-2.5 text-xs font-medium"><Spinner className="size-3.5" />Removing</span>;
  }
  return <StatusBadge label="Provisioning" tone="info" pulse />;
}

const ActionTooltip = ResourceActionTooltip;

function PrimaryInstanceAction({ canInteract, instance }: { canInteract: boolean; instance: Agent }) {
  const projectId = useCurrentProjectId();
  const platform = getAgentPlatformPresentation(instance.agentPlatform);
  const scope = useProjectQueryScope();
  const interaction = useQuery({
    queryKey: scope.key("agent-interaction", instance.id),
    queryFn: () => api.getInstanceInteraction(instance.id),
    enabled: canInteract && instance.status === "READY",
    retry: 1,
    staleTime: 15_000,
    refetchInterval: 4 * 60_000,
  });
  const endpoint = interaction.data?.httpEndpoint;
  const endpointReady = endpoint?.status === "READY" && Boolean(endpoint.url);

  if (instance.status === "READY" && endpointReady && endpoint?.url) {
    return (
      <ActionTooltip label={`Open ${platform.endpointLabel}`}>
        <Button asChild variant="outline" size="icon" className="size-8">
          <a href={endpoint.url} target="_blank" rel="noreferrer" aria-label={`Open ${platform.endpointLabel} for ${instance.name}`}>
            <Globe2 className="size-4" />
          </a>
        </Button>
      </ActionTooltip>
    );
  }
  if (instance.status === "FAILED") {
    return (
      <ActionTooltip label="View creation logs">
        <Button asChild variant="outline" size="icon" className="size-8">
          <Link
            to="/$projectId/instances/$instanceId"
            params={{ projectId, instanceId: instance.id }}
            search={{
              creating: true,
              ...(instance.operationId ? { operationId: instance.operationId } : {}),
            }}
            aria-label={`View creation logs for ${instance.name}`}
          >
            <AlertTriangle className="size-4" />
          </Link>
        </Button>
      </ActionTooltip>
    );
  }
  return (
    <ActionTooltip label="View Instance details">
      <Button asChild variant="outline" size="icon" className="size-8">
        <Link to="/$projectId/instances/$instanceId" params={{ projectId, instanceId: instance.id }} aria-label={`View details for ${instance.name}`}>
          <Eye className="size-4" />
        </Link>
      </Button>
    </ActionTooltip>
  );
}

function InstanceActions({
  canDelete,
  canUseTerminal,
  instance,
  onDelete,
}: {
  canDelete: boolean;
  canUseTerminal: boolean;
  instance: Agent;
  onDelete: () => void;
}) {
  const projectId = useCurrentProjectId();
  const platform = getAgentPlatformPresentation(instance.agentPlatform);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${instance.name}`}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link to="/$projectId/instances/$instanceId" params={{ projectId, instanceId: instance.id }}>
            <Eye />View details
          </Link>
        </DropdownMenuItem>
        {canUseTerminal && instance.status === "READY" ? (
          <DropdownMenuItem asChild>
            <Link to="/$projectId/instances/$instanceId" params={{ projectId, instanceId: instance.id }} search={{ tab: "terminal" }}>
              <SquareTerminal />Open {platform.consoleLabel}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem disabled><RefreshCw />Restart unavailable</DropdownMenuItem>
        {canDelete ? (
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            disabled={instance.status === "DESTROYING"}
            onSelect={onDelete}
          >
            <Trash2 />
            {instance.status === "DESTROYING" ? "Deletion in progress" : "Delete Agent"}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Instances() {
  const projectId = useCurrentProjectId();
  const { currentProject } = useProject();
  const queryClient = useQueryClient();
  const scope = useProjectQueryScope();
  const permissions = useProjectPermissions();
  const canCreateSupervisor = permissions.canCreateAgents;
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("ALL");
  const [source, setSource] = useState<(typeof sourceFilters)[number]>("ALL");
  const [sortField, setSortField] = useState<SortField>("createdAt");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [hiddenColumns, setHiddenColumns] = useState<InstanceListColumnId[]>([...defaultHiddenInstanceColumns]);
  const [deletingInstance, setDeletingInstance] = useState<{
    id: string;
    name: string;
    retainsMemory: boolean;
  }>();
  const [selectedRuntime, setSelectedRuntime] = useState<RuntimeInventoryItem | null>(null);
  const [retainedMemory, setRetainedMemory] = useState<{ id: string; displayName: string } | null>(null);

  const inventory = useQuery({ queryKey: scope.key("runtime-inventory"), queryFn: api.listRuntimeInventory, refetchInterval: 4_000 });
  const agents = useQuery({ queryKey: scope.key("agents"), queryFn: api.listInstances, refetchInterval: 4_000 });
  const garden = useQuery({ queryKey: scope.key("agent-garden"), queryFn: api.getAgentGarden });
  const personalDirectory = useQuery({
    queryKey: scope.key("personal-hermes-directory"),
    queryFn: () => requestPersonalHermes<PersonalHermesDirectory>(projectId, "/directory"),
    enabled: Boolean(projectId) && currentProject?.activeRole !== "user",
    refetchInterval: 10_000,
  });

  const agentById = useMemo(() => new Map((agents.data ?? []).map((agent) => [agent.id, agent])), [agents.data]);
  const personalByInstanceId = useMemo(
    () => new Map((personalDirectory.data?.assignments ?? []).map((assignment) => [assignment.instanceId, assignment])),
    [personalDirectory.data?.assignments],
  );
  const managedById = useMemo(() => new Map(
    (garden.data?.instances ?? [])
      .filter((instance): instance is A2aAgentInstance => instance.kind === "A2A")
      .map((instance) => [instance.id, instance]),
  ), [garden.data?.instances]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection(field === "name" || field === "status" ? "asc" : "desc");
    }
  };

  const visibleInventory = useMemo(() => {
    const filtered = (inventory.data?.data ?? []).filter((item) => {
      const personalAssignment = personalByInstanceId.get(item.sourceId);
      const searchable = [
        item.name,
        item.sourceId,
        item.sourceType,
        item.subtype,
        personalAssignment ? "personal" : undefined,
        personalAssignment?.user.displayName,
        personalAssignment?.user.username,
        personalAssignment?.user.email,
        item.classification.form,
        item.classification.role,
        item.classification.executionStrategy,
        ...item.classification.a2a.directions,
        item.runtime.label,
        item.runtime.namespace,
        item.runtime.workloadName,
        item.runtime.endpoint,
        item.activeVersion ? `v${item.activeVersion.versionNumber}` : undefined,
        item.ownership.createdBy?.displayName,
        item.ownership.createdBy?.username,
        ...item.ownership.owners.flatMap((owner) => [owner.displayName, owner.username]),
        ...item.ownership.maintainers.flatMap((member) => [member.displayName, member.username]),
      ].filter(Boolean).join(" ").toLowerCase();
      return searchable.includes(query.trim().toLowerCase())
        && (status === "ALL" || item.status === status)
        && (
          source === "ALL"
          || (source === "PERSONAL_HERMES"
            ? Boolean(personalAssignment)
            : source === "PROJECT_AGENT"
              ? isProjectAgentSource(item.sourceType)
              : item.sourceType === source)
        );
    });

    const factor = sortDirection === "asc" ? 1 : -1;
    return [...filtered].sort((left, right) => {
      if (sortField === "name") {
        return left.name.localeCompare(right.name) * factor;
      }
      if (sortField === "status") {
        return left.status.localeCompare(right.status) * factor || left.name.localeCompare(right.name);
      }
      const leftTime = new Date(sortField === "createdAt" ? left.createdAt : left.updatedAt).getTime();
      const rightTime = new Date(sortField === "createdAt" ? right.createdAt : right.updatedAt).getTime();
      return ((Number.isNaN(leftTime) ? 0 : leftTime) - (Number.isNaN(rightTime) ? 0 : rightTime)) * factor;
    });
  }, [inventory.data?.data, personalByInstanceId, query, sortDirection, sortField, source, status]);

  const visibleColumns = useMemo(() => {
    const hidden = new Set(hiddenColumns);
    return instanceListColumns.filter((column) => !hidden.has(column.id));
  }, [hiddenColumns]);

  const totalInstances = inventory.data?.data.length ?? 0;
  const visibleInstances = visibleInventory.length;
  const loading = inventory.isPending || agents.isPending || garden.isPending;
  const loadError = inventory.error ?? agents.error ?? garden.error;

  useEffect(() => {
    const syncColumns = (value: string | null) => {
      setHiddenColumns(parseHiddenInstanceColumns(value));
    };
    try {
      syncColumns(window.localStorage.getItem(INSTANCE_COLUMNS_STORAGE_KEY));
    } catch {
      syncColumns(null);
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === INSTANCE_COLUMNS_STORAGE_KEY) syncColumns(event.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const persistHiddenColumns = (next: InstanceListColumnId[]) => {
    setHiddenColumns(next);
    try {
      window.localStorage.setItem(INSTANCE_COLUMNS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // The list remains usable when browser storage is unavailable.
    }
  };

  const remove = useMutation({
    mutationFn: api.deleteInstance,
    onSuccess: async (result) => {
      setRetainedMemory(result?.retainedMemory ?? null);
      setDeletingInstance(undefined);
      await Promise.all(["agents", "agent-garden", "runtime-inventory", "personal-hermes-directory"].map((key) =>
        queryClient.invalidateQueries({ queryKey: scope.key(key) }),
      ));
    },
  });

  const isVisible = (id: InstanceListColumnId) => !hiddenColumns.includes(id);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Agents"
        actions={canCreateSupervisor ? (
          <Button asChild>
            <Link to="/$projectId/instances" params={{ projectId }} search={{ create: "instance" }}>
              <Plus />Create Agent
            </Link>
          </Button>
        ) : undefined}
      />

      {search.created ? (
        <CreationNotice
          onClose={() => void navigate({ to: "/$projectId/instances", params: { projectId }, search: {}, replace: true })}
        />
      ) : null}

      {search.retainedMemory || retainedMemory ? (
        <p role="status" className="flex min-h-11 flex-wrap items-center justify-between gap-3 border-l-2 border-primary bg-primary/5 px-4 py-2.5 text-sm">
          <span>The Agent is being deleted. Its Memory <strong>{search.retainedMemoryName ?? retainedMemory?.displayName ?? ""}</strong> is retained.</span>
          <Button asChild variant="outline" className="h-9">
            <Link to="/$projectId/memory/$memoryId" params={{ projectId, memoryId: search.retainedMemory ?? retainedMemory!.id }}>
              Open retained Memory
            </Link>
          </Button>
        </p>
      ) : null}

      {inventory.error || agents.error || garden.error ? (
        <p role="alert" className="border-l-2 border-destructive bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {(inventory.error ?? agents.error ?? garden.error)?.message}
        </p>
      ) : null}

      <ResourceTableShell
        toolbar={(
          <>
            <label className="w-full sm:w-72">
              <span className="sr-only">Search agents</span>
              <InputGroup className="h-9 rounded-md">
                <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
                <InputGroupInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter by name, ID, harness, or owner…" />
              </InputGroup>
            </label>
            <Select value={status} onValueChange={(value) => setStatus(value as (typeof statusFilters)[number])}>
              <SelectTrigger aria-label="Filter Agents by status" className="h-9 w-[calc(100%-3.5rem)] sm:w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statusFilters.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value === "ALL" ? "All states" : value.charAt(0) + value.slice(1).toLowerCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={source} onValueChange={(value) => setSource(value as (typeof sourceFilters)[number])}>
              <SelectTrigger aria-label="Filter Agents by source" className="h-9 w-full sm:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All sources</SelectItem>
                <SelectItem value="WORKSPACE_INSTANCE">Workspace</SelectItem>
                <SelectItem value="PERSONAL_HERMES">Personal Hermes</SelectItem>
                <SelectItem value="MANAGED_A2A">Agent Garden</SelectItem>
                <SelectItem value="PROJECT_AGENT">Agent Studio</SelectItem>
              </SelectContent>
            </Select>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
                {loading ? "Loading…" : `${visibleInstances} of ${totalInstances} agents`}
              </span>
              <ColumnVisibilityMenu
                hiddenColumns={hiddenColumns}
                onReset={() => persistHiddenColumns([...defaultHiddenInstanceColumns])}
                onToggle={(column) => persistHiddenColumns(toggleHiddenInstanceColumn(hiddenColumns, column))}
              />
              <ActionTooltip label={inventory.isFetching || agents.isFetching || garden.isFetching ? "Refreshing" : "Refresh"}>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-9"
                  disabled={inventory.isFetching || agents.isFetching || garden.isFetching}
                  aria-label="Refresh Runtime Inventory"
                  onClick={() => void Promise.all([inventory.refetch(), agents.refetch(), garden.refetch()])}
                >
                  {inventory.isFetching || agents.isFetching || garden.isFetching ? <Spinner /> : <RefreshCw className="size-3.5" />}
                </Button>
              </ActionTooltip>
            </div>
          </>
        )}
      >
            {loading ? (
              <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                <Spinner />Loading Agents…
              </div>
            ) : loadError && !totalInstances ? (
              <EmptyState
                icon={Boxes}
                title="Unable to load Agents"
                description="Retry to load the current runtime inventory."
                action={<Button variant="outline" onClick={() => void Promise.all([inventory.refetch(), agents.refetch(), garden.refetch()])}><RefreshCw />Retry</Button>}
              />
            ) : visibleInstances ? (
              <ResourceTable minWidthClassName="min-w-0">
                  <thead>
                    <tr className={resourceTableHeaderRowClass}>
                      <th scope="col" className={cn(resourceTableHeaderCellClass, "pl-4")}>
                        <SortableHeader label="Name" field="name" activeField={sortField} direction={sortDirection} onSort={toggleSort} />
                      </th>
                      {visibleColumns.map((column) => (
                        <th
                          key={column.id}
                          scope="col"
                          className={cn(
                            resourceTableHeaderCellClass,
                            "px-2.5",
                            column.id === "access" && "text-right",
                          )}
                        >
                          {column.id === "status" ? (
                            <SortableHeader label={column.label} field="status" activeField={sortField} direction={sortDirection} onSort={toggleSort} />
                          ) : column.id === "createdAt" ? (
                            <SortableHeader label={column.label} field="createdAt" activeField={sortField} direction={sortDirection} onSort={toggleSort} />
                          ) : column.id === "updatedAt" ? (
                            <SortableHeader label={column.label} field="updatedAt" activeField={sortField} direction={sortDirection} onSort={toggleSort} />
                          ) : (
                            column.label
                          )}
                        </th>
                      ))}
                      <th scope="col" className="w-10 px-2.5 py-2.5 text-right">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className={resourceTableBodyClass}>
                    {visibleInventory.map((inventoryItem) => {
                      if (isProjectAgentSource(inventoryItem.sourceType)) {
                        return (
                          <tr key={inventoryItem.id} className="transition-colors hover:bg-muted/35">
                            <td className="px-4 py-2.5">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/35 text-muted-foreground">
                                  <Bot className="size-4" />
                                </span>
                                <Link
                                  to="/$projectId/instances/$instanceId"
                                  params={{ projectId, instanceId: inventoryItem.sourceId }}
                                  className="truncate font-medium text-link hover:underline"
                                >
                                  {inventoryItem.name}
                                </Link>
                              </div>
                            </td>
                            {isVisible("instanceId") ? <td className="px-2.5 py-2.5"><InstanceIdCell id={inventoryItem.sourceId} /></td> : null}
                            {isVisible("status") ? <td className="px-2.5 py-2.5 whitespace-nowrap"><RuntimeStatusBadge status={inventoryItem.status} /></td> : null}
                            {isVisible("type") ? (
                              <td className="px-2.5 py-2.5 whitespace-nowrap">
                                <span className="block text-xs font-medium text-foreground">Agent Developer</span>
                                <span className="block text-[11px] text-muted-foreground">{productFormLabel(inventoryItem.classification.form)}</span>
                              </td>
                            ) : null}
                            {isVisible("createdAt") ? <td className="px-2.5 py-2.5"><InstanceTimestamp value={inventoryItem.createdAt} /></td> : null}
                            {isVisible("updatedAt") ? <td className="px-2.5 py-2.5"><InstanceTimestamp value={inventoryItem.updatedAt} /></td> : null}
                            {isVisible("ownedBy") ? <td className="px-2.5 py-2.5"><RuntimePerson identity={inventoryItem.ownership.owners[0]} /></td> : null}
                            {isVisible("source") ? (
                              <td className="px-2.5 py-2.5 whitespace-nowrap">
                                <span className="block text-xs font-medium">Agent Developer</span>
                                <span className="block text-[11px] text-muted-foreground">{a2aRoleLabel(inventoryItem)}</span>
                              </td>
                            ) : null}
                            {isVisible("runtime") ? (
                              <td className="px-2.5 py-2.5">
                                <span className="block text-xs font-medium">{inventoryItem.runtime.label}</span>
                                <span className="block max-w-[12rem] truncate font-mono text-[11px] text-muted-foreground">{inventoryItem.runtime.workloadName ?? inventoryItem.runtime.namespace ?? "—"}</span>
                              </td>
                            ) : null}
                            {isVisible("version") ? (
                              <td className="px-3.5 py-2.5 font-mono text-xs text-muted-foreground">
                                {inventoryItem.activeVersion ? `v${inventoryItem.activeVersion.versionNumber}` : "—"}
                              </td>
                            ) : null}
                            {isVisible("createdBy") ? <td className="px-2.5 py-2.5"><RuntimePerson identity={inventoryItem.ownership.createdBy} unavailable="Unknown" /></td> : null}
                            {isVisible("access") ? (
                              <td className="px-2.5 py-2.5 text-right">
                                <ActionTooltip label="View runtime details">
                                  <Button asChild variant="outline" size="icon" className="size-8">
                                    <Link to="/$projectId/instances/$instanceId" params={{ projectId, instanceId: inventoryItem.sourceId }} aria-label={`View ${inventoryItem.name} runtime details`}>
                                      <Eye className="size-4" />
                                    </Link>
                                  </Button>
                                </ActionTooltip>
                              </td>
                            ) : null}
                            <td className="px-3 py-2.5 text-right">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${inventoryItem.name}`}>
                                    <MoreHorizontal className="size-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem asChild>
                                    <Link to="/$projectId/instances/$instanceId" params={{ projectId, instanceId: inventoryItem.sourceId }}>
                                      <Eye />View runtime details
                                    </Link>
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => setSelectedRuntime(inventoryItem)}>
                                    <Info />Inspect inventory record
                                  </DropdownMenuItem>
                                  {permissions.canDeleteAgents ? (
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      disabled={inventoryItem.status === "DESTROYING"}
                                      onSelect={() => setDeletingInstance({
                                        id: inventoryItem.sourceId,
                                        name: inventoryItem.name,
                                        retainsMemory: false,
                                      })}
                                    >
                                      <Trash2 />
                                      {inventoryItem.status === "DESTROYING" ? "Deletion in progress" : "Delete Agent"}
                                    </DropdownMenuItem>
                                  ) : null}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </td>
                          </tr>
                        );
                      }

                      if (inventoryItem.sourceType === "MANAGED_A2A") {
                        const instance = managedById.get(inventoryItem.sourceId);
                        if (!instance) return null;
                        return (
                          <tr key={inventoryItem.id} className="transition-colors hover:bg-muted/35">
                            <td className="px-4 py-2.5">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <AgentGardenIcon type="a2a" className="size-8 shrink-0" />
                                <Link
                                  to="/$projectId/instances/$instanceId"
                                  params={{ projectId, instanceId: instance.id }}
                                  className="truncate font-medium text-link hover:underline"
                                >
                                  {instance.name}
                                </Link>
                              </div>
                            </td>
                            {isVisible("instanceId") ? <td className="px-2.5 py-2.5"><InstanceIdCell id={instance.id} /></td> : null}
                            {isVisible("status") ? <td className="px-2.5 py-2.5 whitespace-nowrap"><ManagedA2aLifecycleStatus instance={instance} /></td> : null}
                            {isVisible("type") ? (
                              <td className="px-2.5 py-2.5 whitespace-nowrap">
                                <span className="block text-xs font-medium text-foreground">Agent Garden</span>
                                <span className="block text-[11px] text-muted-foreground">{productFormLabel(inventoryItem.classification.form)} · A2A</span>
                              </td>
                            ) : null}
                            {isVisible("createdAt") ? <td className="px-2.5 py-2.5"><InstanceTimestamp value={instance.createdAt} /></td> : null}
                            {isVisible("updatedAt") ? <td className="px-2.5 py-2.5"><InstanceTimestamp value={instance.updatedAt} /></td> : null}
                            {isVisible("ownedBy") ? <td className="px-2.5 py-2.5"><RuntimePerson identity={inventoryItem.ownership.owners[0]} /></td> : null}
                            {isVisible("source") ? (
                              <td className="px-2.5 py-2.5 whitespace-nowrap">
                                <span className="block text-xs font-medium">Agent Garden</span>
                                <span className="block text-[11px] text-muted-foreground">{a2aRoleLabel(inventoryItem)}</span>
                              </td>
                            ) : null}
                            {isVisible("runtime") ? (
                              <td className="px-2.5 py-2.5">
                                <span className="block text-xs font-medium">
                                  {instance.runtime === "kubernetes" ? "Kubernetes" : "External Bridge"}
                                </span>
                                <span className="block max-w-[12rem] truncate font-mono text-[11px] text-muted-foreground">
                                  {instance.runtime === "kubernetes"
                                    ? (instance.podName ?? instance.deploymentName ?? "Pod pending")
                                    : (instance.endpoint ?? "—")}
                                </span>
                              </td>
                            ) : null}
                            {isVisible("version") ? <td className="px-3.5 py-2.5 font-mono text-xs text-muted-foreground">—</td> : null}
                            {isVisible("createdBy") ? <td className="px-2.5 py-2.5"><RuntimePerson identity={inventoryItem.ownership.createdBy} unavailable="Unknown" /></td> : null}
                            {isVisible("access") ? (
                              <td className="px-2.5 py-2.5 text-right">
                                <ActionTooltip label="View Agent and runtime details">
                                  <Button asChild variant="outline" size="icon" className="size-8">
                                    <Link to="/$projectId/instances/$instanceId" params={{ projectId, instanceId: instance.id }} aria-label={`View Agent and runtime details for ${instance.name}`}>
                                      <Eye className="size-4" />
                                    </Link>
                                  </Button>
                                </ActionTooltip>
                              </td>
                            ) : null}
                            <td className="px-3 py-2.5 text-right">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${instance.name}`}>
                                    <MoreHorizontal className="size-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem asChild>
                                    <Link to="/$projectId/instances/$instanceId" params={{ projectId, instanceId: instance.id }}>
                                      <Eye />View details
                                    </Link>
                                  </DropdownMenuItem>
                                  <DropdownMenuItem asChild>
                                    <Link to="/$projectId/agent-garden/$agentId" params={{ projectId, agentId: instance.agentId }}>
                                      <Eye />View Garden Agent
                                    </Link>
                                  </DropdownMenuItem>
                                  {permissions.canDeleteAgents ? (
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      disabled={instance.status === "DESTROYING"}
                                      onSelect={() => setDeletingInstance({
                                        id: instance.id,
                                        name: instance.name,
                                        retainsMemory: false,
                                      })}
                                    >
                                      <Trash2 />
                                      {instance.status === "DESTROYING" ? "Deletion in progress" : "Delete Agent"}
                                    </DropdownMenuItem>
                                  ) : null}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </td>
                          </tr>
                        );
                      }

                      if (inventoryItem.sourceType !== "WORKSPACE_INSTANCE") return null;
                      const agent = agentById.get(inventoryItem.sourceId);
                      if (!agent) return null;
                      const platform = getAgentPlatformPresentation(agent.agentPlatform);
                      const personalAssignment = personalByInstanceId.get(agent.id);
                      const personalHandle = personalAssignment
                        ? (personalAssignment.user.username && personalAssignment.user.username !== personalAssignment.user.email
                          ? `@${personalAssignment.user.username}`
                          : personalAssignment.user.displayName)
                        : null;

                      return (
                        <tr
                          key={inventoryItem.id}
                          className={cn(
                            "transition-colors hover:bg-muted/35",
                            search.created === agent.id && "bg-primary/5",
                          )}
                        >
                          <td className="px-4 py-2.5">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <AgentPlatformIcon platform={platform} className="size-8 shrink-0" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <Link
                                    to="/$projectId/instances/$instanceId"
                                    params={{ projectId, instanceId: agent.id }}
                                    className="truncate font-medium text-link hover:underline"
                                  >
                                    {agent.name}
                                  </Link>
                                  {personalHandle ? (
                                    <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                      Personal · {personalHandle}
                                    </span>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </td>
                          {isVisible("instanceId") ? <td className="px-2.5 py-2.5"><InstanceIdCell id={agent.id} /></td> : null}
                          {isVisible("status") ? <td className="px-2.5 py-2.5 whitespace-nowrap"><InstanceLifecycleStatus instance={agent} /></td> : null}
                          {isVisible("type") ? (
                            <td className="px-2.5 py-2.5 whitespace-nowrap">
                              <span className="block text-xs font-medium text-foreground">{platform.name}</span>
                              <span className="block text-[11px] text-muted-foreground">{productFormLabel(inventoryItem.classification.form)}</span>
                            </td>
                          ) : null}
                          {isVisible("createdAt") ? <td className="px-2.5 py-2.5"><InstanceTimestamp value={agent.createdAt} /></td> : null}
                          {isVisible("updatedAt") ? <td className="px-2.5 py-2.5"><InstanceTimestamp value={agent.updatedAt} /></td> : null}
                          {isVisible("ownedBy") ? <td className="px-2.5 py-2.5"><RuntimePerson identity={inventoryItem.ownership.owners[0]} /></td> : null}
                          {isVisible("source") ? (
                            <td className="px-2.5 py-2.5 whitespace-nowrap">
                              <span className="block text-xs font-medium">Workspace</span>
                              <span className="block text-[11px] text-muted-foreground">{collaborationRoleLabel(inventoryItem.classification.role)}</span>
                            </td>
                          ) : null}
                          {isVisible("runtime") ? (
                            <td className="px-2.5 py-2.5">
                              <span className="block text-xs font-medium">{platform.runtimeName}</span>
                              <span className="block max-w-[12rem] truncate font-mono text-[11px] text-muted-foreground">{agent.sandboxName}</span>
                            </td>
                          ) : null}
                          {isVisible("version") ? <td className="px-3.5 py-2.5 font-mono text-xs text-muted-foreground">—</td> : null}
                          {isVisible("createdBy") ? <td className="px-2.5 py-2.5"><RuntimePerson identity={inventoryItem.ownership.createdBy} unavailable="Unknown" /></td> : null}
                          {isVisible("access") ? (
                            <td className="px-2.5 py-2.5 text-right">
                              <PrimaryInstanceAction canInteract={permissions.canInteractWithAgents} instance={agent} />
                            </td>
                          ) : null}
                          <td className="px-3 py-2.5 text-right">
                            <InstanceActions
                              canDelete={permissions.canDeleteAgents}
                              canUseTerminal={permissions.canUseAgentTerminal}
                              instance={agent}
                              onDelete={() => setDeletingInstance({
                                id: agent.id,
                                name: agent.name,
                                retainsMemory: Boolean(agent.durableMemoryId),
                              })}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
              </ResourceTable>
            ) : totalInstances ? (
              <EmptyState
                icon={Boxes}
                title="No matching agents"
                description="Adjust the search or state filter."
              />
            ) : (
              <EmptyState
                icon={Boxes}
                title="No agents yet"
                description="Create an Agent to launch a managed Harness runtime."
                action={canCreateSupervisor ? (
                  <Button asChild>
                    <Link
                      to="/$projectId/instances"
                      params={{ projectId }}
                      search={{ create: "instance" }}
                    >
                      <Plus />
                      Create Agent
                    </Link>
                  </Button>
                ) : undefined}
              />
            )}
      </ResourceTableShell>

      <RuntimeInventoryDetail
        item={selectedRuntime}
        projectId={projectId}
        onOpenChange={(open) => {
          if (!open) setSelectedRuntime(null);
        }}
      />

      {permissions.canDeleteAgents && deletingInstance ? (
        <DeleteInstanceSheet
          open
          instanceName={deletingInstance.name}
          retainsMemory={deletingInstance.retainsMemory}
          deleting={remove.isPending}
          onOpenChange={(open) => {
            if (!open) setDeletingInstance(undefined);
          }}
          onConfirm={() => remove.mutate(deletingInstance.id)}
          {...(remove.error instanceof Error ? { error: remove.error.message } : {})}
        />
      ) : null}

      {canCreateSupervisor && search.create === "instance" ? (
        <CreateInstanceSheet
          open
          {...(search.platform ? { initialAgentPlatform: search.platform } : {})}
          {...(search.specialization ? { initialSpecializationId: search.specialization } : {})}
          {...(search.blueprint ? { initialBlueprintId: search.blueprint } : {})}
          {...(search.step !== undefined ? { initialStep: search.step } : {})}
          onStepUrlChange={(slug) => {
            const currentIndex = parseCreateInstanceStep(search.step);
            const targetIndex = parseCreateInstanceStep(slug);
            if (currentIndex === targetIndex && search.step === slug) return;
            void navigate({
              to: "/$projectId/instances",
              params: { projectId },
              search: (prev) => ({
                ...prev,
                create: "instance",
                step: slug,
              }),
              replace: true,
            });
          }}
          onOpenChange={(open) => {
            if (open) return;
            void navigate({
              to: "/$projectId/instances",
              params: { projectId },
              search: search.created ? { created: search.created } : {},
              replace: true,
            });
          }}
        />
      ) : null}
    </div>
  );
}
