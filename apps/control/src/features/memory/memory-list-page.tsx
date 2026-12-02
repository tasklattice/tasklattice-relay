import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  hasValidatedEmbeddingModel,
  type MemoryResourceView,
  type MemoryStatus as MemoryStatusValue,
} from "@tali/contracts";
import {
  ArrowRight,
  BrainCircuit,
  Download,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmbeddingModelSetupNotice } from "@/components/providers/embedding-model-setup-notice";
import { DeleteEntitySheet } from "@/components/shared/delete-entity-sheet";
import { EmptyState } from "@/components/shared/empty-state";
import { EntitySheet } from "@/components/shared/entity-sheet";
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
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import {
  CursorPagination,
  errorMessage,
  memoryEmptyCopy,
  MemoryNotice,
  MemoryStatus,
  saveDownloadedFile,
} from "./memory-ui";

const PAGE_SIZE = 20;
type StatusFilter = "all" | Extract<MemoryStatusValue, "ready" | "unbound" | "degraded" | "provisioning" | "deletion_failed">;
type MemorySortField = "displayName" | "status" | "createdAt" | "lastActivityAt";

export function MemoryListPage() {
  const projectId = useCurrentProjectId();
  const permissions = useProjectPermissions();
  const scope = useProjectQueryScope();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [queryDraft, setQueryDraft] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sortField, setSortField] = useState<MemorySortField>("createdAt");
  const [sortDirection, setSortDirection] = useState<ResourceSortDirection>("desc");
  const [cursor, setCursor] = useState<string | undefined>();
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [renameTarget, setRenameTarget] = useState<MemoryResourceView | null>(null);
  const [renameName, setRenameName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<MemoryResourceView | null>(null);
  const [notice, setNotice] = useState("");

  const models = useQuery({
    queryKey: scope.key("model-deployments"),
    queryFn: api.listModelDeployments,
    enabled: permissions.canViewMemories,
  });
  const embeddingModelReady = hasValidatedEmbeddingModel(models.data ?? []);

  const memories = useQuery({
    queryKey: scope.key("durable-memories", cursor ?? "first", query, status),
    queryFn: () => api.listMemories({
      ...(cursor ? { cursor } : {}),
      limit: PAGE_SIZE,
      ...(query ? { query } : {}),
      ...(status === "all" ? {} : { statuses: [status] }),
    }),
    enabled: permissions.canViewMemories,
    refetchInterval: (result) => result.state.data?.items.some((memory) =>
      ["provisioning", "degraded", "deleting"].includes(memory.status)
    ) ? 5_000 : false,
  });

  const invalidateList = () => queryClient.invalidateQueries({ queryKey: scope.key("durable-memories") });
  const create = useMutation({
    mutationFn: () => {
      if (!embeddingModelReady) {
        throw new Error("Configure a validated embedding model before creating Durable Memory.");
      }
      return api.createMemory({ displayName: createName });
    },
    onSuccess: async (memory) => {
      await invalidateList();
      setCreateOpen(false);
      setCreateName("");
      await navigate({
        to: "/$projectId/memory/$memoryId",
        params: { projectId, memoryId: memory.id },
      });
    },
  });
  const rename = useMutation({
    mutationFn: () => {
      if (!renameTarget) throw new Error("Select a Memory to rename.");
      return api.renameMemory(renameTarget.id, renameName);
    },
    onSuccess: async (memory) => {
      setRenameTarget(null);
      setNotice(`“${memory.displayName}” was renamed.`);
      await invalidateList();
    },
  });
  const remove = useMutation({
    mutationFn: () => {
      if (!deleteTarget) throw new Error("Select a Memory to delete.");
      return api.deleteMemory(deleteTarget.id, deleteTarget.displayName);
    },
    onSuccess: async () => {
      const name = deleteTarget?.displayName;
      setDeleteTarget(null);
      setNotice(`“${name}” was verified as deleted.`);
      await invalidateList();
    },
  });
  const exportMemory = useMutation({
    mutationFn: async (memory: MemoryResourceView) => {
      const grant = await api.authorizeMemoryExport(memory.id);
      const file = await api.downloadMemoryExport(grant.downloadUrl, `${memory.displayName}.json`);
      saveDownloadedFile(file.blob, file.fileName);
      return memory;
    },
    onSuccess: (memory) => setNotice(`Export for “${memory.displayName}” was downloaded.`),
  });

  const selectStatus = (next: StatusFilter) => {
    setStatus(next);
    setCursor(undefined);
    setCursorHistory([]);
  };

  const toggleSort = (field: MemorySortField) => {
    if (sortField === field) {
      setSortDirection((current) => (current === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection(field === "displayName" || field === "status" ? "asc" : "desc");
    }
  };

  const rawItems = memories.data?.items ?? [];
  const sortedItems = useMemo(() => {
    const normalizedFilter = queryDraft.trim().toLowerCase();
    const filtered = normalizedFilter && normalizedFilter !== query.toLowerCase()
      ? rawItems.filter((item) =>
          `${item.displayName} ${item.id} ${item.activeBinding?.instanceId ?? ""} ${item.activeBinding?.runtimeType ?? ""}`
            .toLowerCase()
            .includes(normalizedFilter),
        )
      : rawItems;
    const factor = sortDirection === "asc" ? 1 : -1;
    return [...filtered].sort((left, right) => {
      if (sortField === "displayName") {
        return left.displayName.localeCompare(right.displayName) * factor;
      }
      if (sortField === "status") {
        return left.status.localeCompare(right.status) * factor || left.displayName.localeCompare(right.displayName);
      }
      const leftVal = sortField === "createdAt" ? left.createdAt : left.lastActivityAt;
      const rightVal = sortField === "createdAt" ? right.createdAt : right.lastActivityAt;
      const leftTime = leftVal ? new Date(leftVal).getTime() : 0;
      const rightTime = rightVal ? new Date(rightVal).getTime() : 0;
      return ((Number.isNaN(leftTime) ? 0 : leftTime) - (Number.isNaN(rightTime) ? 0 : rightTime)) * factor;
    });
  }, [query, queryDraft, rawItems, sortDirection, sortField]);

  if (!permissions.canViewMemories) {
    return (
      <div className="space-y-5">
        <PageHeader title="Memory" />
        <MemoryNotice tone="warning">Your active Project role does not grant access to Durable Memory resources.</MemoryNotice>
      </div>
    );
  }

  const totalCount = memories.data?.totalCount ?? sortedItems.length;
  const degradedCount = rawItems.filter(({ status: itemStatus }) => itemStatus === "degraded" || itemStatus === "deletion_failed").length;
  const emptyCopy = memoryEmptyCopy(Boolean(queryDraft.trim() || query || status !== "all"));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Memory"
        actions={!permissions.canManageMemories && !permissions.canManageProject ? undefined : models.isPending ? (
          <Button disabled>Checking embedding…</Button>
        ) : models.error ? (
          <Button disabled>Embedding unavailable</Button>
        ) : !embeddingModelReady && permissions.canManageProject ? (
          <Button asChild>
            <Link
              to="/$projectId/setting"
              params={{ projectId }}
              search={{ section: "models" }}
            >
              Configure embedding <ArrowRight />
            </Link>
          </Button>
        ) : embeddingModelReady && permissions.canManageMemories ? (
          <Button onClick={() => {
            create.reset();
            setCreateName("");
            setCreateOpen(true);
          }}>
            <Plus /> Create Memory
          </Button>
        ) : undefined}
      />

      {models.error ? (
        <MemoryNotice tone="error">
          Embedding model availability could not be loaded: {models.error.message}
        </MemoryNotice>
      ) : !models.isPending && !embeddingModelReady ? (
        <EmbeddingModelSetupNotice
          canManageProject={permissions.canManageProject}
          projectId={projectId}
          showAction={false}
        />
      ) : null}

      {notice ? <MemoryNotice tone="success">{notice}</MemoryNotice> : null}
      {degradedCount ? (
        <MemoryNotice tone="warning">
          {degradedCount} Memory {degradedCount === 1 ? "resource needs" : "resources need"} attention. Open the resource to inspect recovery actions.
        </MemoryNotice>
      ) : null}
      {exportMemory.error ? <MemoryNotice tone="error">{errorMessage(exportMemory.error)}</MemoryNotice> : null}

      <ResourceTableShell
        toolbar={(
          <>
            <form
              className="w-full sm:w-72"
              onSubmit={(event) => {
                event.preventDefault();
                setQuery(queryDraft.trim());
                setCursor(undefined);
                setCursorHistory([]);
              }}
            >
              <label className="block w-full">
                <span className="sr-only">Search Memory resources</span>
                <InputGroup className="h-9 rounded-md">
                  <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
                  <InputGroupInput
                    value={queryDraft}
                    onChange={(event) => {
                      const next = event.target.value;
                      setQueryDraft(next);
                      if (!next.trim() && query) {
                        setQuery("");
                        setCursor(undefined);
                        setCursorHistory([]);
                      }
                    }}
                    placeholder="Filter by name, ID, or bound agent…"
                  />
                </InputGroup>
              </label>
            </form>
            <Select value={status} onValueChange={(value) => selectStatus(value as StatusFilter)}>
              <SelectTrigger aria-label="Filter Memory status" className="h-9 w-[calc(100%-3.5rem)] sm:w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All states</SelectItem>
                <SelectItem value="ready">Ready</SelectItem>
                <SelectItem value="unbound">Unbound</SelectItem>
                <SelectItem value="provisioning">Provisioning</SelectItem>
                <SelectItem value="degraded">Degraded</SelectItem>
                <SelectItem value="deletion_failed">Deletion failed</SelectItem>
              </SelectContent>
            </Select>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
                {memories.isPending ? "Loading…" : `${sortedItems.length} of ${totalCount} memories`}
              </span>
              <ResourceActionTooltip label={memories.isFetching ? "Refreshing" : "Refresh"}>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-9"
                  disabled={memories.isFetching}
                  aria-label="Refresh Memory resources"
                  onClick={() => void memories.refetch()}
                >
                  {memories.isFetching ? <Spinner /> : <RefreshCw className="size-3.5" />}
                </Button>
              </ResourceActionTooltip>
            </div>
          </>
        )}
        footer={sortedItems.length ? (
          <CursorPagination
            canPrevious={cursorHistory.length > 0}
            canNext={Boolean(memories.data?.nextCursor)}
            itemCount={sortedItems.length}
            totalCount={totalCount}
            onPrevious={() => {
              const history = [...cursorHistory];
              const previous = history.pop();
              setCursorHistory(history);
              setCursor(previous || undefined);
            }}
            onNext={() => {
              if (!memories.data?.nextCursor) return;
              setCursorHistory((history) => [...history, cursor ?? ""]);
              setCursor(memories.data.nextCursor ?? undefined);
            }}
          />
        ) : undefined}
      >
        {memories.isPending ? (
          <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Spinner />Loading Memory…
          </div>
        ) : memories.error ? (
          <EmptyState
            icon={BrainCircuit}
            title="Unable to load Memory"
            description={errorMessage(memories.error) || "Retry to load Durable Memory resources."}
            action={<Button variant="outline" onClick={() => void memories.refetch()}><RefreshCw />Retry</Button>}
          />
        ) : sortedItems.length ? (
          <ResourceTable minWidthClassName="min-w-0">
            <thead>
              <tr className={resourceTableHeaderRowClass}>
                <th scope="col" className={`${resourceTableHeaderCellClass} pl-4`}>
                  <ResourceSortableHeader label="Name" field="displayName" activeField={sortField} direction={sortDirection} onSort={toggleSort} />
                </th>
                <th scope="col" className={resourceTableHeaderCellClass}>Memory ID</th>
                <th scope="col" className={resourceTableHeaderCellClass}>
                  <ResourceSortableHeader label="State" field="status" activeField={sortField} direction={sortDirection} onSort={toggleSort} />
                </th>
                <th scope="col" className={resourceTableHeaderCellClass}>Bound Agent</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Content</th>
                <th scope="col" className={resourceTableHeaderCellClass}>
                  <ResourceSortableHeader label="Created" field="createdAt" activeField={sortField} direction={sortDirection} onSort={toggleSort} />
                </th>
                <th scope="col" className={resourceTableHeaderCellClass}>
                  <ResourceSortableHeader label="Last activity" field="lastActivityAt" activeField={sortField} direction={sortDirection} onSort={toggleSort} />
                </th>
                <th scope="col" className="w-12 px-3 py-2.5 text-right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className={resourceTableBodyClass}>
              {sortedItems.map((memory) => (
                <tr key={memory.id} className={resourceTableRowClass}>
                  <td className="px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/30">
                        <img src="/assets/brands/hindsight-favicon.png" alt="" className="size-5 object-contain" />
                      </span>
                      <Link
                        to="/$projectId/memory/$memoryId"
                        params={{ projectId, memoryId: memory.id }}
                        className="truncate font-medium text-link hover:underline"
                      >
                        {memory.displayName}
                      </Link>
                    </div>
                  </td>
                  <td className={resourceTableCellClass}>
                    <ResourceCopyableId
                      id={memory.id}
                      displayText={`${memory.id.slice(0, 8)}…`}
                      label="Memory ID"
                    />
                  </td>
                  <td className={`${resourceTableCellClass} whitespace-nowrap`}>
                    <MemoryStatus status={memory.status} />
                  </td>
                  <td className={`${resourceTableCellClass} whitespace-nowrap`}>
                    {memory.activeBinding ? (
                      <div>
                        <Link
                          to="/$projectId/instances/$instanceId"
                          params={{ projectId, instanceId: memory.activeBinding.instanceId }}
                          className="block font-mono text-xs font-medium text-link hover:underline"
                        >
                          {memory.activeBinding.instanceId}
                        </Link>
                        <span className="block text-[11px] capitalize text-muted-foreground">
                          {memory.activeBinding.runtimeType}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-muted-foreground">Unbound</span>
                    )}
                  </td>
                  <td className={`${resourceTableCellClass} whitespace-nowrap`}>
                    <div className="flex items-center gap-3 text-xs tabular-nums">
                      <CompactMetric label="Conv" value={memory.counts?.conversations} />
                      <CompactMetric label="Facts" value={memory.counts?.facts} />
                      <CompactMetric label="Exp" value={memory.counts?.experiences} />
                    </div>
                  </td>
                  <td className={resourceTableCellClass}>
                    <ResourceTimestamp value={memory.createdAt} />
                  </td>
                  <td className={resourceTableCellClass}>
                    <ResourceTimestamp value={memory.lastActivityAt} emptyLabel="Never" />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${memory.displayName}`}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem asChild>
                          <Link to="/$projectId/memory/$memoryId" params={{ projectId, memoryId: memory.id }}>
                            <ArrowRight />Open
                          </Link>
                        </DropdownMenuItem>
                        {permissions.canManageMemories ? (
                          <DropdownMenuItem
                            variant="edit"
                            onSelect={() => {
                              rename.reset();
                              setRenameTarget(memory);
                              setRenameName(memory.displayName);
                            }}
                          >
                            <Pencil />Rename
                          </DropdownMenuItem>
                        ) : null}
                        {permissions.canExportMemories ? (
                          <DropdownMenuItem
                            disabled={exportMemory.isPending}
                            onSelect={() => exportMemory.mutate(memory)}
                          >
                            <Download />Export
                          </DropdownMenuItem>
                        ) : null}
                        {permissions.canPurgeMemories ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              variant="destructive"
                              onSelect={() => {
                                remove.reset();
                                setDeleteTarget(memory);
                              }}
                            >
                              <Trash2 />Delete Memory
                            </DropdownMenuItem>
                          </>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </ResourceTable>
        ) : (
          <EmptyState
            icon={BrainCircuit}
            title={emptyCopy.title}
            description={emptyCopy.description}
            action={!query && !queryDraft.trim() && status === "all" && embeddingModelReady && permissions.canManageMemories ? (
              <Button className="h-9" onClick={() => setCreateOpen(true)}>
                <Plus />Create Memory
              </Button>
            ) : undefined}
          />
        )}
      </ResourceTableShell>

      <EntitySheet
        open={createOpen}
        onOpenChange={(open) => { if (!create.isPending) setCreateOpen(open); }}
        eyebrow="Durable Memory"
        title="Create Memory"
        description="Create a Project-level Memory that can be attached to one Agent at a time."
        width="md"
        footer={(
          <>
            <Button variant="outline" disabled={create.isPending} onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button disabled={!embeddingModelReady || !createName.trim() || create.isPending} onClick={() => create.mutate()}>
              {create.isPending ? "Creating…" : "Create Memory"}
            </Button>
          </>
        )}
      >
        <div className="space-y-2">
          <Label htmlFor="memory-create-name" required>Name</Label>
          <Input
            id="memory-create-name"
            autoFocus
            className="h-10"
            required
            value={createName}
            onChange={(event) => setCreateName(event.target.value)}
            placeholder="Customer Support Memory"
            maxLength={120}
          />
        </div>
        <p className="mt-3 text-xs leading-5 text-muted-foreground">
          The Memory remains available when its Agent is deleted or replaced.
        </p>
        {create.error ? <div className="mt-4"><MemoryNotice tone="error">{errorMessage(create.error)}</MemoryNotice></div> : null}
      </EntitySheet>

      <EntitySheet
        open={Boolean(renameTarget)}
        onOpenChange={(open) => { if (!open && !rename.isPending) setRenameTarget(null); }}
        eyebrow="Durable Memory"
        title="Rename Memory"
        description="The provider content and runtime binding are not changed."
        width="md"
        footer={(
          <>
            <Button variant="outline" disabled={rename.isPending} onClick={() => setRenameTarget(null)}>Cancel</Button>
            <Button variant="edit" disabled={!renameName.trim() || rename.isPending} onClick={() => rename.mutate()}>
              {rename.isPending ? "Saving…" : "Save name"}
            </Button>
          </>
        )}
      >
        <div className="space-y-2">
          <Label htmlFor="memory-rename-name">Name</Label>
          <Input
            id="memory-rename-name"
            autoFocus
            className="h-10"
            value={renameName}
            onChange={(event) => setRenameName(event.target.value)}
            maxLength={120}
          />
        </div>
        {rename.error ? <div className="mt-4"><MemoryNotice tone="error">{errorMessage(rename.error)}</MemoryNotice></div> : null}
      </EntitySheet>

      {deleteTarget ? (
        <DeleteEntitySheet
          open
          onOpenChange={(open) => { if (!open && !remove.isPending) setDeleteTarget(null); }}
          title="Delete Memory"
          description={<>Permanently delete <strong>{deleteTarget.displayName}</strong> and its retained content.</>}
          entityName={deleteTarget.displayName}
          confirmLabel={deleteTarget.status === "deletion_failed" ? "Retry deletion" : "Delete Memory"}
          deleting={remove.isPending}
          blocked={Boolean(deleteTarget.activeBinding)}
          blockedActionLabel="Open Memory settings"
          blockedAction={() => void navigate({ to: "/$projectId/memory/$memoryId", params: { projectId, memoryId: deleteTarget.id } })}
          impactDescription="The provider-side Memory is deleted and verified absent before Relay reports success. This action cannot be undone."
          onConfirm={() => remove.mutate()}
          {...(errorMessage(remove.error) ? { error: errorMessage(remove.error) } : {})}
        >
          {deleteTarget.activeBinding ? (
            <MemoryNotice tone="warning">
              Detach this Memory from Agent {deleteTarget.activeBinding.instanceId} before deleting it.
            </MemoryNotice>
          ) : null}
        </DeleteEntitySheet>
      ) : null}
    </div>
  );
}

function CompactMetric({ label, value }: { label: string; value: number | undefined }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <strong className="text-xs font-semibold tabular-nums text-foreground">{value ?? "—"}</strong>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </span>
  );
}
