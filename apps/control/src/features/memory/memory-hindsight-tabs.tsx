import { useMemoryFormatting } from "./use-memory-formatting";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BrainCircuit,
  Eye,
  Layers,
  Network,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import {
  ResourceTable,
  ResourceTableShell,
  resourceTableBodyClass,
  resourceTableCellClass,
  resourceTableHeaderCellClass,
  resourceTableHeaderRowClass,
  resourceTableRowClass,
} from "@/components/shared/resource-table";
import { StatusBadge } from "@/components/shared/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { errorMessage, MemoryErrorState, MemoryNotice } from "./memory-ui";

function kindBadge(kind: string) {
  switch (kind) {
    case "fact":
    case "world":
      return <Badge variant="outline" className="font-mono text-[10px]">World Fact</Badge>;
    case "experience":
      return <Badge variant="outline" className="font-mono text-[10px]">Experience</Badge>;
    case "insight":
    case "observation":
      return <Badge variant="secondary" className="font-mono text-[10px]">Observation</Badge>;
    case "mental_model":
      return <StatusBadge label="Mental Model" tone="info" />;
    case "directive":
      return <StatusBadge label="Directive" tone="warning" />;
    default:
      return <Badge variant="outline" className="font-mono text-[10px]">{kind}</Badge>;
  }
}

export function RetainMemorySheet({
  memoryId,
  memoryName,
  open,
  onOpenChange,
  onRetained,
}: {
  memoryId: string;
  memoryName: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRetained: (message: string) => Promise<void> | void;
}) {
  const [content, setContent] = useState("");
  const [context, setContext] = useState("");
  const [tagsText, setTagsText] = useState("");

  const retain = useMutation({
    mutationFn: () => {
      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      return api.retainMemoryContent(memoryId, {
        content: content.trim(),
        ...(context.trim() ? { context: context.trim() } : {}),
        ...(tags.length ? { tags } : {}),
        async: false,
      });
    },
    onSuccess: async () => {
      setContent("");
      setContext("");
      setTagsText("");
      onOpenChange(false);
      await onRetained("Content retained and indexed into Hindsight.");
    },
  });

  return (
    <EntitySheet
      open={open}
      onOpenChange={(next) => {
        if (!retain.isPending) onOpenChange(next);
      }}
      pending={retain.isPending}
      width="md"
      eyebrow="Hindsight Retain"
      title="Retain Memory"
      description={memoryName}
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            disabled={retain.isPending}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!content.trim() || retain.isPending}
            onClick={() => retain.mutate()}
          >
            <Plus className="size-3.5" />
            {retain.isPending ? "Extracting…" : "Retain"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="retain-content">Content</Label>
          <Textarea
            id="retain-content"
            rows={8}
            placeholder="Paste an architecture decision, incident summary, customer preference, or runbook note…"
            value={content}
            onChange={(event) => setContent(event.target.value)}
            maxLength={32_000}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="retain-context">Context (optional)</Label>
          <Input
            id="retain-context"
            placeholder="e.g. incident-postmortem, architecture-decision"
            value={context}
            onChange={(event) => setContext(event.target.value)}
            maxLength={500}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="retain-tags">Tags (optional, comma-separated)</Label>
          <Input
            id="retain-tags"
            placeholder="e.g. kubernetes, spiffe, production"
            value={tagsText}
            onChange={(event) => setTagsText(event.target.value)}
          />
        </div>
        {retain.error ? (
          <MemoryNotice tone="error">{errorMessage(retain.error)}</MemoryNotice>
        ) : null}
      </div>
    </EntitySheet>
  );
}

export function PlaygroundTab({
  canView,
  initialQuery = "",
  memoryId,
}: {
  canView: boolean;
  initialQuery?: string;
  memoryId: string;
}) {
  const { formatMemoryDate, formatRelativeMemoryDate } = useMemoryFormatting();
  const [mode, setMode] = useState<"recall" | "reflect">("reflect");
  const [budget, setBudget] = useState<"low" | "mid" | "high">("mid");
  const [query, setQuery] = useState(initialQuery);
  const [typeFilter, setTypeFilter] = useState<"all" | "fact" | "experience" | "insight">("all");

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);

  const recallMutation = useMutation({
    mutationFn: () =>
      api.recallMemory(memoryId, {
        query: query.trim(),
        budget,
        maxItems: 15,
        ...(typeFilter === "all" ? {} : { types: [typeFilter] }),
      }),
  });

  const reflectMutation = useMutation({
    mutationFn: () =>
      api.reflectMemory(memoryId, {
        query: query.trim(),
        budget,
      }),
  });

  const running = recallMutation.isPending || reflectMutation.isPending;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!query.trim() || running) return;
    if (mode === "recall") recallMutation.mutate();
    else reflectMutation.mutate();
  };

  if (!canView) {
    return (
      <MemoryNotice tone="warning">
        Your active Project role cannot query retained Memory content.
      </MemoryNotice>
    );
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-md border bg-muted/40 p-0.5">
              <Button
                type="button"
                size="xs"
                variant={mode === "reflect" ? "secondary" : "ghost"}
                className="gap-1.5"
                onClick={() => setMode("reflect")}
              >
                <Sparkles className="size-3.5" />
                Reflect (Reasoning)
              </Button>
              <Button
                type="button"
                size="xs"
                variant={mode === "recall" ? "secondary" : "ghost"}
                className="gap-1.5"
                onClick={() => setMode("recall")}
              >
                <Search className="size-3.5" />
                Recall (4-Way Retrieval)
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {mode === "recall" ? (
                <Select
                  value={typeFilter}
                  onValueChange={(value) =>
                    setTypeFilter(value as "all" | "fact" | "experience" | "insight")
                  }
                >
                  <SelectTrigger className="h-8 w-36 text-xs" aria-label="Recall memory type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All layers</SelectItem>
                    <SelectItem value="fact">World Facts</SelectItem>
                    <SelectItem value="experience">Experiences</SelectItem>
                    <SelectItem value="insight">Observations</SelectItem>
                  </SelectContent>
                </Select>
              ) : null}
              <Select
                value={budget}
                onValueChange={(value) => setBudget(value as "low" | "mid" | "high")}
              >
                <SelectTrigger className="h-8 w-32 text-xs" aria-label="Thinking budget">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">Budget: Low</SelectItem>
                  <SelectItem value="mid">Budget: Mid</SelectItem>
                  <SelectItem value="high">Budget: High</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
            <Input
              aria-label="Query Hindsight memory"
              className="h-10 flex-1"
              placeholder={
                mode === "reflect"
                  ? "Ask a synthesis question across retained facts, experiences, and mental models…"
                  : "Search raw World Facts, Experiences, and Observations via semantic + BM25 + entity + temporal recall…"
              }
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button
              type="submit"
              className="h-10 min-w-[7.5rem]"
              disabled={!query.trim() || running}
            >
              {running ? (
                <>
                  <RefreshCw className="size-3.5 animate-spin" />
                  Running…
                </>
              ) : mode === "reflect" ? (
                <>
                  <Sparkles className="size-3.5" />
                  Reflect
                </>
              ) : (
                <>
                  <Search className="size-3.5" />
                  Recall
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>

      {mode === "reflect" ? (
        reflectMutation.error ? (
          <MemoryNotice tone="error">{errorMessage(reflectMutation.error)}</MemoryNotice>
        ) : reflectMutation.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : reflectMutation.data ? (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(18rem,0.9fr)]">
            <Card>
              <CardHeader className="border-b py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">Reflect Synthesis</CardTitle>
                  {reflectMutation.data.usage?.totalTokens ? (
                    <Badge variant="outline" className="font-mono text-[11px]">
                      {reflectMutation.data.usage.totalTokens} tokens
                    </Badge>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="p-5">
                <div className="whitespace-pre-wrap text-sm leading-6 text-foreground">
                  {reflectMutation.data.text || "No synthesized answer returned."}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">Cited Evidence</CardTitle>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {reflectMutation.data.basedOn.length}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="divide-y p-0">
                {reflectMutation.data.basedOn.length === 0 ? (
                  <p className="p-5 text-xs text-muted-foreground">
                    No underlying memories were cited for this response.
                  </p>
                ) : (
                  reflectMutation.data.basedOn.map((cite) => (
                    <div key={`${cite.kind}-${cite.id}`} className="space-y-1.5 p-4">
                      <div className="flex items-center justify-between gap-2">
                        {kindBadge(cite.kind)}
                        {cite.occurredAt ? (
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {formatMemoryDate(cite.occurredAt, { timeStyle: undefined })}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-xs leading-5 text-foreground">{cite.text}</p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        ) : (
          <EmptyState
            icon={Sparkles}
            title="Test Hindsight Reflect"
            description="Run a multi-step reasoning query to synthesize answers with direct memory citations."
          />
        )
      ) : recallMutation.error ? (
        <MemoryNotice tone="error">{errorMessage(recallMutation.error)}</MemoryNotice>
      ) : recallMutation.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : recallMutation.data ? (
        recallMutation.data.items.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No memories recalled"
            description="Try broader terms or retain relevant context first."
          />
        ) : (
          <Card className="overflow-hidden">
            <CardHeader className="border-b py-3.5">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm">Recalled Memories</CardTitle>
                <Badge variant="secondary" className="font-mono text-[11px]">
                  {recallMutation.data.items.length} matches
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="divide-y p-0">
              {recallMutation.data.items.map(({ item, score }) => {
                const body =
                  item.kind === "experience"
                    ? `${item.title}${item.summary ? ` — ${item.summary}` : ""}`
                    : item.text;
                return (
                  <div key={item.id} className="space-y-2 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {kindBadge(item.kind)}
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {item.id}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {score > 0 ? (
                          <Badge variant="outline" className="font-mono text-[10px]">
                            score {score.toFixed(3)}
                          </Badge>
                        ) : null}
                        <span className="text-[11px] text-muted-foreground">
                          {formatRelativeMemoryDate(item.updatedAt)}
                        </span>
                      </div>
                    </div>
                    <p className="text-sm leading-6 text-foreground">{body}</p>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )
      ) : (
        <EmptyState
          icon={Search}
          title="Test 4-Way Recall"
          description="Inspect direct matches retrieved across semantic, BM25, entity graph, and temporal indexes."
        />
      )}
    </div>
  );
}

export function MentalModelsTab({
  active,
  canCurate,
  canView,
  memoryId,
  onNotice,
}: {
  active: boolean;
  canCurate: boolean;
  canView: boolean;
  memoryId: string;
  onNotice: (message: string) => void;
}) {
  const { formatRelativeMemoryDate } = useMemoryFormatting();
  const scope = useProjectQueryScope();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [sourceQuery, setSourceQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const query = useQuery({
    queryKey: scope.key("durable-memory", memoryId, "mental-models"),
    queryFn: () => api.listMemoryMentalModels(memoryId),
    enabled: active && canView,
  });

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: scope.key("durable-memory", memoryId, "mental-models"),
      }),
      queryClient.invalidateQueries({
        queryKey: scope.key("durable-memory", memoryId, "overview"),
      }),
    ]);
  };

  const create = useMutation({
    mutationFn: () =>
      api.createMemoryMentalModel(memoryId, {
        name: name.trim(),
        sourceQuery: sourceQuery.trim(),
      }),
    onSuccess: async () => {
      setCreateOpen(false);
      setName("");
      setSourceQuery("");
      onNotice("Mental model created and queued for synthesis.");
      await invalidate();
    },
  });

  const refreshModel = useMutation({
    mutationFn: (mentalModelId: string) =>
      api.refreshMemoryMentalModel(memoryId, mentalModelId),
    onSuccess: async () => {
      onNotice("Mental model refresh queued.");
      await invalidate();
    },
  });

  const removeModel = useMutation({
    mutationFn: (mentalModelId: string) =>
      api.deleteMemoryMentalModel(memoryId, mentalModelId),
    onSuccess: async () => {
      setSelectedId(null);
      onNotice("Mental model deleted.");
      await invalidate();
    },
  });

  const consolidate = useMutation({
    mutationFn: () => api.consolidateMemory(memoryId),
    onSuccess: async () => {
      onNotice("Memory consolidation triggered.");
      await invalidate();
    },
  });

  const items = query.data?.items ?? [];
  const selected = items.find((item) => item.id === selectedId) ?? null;

  if (!canView) {
    return (
      <MemoryNotice tone="warning">
        Your active Project role cannot view Mental Models.
      </MemoryNotice>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          Standing synthesized knowledge continuously refreshed from retained facts and experiences.
        </p>
        {canCurate ? (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={consolidate.isPending}
              onClick={() => consolidate.mutate()}
            >
              <RefreshCw
                className={`size-3.5 ${consolidate.isPending ? "animate-spin" : ""}`}
              />
              Consolidate
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                create.reset();
                setCreateOpen(true);
              }}
            >
              <Plus className="size-3.5" />
              New Mental Model
            </Button>
          </div>
        ) : null}
      </div>

      {consolidate.error ? (
        <MemoryNotice tone="error">{errorMessage(consolidate.error)}</MemoryNotice>
      ) : null}

      {query.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : query.error ? (
        <MemoryErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No Mental Models yet"
          description="Define a Mental Model with a standing query so Hindsight automatically distills evolving domain knowledge."
        />
      ) : (
        <ResourceTableShell>
          <ResourceTable>
            <thead>
              <tr className={resourceTableHeaderRowClass}>
                <th className={resourceTableHeaderCellClass}>Model</th>
                <th className={resourceTableHeaderCellClass}>Source Query</th>
                <th className={resourceTableHeaderCellClass}>Freshness</th>
                <th className={resourceTableHeaderCellClass}>Updated</th>
                <th className={resourceTableHeaderCellClass}>Actions</th>
              </tr>
            </thead>
            <tbody className={resourceTableBodyClass}>
              {items.map((item) => (
                <tr key={item.id} className={resourceTableRowClass}>
                  <td className={resourceTableCellClass}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className="font-medium text-link hover:underline"
                    >
                      {item.name}
                    </button>
                  </td>
                  <td className={resourceTableCellClass}>
                    <span className="line-clamp-2 max-w-md text-xs text-muted-foreground">
                      {item.sourceQuery}
                    </span>
                  </td>
                  <td className={resourceTableCellClass}>
                    <StatusBadge
                      label={
                        !item.content
                          ? "Synthesizing"
                          : item.isStale
                            ? "Stale"
                            : "Fresh"
                      }
                      tone={
                        !item.content
                          ? "info"
                          : item.isStale
                            ? "warning"
                            : "success"
                      }
                      pulse={!item.content}
                    />
                  </td>
                  <td className={resourceTableCellClass}>
                    <span className="text-xs text-muted-foreground">
                      {formatRelativeMemoryDate(item.lastRefreshedAt ?? item.createdAt)}
                    </span>
                  </td>
                  <td className={resourceTableCellClass}>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => setSelectedId(item.id)}
                      >
                        <Eye className="size-3" />
                        Inspect
                      </Button>
                      {canCurate ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={refreshModel.isPending}
                          onClick={() => refreshModel.mutate(item.id)}
                        >
                          <RefreshCw className="size-3" />
                        </Button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </ResourceTable>
        </ResourceTableShell>
      )}

      <EntitySheet
        open={createOpen}
        onOpenChange={(next) => {
          if (!create.isPending) setCreateOpen(next);
        }}
        pending={create.isPending}
        width="md"
        eyebrow="Hindsight Mental Model"
        title="New Mental Model"
        description="Hindsight continuously synthesizes and refreshes an answer for this standing query as new memories arrive."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={create.isPending}
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!name.trim() || !sourceQuery.trim() || create.isPending}
              onClick={() => create.mutate()}
            >
              {create.isPending ? "Creating…" : "Create Mental Model"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="mm-name">Name</Label>
            <Input
              id="mm-name"
              placeholder="e.g. Kubernetes Incident Playbook"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="mm-query">Source Query</Label>
            <Textarea
              id="mm-query"
              rows={4}
              placeholder="What standing question should Hindsight synthesize from retained facts and experiences?"
              value={sourceQuery}
              onChange={(event) => setSourceQuery(event.target.value)}
            />
          </div>
          {create.error ? (
            <MemoryNotice tone="error">{errorMessage(create.error)}</MemoryNotice>
          ) : null}
        </div>
      </EntitySheet>

      <EntitySheet
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
        width="lg"
        eyebrow="Mental Model"
        title={selected?.name ?? "Mental Model"}
        description={selected?.sourceQuery}
        footer={
          selected && canCurate ? (
            <>
              <Button
                type="button"
                variant="destructive"
                disabled={removeModel.isPending}
                onClick={() => removeModel.mutate(selected.id)}
              >
                <Trash2 className="size-3.5" />
                Delete
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={refreshModel.isPending}
                onClick={() => refreshModel.mutate(selected.id)}
              >
                <RefreshCw
                  className={`size-3.5 ${refreshModel.isPending ? "animate-spin" : ""}`}
                />
                Refresh synthesis
              </Button>
            </>
          ) : undefined
        }
      >
        {selected ? (
          <div className="space-y-4">
            <EntityDetailList
              items={[
                { label: "Model ID", value: selected.id },
                {
                  label: "Last refreshed",
                  value: formatRelativeMemoryDate(selected.lastRefreshedAt ?? selected.createdAt),
                },
                { label: "State", value: selected.isStale ? "Stale" : "Fresh" },
              ]}
            />
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                Synthesized Mental Model
              </p>
              <div className="whitespace-pre-wrap rounded-md border bg-muted/20 p-4 text-sm leading-6">
                {selected.content || "Synthesis is still running in Hindsight. Refresh shortly."}
              </div>
            </div>
          </div>
        ) : null}
      </EntitySheet>
    </div>
  );
}

export function EntitiesTab({
  active,
  canCurate,
  canView,
  memoryId,
}: {
  active: boolean;
  canCurate: boolean;
  canView: boolean;
  memoryId: string;
}) {
  const { formatMemoryDate, formatRelativeMemoryDate } = useMemoryFormatting();
  const scope = useProjectQueryScope();
  const [search, setSearch] = useState("");
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: scope.key("durable-memory", memoryId, "entities"),
    queryFn: () => api.listMemoryEntities(memoryId, { limit: 100 }),
    enabled: active && canView,
  });

  const detailQuery = useQuery({
    queryKey: scope.key("durable-memory", memoryId, "entity", selectedEntityId ?? ""),
    queryFn: () => api.getMemoryEntity(memoryId, selectedEntityId!),
    enabled: Boolean(selectedEntityId) && canView,
  });

  const regenerate = useMutation({
    mutationFn: (entityId: string) => api.regenerateMemoryEntity(memoryId, entityId),
    onSuccess: async () => {
      await detailQuery.refetch();
    },
  });

  const visible = useMemo(() => {
    const items = listQuery.data?.items ?? [];
    const normalized = search.trim().toLowerCase();
    if (!normalized) return items;
    return items.filter((item) =>
      item.canonicalName.toLowerCase().includes(normalized),
    );
  }, [listQuery.data, search]);

  if (!canView) {
    return (
      <MemoryNotice tone="warning">
        Your active Project role cannot inspect extracted Entities.
      </MemoryNotice>
    );
  }

  return (
    <div className="space-y-4">
      <InputGroup className="w-full max-w-sm">
        <InputGroupAddon>
          <Search className="size-3.5 text-muted-foreground" />
        </InputGroupAddon>
        <InputGroupInput
          aria-label="Filter entities"
          placeholder="Filter extracted entities (services, people, concepts)…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </InputGroup>

      {listQuery.isPending ? (
        <Skeleton className="h-48 w-full" />
      ) : listQuery.error ? (
        <MemoryErrorState error={listQuery.error} onRetry={() => void listQuery.refetch()} />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={Network}
          title="No extracted Entities yet"
          description="Hindsight automatically extracts canonical entities and tracks their observations across retained memories."
        />
      ) : (
        <ResourceTableShell>
          <ResourceTable>
            <thead>
              <tr className={resourceTableHeaderRowClass}>
                <th className={resourceTableHeaderCellClass}>Entity</th>
                <th className={resourceTableHeaderCellClass}>Mentions</th>
                <th className={resourceTableHeaderCellClass}>First Seen</th>
                <th className={resourceTableHeaderCellClass}>Last Seen</th>
                <th className={resourceTableHeaderCellClass}>Actions</th>
              </tr>
            </thead>
            <tbody className={resourceTableBodyClass}>
              {visible.map((entity) => (
                <tr key={entity.id} className={resourceTableRowClass}>
                  <td className={resourceTableCellClass}>
                    <button
                      type="button"
                      onClick={() => setSelectedEntityId(entity.id)}
                      className="font-medium text-link hover:underline"
                    >
                      {entity.canonicalName}
                    </button>
                  </td>
                  <td className={resourceTableCellClass}>
                    <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
                      {entity.mentionCount}
                    </Badge>
                  </td>
                  <td className={resourceTableCellClass}>
                    <span className="text-xs text-muted-foreground">
                      {formatMemoryDate(entity.firstSeen, { timeStyle: undefined })}
                    </span>
                  </td>
                  <td className={resourceTableCellClass}>
                    <span className="text-xs text-muted-foreground">
                      {formatRelativeMemoryDate(entity.lastSeen)}
                    </span>
                  </td>
                  <td className={resourceTableCellClass}>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setSelectedEntityId(entity.id)}
                    >
                      <Eye className="size-3" />
                      Inspect
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </ResourceTable>
        </ResourceTableShell>
      )}

      <EntitySheet
        open={Boolean(selectedEntityId)}
        onOpenChange={(open) => {
          if (!open) setSelectedEntityId(null);
        }}
        width="md"
        eyebrow="Hindsight Entity"
        title={detailQuery.data?.canonicalName ?? "Entity"}
        footer={
          selectedEntityId && canCurate ? (
            <Button
              type="button"
              variant="outline"
              disabled={regenerate.isPending}
              onClick={() => regenerate.mutate(selectedEntityId)}
            >
              <RefreshCw
                className={`size-3.5 ${regenerate.isPending ? "animate-spin" : ""}`}
              />
              Regenerate observations
            </Button>
          ) : undefined
        }
      >
        {detailQuery.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : detailQuery.error ? (
          <MemoryNotice tone="error">{errorMessage(detailQuery.error)}</MemoryNotice>
        ) : detailQuery.data ? (
          <div className="space-y-4">
            <EntityDetailList
              items={[
                { label: "Entity ID", value: detailQuery.data.id },
                { label: "Mentions", value: String(detailQuery.data.mentionCount) },
                {
                  label: "First seen",
                  value: formatMemoryDate(detailQuery.data.firstSeen),
                },
                {
                  label: "Last seen",
                  value: formatRelativeMemoryDate(detailQuery.data.lastSeen),
                },
              ]}
            />
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">
                Synthesized Observations ({detailQuery.data.observations.length})
              </p>
              {detailQuery.data.observations.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No consolidated observations for this entity yet.
                </p>
              ) : (
                <div className="divide-y rounded-md border">
                  {detailQuery.data.observations.map((obs, idx) => (
                    <div key={idx} className="space-y-1 p-3">
                      <p className="text-xs leading-5">{obs.text}</p>
                      {obs.mentionedAt ? (
                        <p className="font-mono text-[10px] text-muted-foreground">
                          {formatMemoryDate(obs.mentionedAt)}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </EntitySheet>
    </div>
  );
}

export function CognitiveProfileSection({
  active,
  canManage,
  memoryId,
  onNotice,
}: {
  active: boolean;
  canManage: boolean;
  memoryId: string;
  onNotice: (message: string) => void;
}) {
  const scope = useProjectQueryScope();
  const queryClient = useQueryClient();
  const profileQuery = useQuery({
    queryKey: scope.key("durable-memory", memoryId, "profile"),
    queryFn: () => api.getMemoryProfile(memoryId),
    enabled: active,
  });

  const [mission, setMission] = useState("");
  const [skepticism, setSkepticism] = useState(3);
  const [literalism, setLiteralism] = useState(3);
  const [empathy, setEmpathy] = useState(3);
  const [initialized, setInitialized] = useState(false);

  const [directiveName, setDirectiveName] = useState("");
  const [directiveContent, setDirectiveContent] = useState("");

  useEffect(() => {
    if (!profileQuery.data || initialized) return;
    setMission(profileQuery.data.mission);
    setSkepticism(profileQuery.data.disposition.skepticism);
    setLiteralism(profileQuery.data.disposition.literalism);
    setEmpathy(profileQuery.data.disposition.empathy);
    setInitialized(true);
  }, [profileQuery.data, initialized]);

  const saveProfile = useMutation({
    mutationFn: () =>
      api.updateMemoryProfile(memoryId, {
        mission: mission.trim(),
        disposition: { skepticism, literalism, empathy },
      }),
    onSuccess: async () => {
      onNotice("Cognitive profile updated.");
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: scope.key("durable-memory", memoryId, "profile"),
        }),
        queryClient.invalidateQueries({
          queryKey: scope.key("durable-memory", memoryId, "overview"),
        }),
      ]);
    },
  });

  const addDirective = useMutation({
    mutationFn: () =>
      api.createMemoryDirective(memoryId, {
        name: directiveName.trim(),
        content: directiveContent.trim(),
      }),
    onSuccess: async () => {
      setDirectiveName("");
      setDirectiveContent("");
      onNotice("Directive added.");
      await profileQuery.refetch();
    },
  });

  const removeDirective = useMutation({
    mutationFn: (directiveId: string) =>
      api.deleteMemoryDirective(memoryId, directiveId),
    onSuccess: async () => {
      onNotice("Directive removed.");
      await profileQuery.refetch();
    },
  });

  if (profileQuery.isPending) {
    return <Skeleton className="h-44 w-full" />;
  }
  if (profileQuery.error) {
    return <MemoryNotice tone="error">{errorMessage(profileQuery.error)}</MemoryNotice>;
  }

  const traits = [
    { label: "Skepticism", hint: "1 trusting → 5 rigorous", value: skepticism, set: setSkepticism },
    { label: "Literalism", hint: "1 interpretive → 5 exact", value: literalism, set: setLiteralism },
    { label: "Empathy", hint: "1 detached → 5 empathetic", value: empathy, set: setEmpathy },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Label htmlFor="bank-mission">Bank Mission</Label>
        <Textarea
          id="bank-mission"
          rows={3}
          disabled={!canManage}
          placeholder="Define the Agent's domain priorities for reflect() and consolidation…"
          value={mission}
          onChange={(event) => setMission(event.target.value)}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        {traits.map((trait) => (
          <div key={trait.label} className="space-y-2 rounded-md border bg-muted/15 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">{trait.label}</span>
              <span className="font-mono font-semibold">{trait.value} / 5</span>
            </div>
            <input
              type="range"
              min={1}
              max={5}
              step={1}
              disabled={!canManage}
              value={trait.value}
              onChange={(event) => trait.set(Number(event.target.value))}
              className="w-full accent-primary"
              aria-label={trait.label}
            />
            <p className="text-[11px] text-muted-foreground">{trait.hint}</p>
          </div>
        ))}
      </div>

      {canManage ? (
        <div className="flex items-center justify-between gap-3">
          {saveProfile.error ? (
            <span className="text-xs text-destructive">{errorMessage(saveProfile.error)}</span>
          ) : (
            <span />
          )}
          <Button
            type="button"
            size="sm"
            disabled={saveProfile.isPending}
            onClick={() => saveProfile.mutate()}
          >
            <BrainCircuit className="size-3.5" />
            {saveProfile.isPending ? "Saving…" : "Save Cognitive Profile"}
          </Button>
        </div>
      ) : null}

      <div className="space-y-3 border-t pt-5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-medium">Directives (Hard Rules)</h3>
          <Badge variant="secondary" className="font-mono text-[11px]">
            {profileQuery.data?.directives.length ?? 0}
          </Badge>
        </div>
        {(profileQuery.data?.directives ?? []).length > 0 ? (
          <div className="divide-y rounded-md border">
            {profileQuery.data!.directives.map((dir) => (
              <div key={dir.id} className="flex items-start justify-between gap-3 p-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold">{dir.name}</span>
                    <StatusBadge
                      label={dir.isActive ? "Active" : "Inactive"}
                      tone={dir.isActive ? "success" : "neutral"}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">{dir.content}</p>
                </div>
                {canManage ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={removeDirective.isPending}
                    onClick={() => removeDirective.mutate(dir.id)}
                    aria-label={`Delete directive ${dir.name}`}
                  >
                    <Trash2 className="size-3.5 text-muted-foreground" />
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No hard directives configured.
          </p>
        )}

        {canManage ? (
          <div className="grid gap-2 sm:grid-cols-[12rem_minmax(0,1fr)_auto]">
            <Input
              placeholder="Rule name"
              value={directiveName}
              onChange={(event) => setDirectiveName(event.target.value)}
            />
            <Input
              placeholder="Rule enforced during reflect(), e.g. Always cite Kubernetes namespace…"
              value={directiveContent}
              onChange={(event) => setDirectiveContent(event.target.value)}
            />
            <Button
              type="button"
              variant="outline"
              disabled={!directiveName.trim() || !directiveContent.trim() || addDirective.isPending}
              onClick={() => addDirective.mutate()}
            >
              <Plus className="size-3.5" />
              Add
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
