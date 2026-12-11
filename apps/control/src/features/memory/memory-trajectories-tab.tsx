import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Brain,
  Check,
  Code2,
  Download,
  LoaderCircle,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatPlatformDateTime } from "@/lib/platform-preferences";

export interface MemoryTrajectoryItem {
  id: string;
  projectId: string;
  memoryId: string | null;
  instanceId: string;
  userId: string;
  sessionId: string;
  messageKey: string;
  modelRoutingId: string | null;
  modelAlias: string | null;
  userPrompt: string;
  assistantReply: string;
  recalledMemories: Array<{ id?: string; type?: string; text: string }>;
  steps: Record<string, unknown>[];
  feedbackRating: "up" | "down" | null;
  feedbackTags: string[];
  feedbackNote: string | null;
  feedbackAt: string | null;
  syncedToMemory: boolean;
  memoryDocumentId: string | null;
  curationStatus: "pending" | "approved" | "excluded";
  curatedBy: string | null;
  curatedAt: string | null;
  curatedNote: string | null;
  redacted: boolean;
  createdAt: string;
  updatedAt: string;
}

interface MemoryTrajectoriesResponse {
  summary: {
    total: number;
    up: number;
    down: number;
    pending: number;
    approved: number;
    excluded: number;
    syncedToMemory: number;
  };
  items: MemoryTrajectoryItem[];
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "include", ...init });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    let message = `Request failed (${response.status}).`;
    try {
      const parsed = JSON.parse(text) as { detail?: string; error?: string };
      message = parsed.detail || parsed.error || message;
    } catch {
      if (text.trim()) message = text.slice(0, 200);
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export function MemoryTrajectoriesTab({
  projectId,
  memoryId,
  canCurate,
  canExport,
  canPurge,
  onNotice,
}: {
  projectId: string;
  memoryId: string;
  canCurate: boolean;
  canExport: boolean;
  canPurge: boolean;
  onNotice: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "excluded">("all");
  const [ratingFilter, setRatingFilter] = useState<"all" | "up" | "down">("all");
  const [inspectItem, setInspectItem] = useState<MemoryTrajectoryItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MemoryTrajectoryItem | null>(null);

  const basePath = `/api/v1/projects/${encodeURIComponent(projectId)}/memories/${encodeURIComponent(memoryId)}/trajectories`;

  const query = useQuery({
    queryKey: ["memory-trajectories", projectId, memoryId, statusFilter, ratingFilter],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (ratingFilter !== "all") params.set("rating", ratingFilter);
      const qs = params.toString();
      return fetchJson<MemoryTrajectoriesResponse>(`${basePath}${qs ? `?${qs}` : ""}`, { signal });
    },
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["memory-trajectories", projectId, memoryId] });
  };

  const curateMutation = useMutation({
    mutationFn: ({
      trajectoryId,
      patch,
    }: {
      trajectoryId: string;
      patch: { curationStatus?: "pending" | "approved" | "excluded"; redact?: boolean };
    }) =>
      fetchJson<MemoryTrajectoryItem>(`${basePath}/${encodeURIComponent(trajectoryId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      }),
    onSuccess: (updated) => {
      invalidate();
      if (inspectItem?.id === updated.id) setInspectItem(updated);
      onNotice(
        updated.curationStatus === "approved"
          ? "Trajectory approved for Evaluation & RL export."
          : updated.curationStatus === "excluded"
            ? "Trajectory excluded from export."
            : updated.redacted
              ? "Sensitive tokens and emails were redacted."
              : "Trajectory updated.",
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (trajectoryId: string) =>
      fetchJson(`${basePath}/${encodeURIComponent(trajectoryId)}`, { method: "DELETE" }),
    onSuccess: () => {
      setInspectItem(null);
      setDeleteTarget(null);
      invalidate();
      onNotice("Trajectory deleted.");
    },
  });

  const exportMutation = useMutation({
    mutationFn: async (format: "atif-jsonl" | "dpo-pairs") => {
      const response = await fetch(`${basePath}/export`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ format, includePending: false }),
      });
      if (!response.ok) {
        throw new Error(`Export failed (${response.status}).`);
      }
      const count = Number(response.headers.get("x-trajectory-count") ?? "0");
      const disposition = response.headers.get("content-disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? `${memoryId}-${format}.jsonl`;
      const blob = await response.blob();
      if (count === 0) {
        onNotice(
          format === "dpo-pairs"
            ? "No approved negative trajectories with human corrections to export yet."
            : "No approved trajectories to export yet. Approve at least one record first.",
        );
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
      onNotice(`Exported ${count} compliant ${format === "dpo-pairs" ? "DPO pair(s)" : "ATIF v1.2 record(s)"} to ${filename}.`);
    },
  });

  const summary = query.data?.summary;
  const items = query.data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
            {(["all", "pending", "approved", "excluded"] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={cn(
                  "rounded-md px-2.5 py-1 capitalize transition-colors",
                  statusFilter === status
                    ? "bg-background font-medium text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {status}
                {summary ? (
                  <span className="ml-1 font-mono text-[10px] text-muted-foreground">
                    {status === "all" ? summary.total : summary[status]}
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5">
            {(["all", "up", "down"] as const).map((rating) => (
              <button
                key={rating}
                type="button"
                onClick={() => setRatingFilter(rating)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors",
                  ratingFilter === rating
                    ? "bg-background font-medium text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {rating === "up" ? (
                  <ThumbsUp className="size-3 text-emerald-600 dark:text-emerald-400" />
                ) : rating === "down" ? (
                  <ThumbsDown className="size-3 text-amber-600 dark:text-amber-400" />
                ) : (
                  <span>All ratings</span>
                )}
                {summary && rating !== "all" ? (
                  <span className="font-mono text-[10px] text-muted-foreground">{summary[rating]}</span>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        {canExport ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate("atif-jsonl")}
            >
              <Download className="size-3.5" />
              Export ATIF v1.2
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 text-xs"
              disabled={exportMutation.isPending}
              onClick={() => exportMutation.mutate("dpo-pairs")}
            >
              <Download className="size-3.5" />
              Export DPO Pairs
            </Button>
          </div>
        ) : null}
      </div>

      {summary ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
            <div className="text-[11px] text-muted-foreground">Captured turns</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{summary.total}</div>
          </div>
          <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
            <div className="text-[11px] text-muted-foreground">Approved for Eval / RL</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {summary.approved}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
            <div className="text-[11px] text-muted-foreground">Synced to Memory</div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-primary">
              {summary.syncedToMemory}
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card px-3.5 py-2.5">
            <div className="text-[11px] text-muted-foreground">Feedback split</div>
            <div className="mt-0.5 font-mono text-sm font-medium tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400">{summary.up} up</span>
              {" · "}
              <span className="text-amber-600 dark:text-amber-400">{summary.down} down</span>
            </div>
          </div>
        </div>
      ) : null}

      {query.isPending ? (
        <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
          <LoaderCircle className="mr-2 size-4 animate-spin" />
          Loading ATIF trajectories…
        </div>
      ) : query.isError ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs text-destructive">
          {query.error instanceof Error ? query.error.message : "Failed to load trajectories."}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-12 text-center">
          <p className="text-sm font-medium text-foreground">No rated trajectories yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Rate Personal Hermes replies with thumbs up or down in Chat to capture ATIF v1.2 trajectories and corrective lessons.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <article key={item.id} className="rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {item.feedbackRating === "up" ? (
                    <Badge variant="outline" className="h-5 gap-1 border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300">
                      <ThumbsUp className="size-2.5" />
                      Positive
                    </Badge>
                  ) : item.feedbackRating === "down" ? (
                    <Badge variant="outline" className="h-5 gap-1 border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300">
                      <ThumbsDown className="size-2.5" />
                      Correction
                    </Badge>
                  ) : null}

                  <Badge
                    variant="outline"
                    className={cn(
                      "h-5 font-mono text-[10px] uppercase",
                      item.curationStatus === "approved" && "border-emerald-500/30 text-emerald-700 dark:text-emerald-300",
                      item.curationStatus === "excluded" && "text-muted-foreground line-through",
                    )}
                  >
                    {item.curationStatus}
                  </Badge>

                  {item.syncedToMemory ? (
                    <Badge variant="secondary" className="h-5 gap-1 text-[10px]">
                      <Brain className="size-2.5 text-primary" />
                      Synced to Memory
                    </Badge>
                  ) : null}

                  {item.redacted ? (
                    <Badge variant="secondary" className="h-5 gap-1 text-[10px]">
                      <ShieldCheck className="size-2.5 text-emerald-600" />
                      Redacted
                    </Badge>
                  ) : null}

                  {item.feedbackTags.map((tag) => (
                    <span key={tag} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {tag}
                    </span>
                  ))}
                </div>

                <span className="font-mono text-[11px] text-muted-foreground">
                  {formatPlatformDateTime(item.updatedAt)}
                </span>
              </div>

              <div className="mt-2.5 grid gap-2 md:grid-cols-2">
                <div className="rounded-lg bg-muted/40 p-2.5">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    User prompt
                  </div>
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-foreground">
                    {item.userPrompt}
                  </p>
                </div>
                <div className="rounded-lg bg-muted/40 p-2.5">
                  <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                    Assistant reply
                  </div>
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">
                    {item.assistantReply}
                  </p>
                </div>
              </div>

              {item.feedbackNote ? (
                <div className="mt-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-xs text-foreground">
                  <span className="font-medium text-amber-700 dark:text-amber-300">Correction: </span>
                  {item.feedbackNote}
                </div>
              ) : null}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                <span className="font-mono text-[11px] text-muted-foreground">
                  {item.id.slice(0, 14)} · {item.recalledMemories.length} recalled mem · {item.steps.length} ATIF steps
                </span>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => setInspectItem(item)}
                  >
                    <Code2 className="size-3.5" />
                    ATIF
                  </Button>

                  {canCurate ? (
                    <>
                      {!item.redacted ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1 px-2 text-xs"
                          disabled={curateMutation.isPending}
                          onClick={() => curateMutation.mutate({ trajectoryId: item.id, patch: { redact: true } })}
                        >
                          <ShieldCheck className="size-3.5" />
                          Redact
                        </Button>
                      ) : null}
                      {item.curationStatus !== "approved" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 gap-1 px-2 text-xs"
                          disabled={curateMutation.isPending}
                          onClick={() =>
                            curateMutation.mutate({
                              trajectoryId: item.id,
                              patch: { curationStatus: "approved", redact: true },
                            })
                          }
                        >
                          <Check className="size-3.5 text-emerald-600" />
                          Approve
                        </Button>
                      ) : null}
                      {item.curationStatus !== "excluded" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1 px-2 text-xs text-muted-foreground"
                          disabled={curateMutation.isPending}
                          onClick={() =>
                            curateMutation.mutate({
                              trajectoryId: item.id,
                              patch: { curationStatus: "excluded" },
                            })
                          }
                        >
                          <X className="size-3.5" />
                          Exclude
                        </Button>
                      ) : null}
                    </>
                  ) : null}

                  {canPurge ? (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 text-muted-foreground hover:text-destructive"
                      aria-label={`Delete trajectory ${item.id}`}
                      disabled={deleteMutation.isPending}
                      onClick={() => {
                        deleteMutation.reset();
                        setDeleteTarget(item);
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <EntitySheet
        open={Boolean(inspectItem)}
        onOpenChange={(open) => {
          if (!open) setInspectItem(null);
        }}
        width="lg"
        eyebrow="ATIF v1.2 Snapshot"
        title={inspectItem ? `Trajectory · ${inspectItem.id}` : "Trajectory"}
        description="Structured Agent Trajectory Interchange Format payload with recalled Memory evidence and human feedback."
        footer={
          <Button type="button" variant="outline" onClick={() => setInspectItem(null)}>
            Close
          </Button>
        }
      >
        {inspectItem ? (
          <pre className="overflow-auto rounded-lg border border-border bg-muted/30 p-3 font-mono text-[11px] leading-relaxed text-foreground">
            {JSON.stringify(
              {
                schema_version: "ATIF-v1.2",
                trajectory_id: inspectItem.id,
                session_id: inspectItem.sessionId,
                agent: {
                  platform: "hermes",
                  instance_id: inspectItem.instanceId,
                  model_routing_id: inspectItem.modelRoutingId,
                  model_alias: inspectItem.modelAlias,
                },
                context: {
                  memory_id: inspectItem.memoryId,
                  recalled_memories: inspectItem.recalledMemories,
                },
                steps: inspectItem.steps,
                feedback: {
                  rating: inspectItem.feedbackRating,
                  tags: inspectItem.feedbackTags,
                  correction: inspectItem.feedbackNote,
                  synced_to_memory: inspectItem.syncedToMemory,
                },
                compliance: {
                  curation_status: inspectItem.curationStatus,
                  redacted: inspectItem.redacted,
                  curated_by: inspectItem.curatedBy,
                  curated_at: inspectItem.curatedAt,
                },
              },
              null,
              2,
            )}
          </pre>
        ) : null}
      </EntitySheet>

      <EntitySheet
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) {
            deleteMutation.reset();
            setDeleteTarget(null);
          }
        }}
        pending={deleteMutation.isPending}
        width="md"
        eyebrow="Destructive Action"
        title="Delete Trajectory Record"
        description="Permanently deletes this ATIF trajectory snapshot. Approved exports already downloaded are not affected."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={deleteMutation.isPending}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={!deleteTarget || deleteMutation.isPending}
              onClick={() => {
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
              }}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete Trajectory"}
            </Button>
          </>
        }
      >
        {deleteTarget ? (
          <div className="space-y-4">
            <EntityDetailList
              items={[
                { label: "Trajectory ID", value: deleteTarget.id, mono: true },
                { label: "Session", value: deleteTarget.sessionId, mono: true },
                { label: "Status", value: deleteTarget.curationStatus.toUpperCase(), mono: true },
              ]}
            />
            {deleteMutation.error instanceof Error ? (
              <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                {deleteMutation.error.message}
              </p>
            ) : null}
          </div>
        ) : null}
      </EntitySheet>
    </div>
  );
}
