import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronRight,
  Clock,
  Database,
  Download,
  FileText,
  Folder,
  FolderOpen,
  GitBranch,
  History,
  KanbanSquare,
  LayoutGrid,
  List,
  LoaderCircle,
  MessageSquare,
  MessageSquarePlus,
  Pause,
  Play,
  Plus,
  Puzzle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  hermesFileDownloadUrl,
  hermesFileInlineUrl,
  requestPersonalHermes,
  uploadHermesFile,
  type HermesCronJob,
  type HermesCronRun,
  type HermesFileEntry,
  type HermesKanbanBoardResponse,
  type HermesKanbanTask,
  type HermesKanbanTaskDetailResponse,
  type PersonalHermesOverview,
  type PersonalHermesToolsCatalog,
} from "./personal-hermes-api";

/* -------------------------------------------------------------------------- */
/*  1. Schedules View (Hermes Cron — ChatGPT Tasks style)                     */
/* -------------------------------------------------------------------------- */

const SCHEDULE_PRESETS = [
  { label: "Daily 09:00", cron: "0 9 * * *" },
  { label: "Every hour", cron: "0 * * * *" },
  { label: "Weekdays 09:30", cron: "30 9 * * 1-5" },
  { label: "Mon 10:00", cron: "0 10 * * 1" },
] as const;

export function HermesSchedulesView({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [schedule, setSchedule] = useState("0 9 * * *");
  const [prompt, setPrompt] = useState("");
  const [expandedRunsJobId, setExpandedRunsJobId] = useState<string | null>(null);

  const schedulesQuery = useQuery({
    queryKey: ["personal-hermes-schedules", projectId],
    queryFn: ({ signal }) => requestPersonalHermes<{ jobs: HermesCronJob[] }>(projectId, "/schedules", { signal }),
  });

  const runsQuery = useQuery({
    queryKey: ["personal-hermes-schedule-runs", projectId, expandedRunsJobId],
    queryFn: ({ signal }) =>
      requestPersonalHermes<{ runs: HermesCronRun[] }>(
        projectId,
        `/schedules/${encodeURIComponent(expandedRunsJobId!)}/runs`,
        { signal },
      ),
    enabled: Boolean(expandedRunsJobId),
  });

  const refreshAll = () => {
    void client.invalidateQueries({ queryKey: ["personal-hermes-schedules", projectId] });
    void client.invalidateQueries({ queryKey: ["personal-hermes-overview", projectId] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      requestPersonalHermes(projectId, "/schedules", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), schedule: schedule.trim(), prompt: prompt.trim() }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setName("");
      setPrompt("");
      refreshAll();
    },
  });

  const actionMutation = useMutation({
    mutationFn: ({ jobId, action }: { jobId: string; action: "pause" | "resume" | "trigger" }) =>
      requestPersonalHermes(projectId, `/schedules/${encodeURIComponent(jobId)}/action`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action }),
      }),
    onSuccess: refreshAll,
  });

  const deleteMutation = useMutation({
    mutationFn: (jobId: string) =>
      requestPersonalHermes(projectId, `/schedules/${encodeURIComponent(jobId)}`, { method: "DELETE" }),
    onSuccess: refreshAll,
  });

  const jobs = schedulesQuery.data?.jobs ?? [];

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 overflow-y-auto px-6 py-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Clock className="size-4 text-primary" />
          <h2 className="text-base font-semibold text-foreground">Schedules</h2>
          <Badge variant="secondary" className="font-mono text-[11px] tabular-nums">
            {jobs.length}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            disabled={schedulesQuery.isFetching}
            aria-label="Refresh schedules"
            onClick={() => void schedulesQuery.refetch()}
          >
            <RefreshCw className={cn("size-3.5", schedulesQuery.isFetching && "animate-spin")} />
          </Button>
          <Button type="button" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            New schedule
          </Button>
        </div>
      </div>

      {schedulesQuery.isPending ? (
        <div className="flex items-center justify-center py-16 text-xs text-muted-foreground">
          <LoaderCircle className="mr-2 size-4 animate-spin" />
          Loading schedules…
        </div>
      ) : jobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border py-14 text-center">
          <Clock className="size-8 text-muted-foreground/50" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">No scheduled tasks yet</p>
            <p className="text-xs text-muted-foreground">
              Automate recurring checks, summaries, or reminders with your Personal Hermes.
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" className="mt-1 h-8 gap-1.5 text-xs" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            Create first schedule
          </Button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {jobs.map((job) => {
            const paused = Boolean(job.paused || job.state === "paused");
            const expanded = expandedRunsJobId === job.id;
            return (
              <div key={job.id} className="rounded-xl border border-border bg-card p-4 transition-colors hover:border-border/80">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "size-2 shrink-0 rounded-full",
                          paused ? "bg-muted-foreground/40" : "bg-emerald-500",
                        )}
                      />
                      <span className="truncate text-sm font-semibold text-foreground">
                        {job.name || job.id}
                      </span>
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {job.schedule_display || job.schedule || "custom"}
                      </span>
                      {paused && (
                        <Badge variant="outline" className="h-5 text-[10px] text-muted-foreground">
                          Paused
                        </Badge>
                      )}
                    </div>
                    {job.prompt && (
                      <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {job.prompt}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 pt-0.5 font-mono text-[11px] text-muted-foreground">
                      {job.next_run_at && <span>Next: {job.next_run_at}</span>}
                      {job.last_run_at && <span>Last: {job.last_run_at}</span>}
                      {job.last_status && <span>Status: {job.last_status}</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      disabled={actionMutation.isPending}
                      onClick={() => actionMutation.mutate({ jobId: job.id, action: "trigger" })}
                    >
                      <Play className="size-3" />
                      Run
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      title={paused ? "Resume" : "Pause"}
                      aria-label={paused ? "Resume schedule" : "Pause schedule"}
                      disabled={actionMutation.isPending}
                      onClick={() => actionMutation.mutate({ jobId: job.id, action: paused ? "resume" : "pause" })}
                    >
                      {paused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      title="Run history"
                      aria-label="Toggle run history"
                      onClick={() => setExpandedRunsJobId(expanded ? null : job.id)}
                    >
                      <History className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7 text-muted-foreground hover:text-destructive"
                      title="Delete"
                      aria-label="Delete schedule"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(job.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-3 border-t border-border pt-3">
                    <div className="mb-2 text-[11px] font-medium text-muted-foreground">Recent runs</div>
                    {runsQuery.isPending ? (
                      <div className="text-xs text-muted-foreground">Loading runs…</div>
                    ) : (runsQuery.data?.runs ?? []).length === 0 ? (
                      <div className="text-xs text-muted-foreground">No executions recorded yet.</div>
                    ) : (
                      <div className="space-y-1.5">
                        {(runsQuery.data?.runs ?? []).slice(0, 6).map((run, idx) => (
                          <div key={run.id ?? idx} className="rounded-md bg-muted/40 px-2.5 py-1.5 font-mono text-[11px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-foreground">{run.status ?? "completed"}</span>
                              <span className="text-muted-foreground">{String(run.started_at ?? "")}</span>
                            </div>
                            {(run.summary || run.error) && (
                              <p className="mt-0.5 line-clamp-2 font-sans text-xs text-muted-foreground">
                                {run.error || run.summary}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New schedule</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (!name.trim() || !schedule.trim() || !prompt.trim()) return;
              createMutation.mutate();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="hermes-schedule-name">Name</Label>
              <Input
                id="hermes-schedule-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Daily cluster health summary"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hermes-schedule-cron">Cron schedule</Label>
              <Input
                id="hermes-schedule-cron"
                value={schedule}
                onChange={(e) => setSchedule(e.target.value)}
                placeholder="0 9 * * *"
                className="font-mono text-xs"
                required
              />
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {SCHEDULE_PRESETS.map((preset) => (
                  <button
                    key={preset.cron}
                    type="button"
                    onClick={() => setSchedule(preset.cron)}
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                      schedule === preset.cron
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : "border-border bg-muted/40 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hermes-schedule-prompt">Prompt</Label>
              <Textarea
                id="hermes-schedule-prompt"
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="What should Personal Hermes do when this schedule runs?"
                required
              />
            </div>
            {createMutation.error instanceof Error && (
              <p className="text-xs text-destructive">{createMutation.error.message}</p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Creating…" : "Create"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  2. Kanban View (Multi-board Hermes Kanban)                                */
/* -------------------------------------------------------------------------- */

const KANBAN_STATUSES = [
  { id: "triage", label: "Triage", dot: "bg-slate-400" },
  { id: "todo", label: "To Do", dot: "bg-zinc-400" },
  { id: "scheduled", label: "Scheduled", dot: "bg-indigo-400" },
  { id: "ready", label: "Ready", dot: "bg-sky-500" },
  { id: "running", label: "Running", dot: "bg-blue-500" },
  { id: "blocked", label: "Blocked", dot: "bg-amber-500" },
  { id: "review", label: "Review", dot: "bg-violet-500" },
  { id: "done", label: "Done", dot: "bg-emerald-500" },
] as const;

const CORE_BOARD_COLUMNS = new Set(["todo", "ready", "running", "blocked", "review", "done"]);

function statusDotClass(status: string): string {
  return KANBAN_STATUSES.find((s) => s.id === status)?.dot ?? "bg-muted-foreground";
}

function statusDisplayLabel(status: string): string {
  return KANBAN_STATUSES.find((s) => s.id === status)?.label ?? status;
}

export function HermesTasksView({
  projectId,
  onDiscussInChat,
}: {
  projectId: string;
  onDiscussInChat?: (prompt: string) => void;
}) {
  const client = useQueryClient();
  const [selectedBoardSlug, setSelectedBoardSlug] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"board" | "list">("board");
  const [createOpen, setCreateOpen] = useState(false);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [filter, setFilter] = useState<"active" | "done" | "all">("all");

  const tasksQuery = useQuery({
    queryKey: ["personal-hermes-tasks", projectId, selectedBoardSlug ?? "__auto__"],
    queryFn: ({ signal }) => {
      const qs = selectedBoardSlug ? `?board=${encodeURIComponent(selectedBoardSlug)}` : "";
      return requestPersonalHermes<HermesKanbanBoardResponse>(projectId, `/tasks${qs}`, { signal });
    },
  });

  const boards = tasksQuery.data?.boards ?? [];
  const activeBoard = selectedBoardSlug ?? tasksQuery.data?.activeBoard ?? "default";
  const activeBoardMeta = boards.find((b) => b.slug === activeBoard) ?? null;
  const boardQueryParam = activeBoard && activeBoard !== "default"
    ? `?board=${encodeURIComponent(activeBoard)}`
    : "";

  const detailQuery = useQuery({
    queryKey: ["personal-hermes-task-detail", projectId, activeBoard, detailTaskId],
    queryFn: ({ signal }) =>
      requestPersonalHermes<HermesKanbanTaskDetailResponse>(
        projectId,
        `/tasks/${encodeURIComponent(detailTaskId!)}${boardQueryParam}`,
        { signal },
      ),
    enabled: Boolean(detailTaskId),
  });

  const refreshAll = () => {
    void client.invalidateQueries({ queryKey: ["personal-hermes-tasks", projectId] });
    void client.invalidateQueries({ queryKey: ["personal-hermes-task-detail", projectId] });
    void client.invalidateQueries({ queryKey: ["personal-hermes-overview", projectId] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      requestPersonalHermes(projectId, `/tasks${boardQueryParam}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: title.trim(), ...(body.trim() ? { body: body.trim() } : {}) }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setTitle("");
      setBody("");
      refreshAll();
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ taskId, status }: { taskId: string; status: string }) =>
      requestPersonalHermes(projectId, `/tasks/${encodeURIComponent(taskId)}${boardQueryParam}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      }),
    onSuccess: refreshAll,
  });

  const deleteMutation = useMutation({
    mutationFn: (taskId: string) =>
      requestPersonalHermes(projectId, `/tasks/${encodeURIComponent(taskId)}${boardQueryParam}`, { method: "DELETE" }),
    onSuccess: () => {
      setDetailTaskId(null);
      refreshAll();
    },
  });

  const rawColumns = tasksQuery.data?.board.columns ?? [];
  const tasksByStatus = new Map<string, Array<HermesKanbanTask & { column: string }>>();
  for (const col of rawColumns) {
    const items = (col.tasks ?? []).map((task) => ({ ...task, column: task.status || col.name }));
    tasksByStatus.set(col.name, items);
  }

  const allTasks = rawColumns.flatMap((col) =>
    (col.tasks ?? []).map((task) => ({ ...task, column: task.status || col.name })),
  );

  const visibleTasks = allTasks.filter((task) => {
    if (filter === "done") return task.column === "done";
    if (filter === "active") return task.column !== "done";
    return true;
  });

  // Show all non-empty columns plus core workflow columns in Board mode.
  const boardColumns = KANBAN_STATUSES.filter((st) => {
    const count = tasksByStatus.get(st.id)?.length ?? 0;
    return count > 0 || CORE_BOARD_COLUMNS.has(st.id);
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <KanbanSquare className="size-4 shrink-0 text-primary" />
          <h2 className="truncate text-base font-semibold text-foreground">
            {activeBoardMeta?.icon ? `${activeBoardMeta.icon} ` : ""}
            {activeBoardMeta?.name || "Kanban"}
          </h2>
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
            {allTasks.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors",
                viewMode === "board"
                  ? "bg-background font-medium text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <LayoutGrid className="size-3.5" />
              Board
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-1 transition-colors",
                viewMode === "list"
                  ? "bg-background font-medium text-foreground shadow-2xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <List className="size-3.5" />
              List
            </button>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            disabled={tasksQuery.isFetching}
            aria-label="Refresh Kanban"
            onClick={() => void tasksQuery.refetch()}
          >
            <RefreshCw className={cn("size-3.5", tasksQuery.isFetching && "animate-spin")} />
          </Button>
          <Button type="button" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            New card
          </Button>
        </div>
      </div>

      {/* Multi-board selector strip */}
      {boards.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-b border-border pb-3">
          {boards.map((b) => {
            const active = b.slug === activeBoard;
            return (
              <button
                key={b.slug}
                type="button"
                onClick={() => {
                  setSelectedBoardSlug(b.slug);
                  setDetailTaskId(null);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
                  active
                    ? "border-primary/40 bg-primary/8 font-medium text-foreground"
                    : "border-border/70 bg-card/60 text-muted-foreground hover:border-border hover:bg-muted/50 hover:text-foreground",
                )}
              >
                {b.icon ? (
                  <span aria-hidden="true">{b.icon}</span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="size-2 rounded-full"
                    style={{ backgroundColor: b.color || "var(--primary)" }}
                  />
                )}
                <span className="max-w-[16rem] truncate">{b.name || b.slug}</span>
                <span className="rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums text-muted-foreground">
                  {b.total ?? 0}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {activeBoardMeta?.description && (
        <p className="mt-2.5 text-xs text-muted-foreground">{activeBoardMeta.description}</p>
      )}

      {tasksQuery.isPending ? (
        <div className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
          <LoaderCircle className="mr-2 size-4 animate-spin" />
          Loading Kanban…
        </div>
      ) : allTasks.length === 0 ? (
        <div className="mt-5 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border py-14 text-center">
          <KanbanSquare className="size-8 text-muted-foreground/50" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">No cards on this board</p>
            <p className="text-xs text-muted-foreground">
              Create cards here or ask Personal Hermes in chat to plan a multi-agent workflow board.
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" className="mt-1 h-8 gap-1.5 text-xs" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            Create card
          </Button>
        </div>
      ) : viewMode === "board" ? (
        <div className="mt-4 flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2">
          {boardColumns.map((col) => {
            const items = tasksByStatus.get(col.id) ?? [];
            return (
              <section
                key={col.id}
                aria-label={col.label}
                className="flex w-72 shrink-0 flex-col rounded-xl border border-border/80 bg-muted/25"
              >
                <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
                    <span className={cn("size-2 rounded-full", col.dot)} aria-hidden="true" />
                    <span>{col.label}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {items.length}
                  </span>
                </div>
                <div className="flex-1 space-y-2 overflow-y-auto p-2">
                  {items.length === 0 ? (
                    <div className="py-6 text-center text-[11px] text-muted-foreground/60">
                      Empty
                    </div>
                  ) : (
                    items.map((task) => {
                      const parents = task.link_counts?.parents ?? 0;
                      const children = task.link_counts?.children ?? 0;
                      const comments = task.comment_count ?? 0;
                      return (
                        <article
                          key={task.id}
                          onClick={() => setDetailTaskId(task.id)}
                          className="group cursor-pointer rounded-lg border border-border bg-card p-3 shadow-2xs transition-colors hover:border-primary/40"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-muted-foreground">{task.id}</span>
                            {typeof task.priority === "number" && task.priority > 0 && (
                              <Badge variant="outline" className="h-4 px-1.5 font-mono text-[10px]">
                                P{task.priority}
                              </Badge>
                            )}
                          </div>
                          <h3 className="mt-1.5 text-xs font-semibold leading-snug text-foreground">
                            {task.title}
                          </h3>
                          {task.body && (
                            <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                              {task.body}
                            </p>
                          )}
                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-border/50 pt-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                              {task.assignee && (
                                <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-foreground/80">
                                  <UserRound className="size-2.5" />
                                  {task.assignee}
                                </span>
                              )}
                              {(parents > 0 || children > 0) && (
                                <span className="inline-flex items-center gap-0.5 font-mono" title="Dependencies (upstream / downstream)">
                                  <GitBranch className="size-2.5" />
                                  {parents > 0 ? `↑${parents}` : ""}
                                  {parents > 0 && children > 0 ? "/" : ""}
                                  {children > 0 ? `↓${children}` : ""}
                                </span>
                              )}
                              {comments > 0 && (
                                <span className="inline-flex items-center gap-0.5 font-mono">
                                  <MessageSquare className="size-2.5" />
                                  {comments}
                                </span>
                              )}
                            </div>
                            <select
                              aria-label={`Status for ${task.title}`}
                              value={task.column}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => {
                                e.stopPropagation();
                                updateMutation.mutate({ taskId: task.id, status: e.target.value });
                              }}
                              className="h-6 rounded border border-input bg-background px-1.5 font-mono text-[10px] text-foreground"
                            >
                              {KANBAN_STATUSES.map((st) => (
                                <option key={st.id} value={st.id}>{st.label}</option>
                              ))}
                            </select>
                          </div>
                        </article>
                      );
                    })
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <div className="inline-flex w-fit rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
            {(["all", "active", "done"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={cn(
                  "rounded-md px-2.5 py-1 capitalize transition-colors",
                  filter === tab
                    ? "bg-background font-medium text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {visibleTasks.map((task) => (
              <div
                key={task.id}
                onClick={() => setDetailTaskId(task.id)}
                className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-border bg-card p-3.5 transition-colors hover:border-primary/40"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn("size-2 rounded-full", statusDotClass(task.column))} />
                    <Badge variant="outline" className="h-5 font-mono text-[10px] uppercase">
                      {statusDisplayLabel(task.column)}
                    </Badge>
                    <span className="font-mono text-[11px] text-muted-foreground">{task.id}</span>
                    <span className="text-sm font-medium text-foreground">{task.title}</span>
                    {task.assignee && (
                      <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        {task.assignee}
                      </span>
                    )}
                  </div>
                  {task.body && (
                    <p className="line-clamp-2 text-xs text-muted-foreground">{task.body}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                  <select
                    aria-label={`Status for ${task.title}`}
                    value={task.column}
                    onChange={(e) => updateMutation.mutate({ taskId: task.id, status: e.target.value })}
                    className="h-7 rounded-md border border-input bg-background px-2 font-mono text-[11px] text-foreground"
                  >
                    {KANBAN_STATUSES.map((st) => (
                      <option key={st.id} value={st.id}>{st.label}</option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7 text-muted-foreground hover:text-destructive"
                    aria-label="Delete card"
                    onClick={() => deleteMutation.mutate(task.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Card Detail Dialog */}
      <Dialog open={Boolean(detailTaskId)} onOpenChange={(open) => !open && setDetailTaskId(null)}>
        <DialogContent className="max-w-xl">
          {detailQuery.isPending || !detailQuery.data?.task ? (
            <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
              <LoaderCircle className="mr-2 size-4 animate-spin" />
              Loading card details…
            </div>
          ) : (() => {
            const task = detailQuery.data.task;
            const comments = detailQuery.data.comments ?? [];
            const currentStatus = task.status || "todo";
            return (
              <>
                <DialogHeader>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">{task.id}</span>
                    <Badge variant="outline" className="h-5 font-mono text-[10px] uppercase">
                      {statusDisplayLabel(currentStatus)}
                    </Badge>
                    {task.assignee && (
                      <Badge variant="secondary" className="h-5 font-mono text-[10px]">
                        {task.assignee}
                      </Badge>
                    )}
                    {typeof task.priority === "number" && task.priority > 0 && (
                      <Badge variant="outline" className="h-5 font-mono text-[10px]">
                        P{task.priority}
                      </Badge>
                    )}
                  </div>
                  <DialogTitle className="mt-1 text-base">{task.title}</DialogTitle>
                </DialogHeader>

                <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
                  {task.body && (
                    <div className="whitespace-pre-wrap rounded-lg border border-border bg-muted/25 p-3 text-xs leading-relaxed text-foreground">
                      {task.body}
                    </div>
                  )}

                  {comments.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-foreground">
                        Comments ({comments.length})
                      </h4>
                      <div className="space-y-2">
                        {comments.map((c) => (
                          <div key={String(c.id)} className="rounded-lg border border-border bg-card p-2.5 text-xs">
                            <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                              <span className="font-mono font-medium text-foreground/80">{c.author || "hermes"}</span>
                            </div>
                            <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">{c.body}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <DialogFooter className="flex-wrap items-center justify-between gap-2 sm:justify-between">
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Card status"
                      value={currentStatus}
                      onChange={(e) => updateMutation.mutate({ taskId: task.id, status: e.target.value })}
                      className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground"
                    >
                      {KANBAN_STATUSES.map((st) => (
                        <option key={st.id} value={st.id}>{st.label}</option>
                      ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 text-xs text-destructive hover:text-destructive"
                      onClick={() => deleteMutation.mutate(task.id)}
                    >
                      <Trash2 className="size-3.5" />
                      Delete
                    </Button>
                  </div>
                  <div className="flex items-center gap-2">
                    {onDiscussInChat && (
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        onClick={() => {
                          setDetailTaskId(null);
                          onDiscussInChat(
                            `Let's work on Kanban card ${task.id} ("${task.title}") on board "${activeBoard}".`,
                          );
                        }}
                      >
                        <MessageSquarePlus className="size-3.5" />
                        Discuss in Chat
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => setDetailTaskId(null)}>
                      Close
                    </Button>
                  </div>
                </DialogFooter>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New card · {activeBoardMeta?.name || activeBoard}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (!title.trim()) return;
              createMutation.mutate();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="hermes-task-title">Title</Label>
              <Input
                id="hermes-task-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Review pod restart patterns"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="hermes-task-body">Details</Label>
              <Textarea
                id="hermes-task-body"
                rows={4}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Optional instructions, scope, or acceptance criteria…"
              />
            </div>
            {createMutation.error instanceof Error && (
              <p className="text-xs text-destructive">{createMutation.error.message}</p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending ? "Creating…" : "Create"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  3. Files View (Sandbox Workspace & Artifacts Explorer)                    */
/* -------------------------------------------------------------------------- */

function formatFileSize(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "";
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function HermesFilesView({
  projectId,
  onAttachInChat,
}: {
  projectId: string;
  onAttachInChat: (file: { name: string; path: string }) => void;
}) {
  const client = useQueryClient();
  const [currentPath, setCurrentPath] = useState("/sandbox/workspace");
  const [selectedFile, setSelectedFile] = useState<HermesFileEntry | null>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);

  const listQuery = useQuery({
    queryKey: ["personal-hermes-files", projectId, currentPath],
    queryFn: ({ signal }) =>
      requestPersonalHermes<{ path: string; entries: HermesFileEntry[] }>(
        projectId,
        `/files?path=${encodeURIComponent(currentPath)}`,
        { signal },
      ),
  });

  const isSelectedImage = Boolean(selectedFile && /\.(png|jpe?g|gif|webp)$/i.test(selectedFile.name));
  const isSelectedPdf = Boolean(selectedFile && /\.pdf$/i.test(selectedFile.name));
  const isBinaryPreview = isSelectedImage || isSelectedPdf;

  const previewQuery = useQuery({
    queryKey: ["personal-hermes-file-read", projectId, selectedFile?.path],
    queryFn: ({ signal }) =>
      requestPersonalHermes<{ content?: string; text?: string; truncated?: boolean }>(
        projectId,
        `/files/read?path=${encodeURIComponent(selectedFile!.path)}`,
        { signal },
      ),
    enabled: Boolean(selectedFile && !selectedFile.is_directory && !selectedFile.is_dir && !isBinaryPreview),
  });

  const uploadMutation = useMutation({
    mutationFn: async (files: readonly File[]) => {
      const targetDir = currentPath.startsWith("/sandbox/workspace") ? currentPath : "/sandbox/workspace/uploads";
      for (const file of files) {
        await uploadHermesFile(projectId, file, targetDir);
      }
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["personal-hermes-files", projectId] });
    },
  });

  const entries = [...(listQuery.data?.entries ?? [])].sort((a, b) => {
    const aDir = Boolean(a.is_directory || a.is_dir || a.kind === "directory");
    const bDir = Boolean(b.is_directory || b.is_dir || b.kind === "directory");
    if (aDir !== bDir) return aDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const canGoUp = currentPath !== "/sandbox/workspace" && currentPath !== "/sandbox/artifacts";
  const parentPath = currentPath.slice(0, currentPath.lastIndexOf("/")) || "/sandbox/workspace";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 overflow-hidden px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FolderOpen className="size-4 text-primary" />
          <h2 className="text-base font-semibold text-foreground">Files</h2>
          <div className="ml-2 inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
            {(["/sandbox/workspace", "/sandbox/artifacts"] as const).map((root) => {
              const active = currentPath === root || currentPath.startsWith(`${root}/`);
              return (
                <button
                  key={root}
                  type="button"
                  onClick={() => {
                    setCurrentPath(root);
                    setSelectedFile(null);
                  }}
                  className={cn(
                    "rounded-md px-2.5 py-1 transition-colors",
                    active
                      ? "bg-background font-medium text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {root === "/sandbox/workspace" ? "Workspace" : "Artifacts"}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length > 0) uploadMutation.mutate(files);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            disabled={listQuery.isFetching}
            aria-label="Refresh files"
            onClick={() => void listQuery.refetch()}
          >
            <RefreshCw className={cn("size-3.5", listQuery.isFetching && "animate-spin")} />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 gap-1.5 text-xs"
            disabled={uploadMutation.isPending}
            onClick={() => uploadInputRef.current?.click()}
          >
            {uploadMutation.isPending ? <LoaderCircle className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
            Upload
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
        {canGoUp && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-1.5 text-xs"
            onClick={() => {
              setCurrentPath(parentPath);
              setSelectedFile(null);
            }}
          >
            <ArrowLeft className="size-3" />
            Up
          </Button>
        )}
        <span className="truncate">{currentPath}</span>
      </div>

      {uploadMutation.isError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          {uploadMutation.error instanceof Error ? uploadMutation.error.message : "Failed to upload file."}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="overflow-y-auto rounded-xl border border-border bg-card">
          {listQuery.isPending ? (
            <div className="flex items-center justify-center py-12 text-xs text-muted-foreground">
              <LoaderCircle className="mr-2 size-4 animate-spin" />
              Loading directory…
            </div>
          ) : entries.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              Directory is empty.
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {entries.map((entry) => {
                const isDir = Boolean(entry.is_directory || entry.is_dir || entry.kind === "directory");
                const fullPath = entry.path || `${currentPath}/${entry.name}`;
                const active = selectedFile?.path === fullPath;
                return (
                  <li key={fullPath}>
                    <button
                      type="button"
                      onClick={() => {
                        if (isDir) {
                          setCurrentPath(fullPath);
                          setSelectedFile(null);
                        } else {
                          setSelectedFile({ ...entry, path: fullPath });
                        }
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs transition-colors hover:bg-muted/40",
                        active && "bg-primary/8 text-primary",
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        {isDir ? (
                          <Folder className="size-3.5 shrink-0 text-amber-500" />
                        ) : (
                          <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <span className="truncate font-mono">{entry.name}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums text-muted-foreground">
                        {!isDir && formatFileSize(entry.size)}
                        {isDir && <ChevronRight className="size-3" />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
          {!selectedFile ? (
            <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
              Select a file to preview or download.
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
                <span className="truncate font-mono text-xs font-medium text-foreground">
                  {selectedFile.name}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1 px-2 text-xs"
                    onClick={() => onAttachInChat({ name: selectedFile.name, path: selectedFile.path })}
                  >
                    <MessageSquarePlus className="size-3" />
                    Ask in Chat
                  </Button>
                  <Button asChild size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs">
                    <a href={hermesFileDownloadUrl(projectId, selectedFile.path)} download={selectedFile.name}>
                      <Download className="size-3" />
                      Download
                    </a>
                  </Button>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-auto p-3.5">
                {isSelectedImage ? (
                  <div className="flex h-full items-center justify-center">
                    <img
                      src={hermesFileInlineUrl(projectId, selectedFile.path)}
                      alt={selectedFile.name}
                      className="max-h-full max-w-full rounded-lg border border-border object-contain"
                    />
                  </div>
                ) : isSelectedPdf ? (
                  <iframe
                    src={hermesFileInlineUrl(projectId, selectedFile.path)}
                    title={selectedFile.name}
                    className="h-full min-h-[26rem] w-full rounded-lg border border-border bg-background"
                  />
                ) : previewQuery.isPending ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <LoaderCircle className="size-3.5 animate-spin" />
                    Reading file…
                  </div>
                ) : previewQuery.isError ? (
                  <p className="text-xs text-muted-foreground">
                    Binary or unreadable file. Use Download to inspect locally.
                  </p>
                ) : (
                  <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-foreground">
                    {previewQuery.data?.content ?? previewQuery.data?.text ?? ""}
                  </pre>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  4. Capabilities View (Read-only governed Skills / Tools / A2A)            */
/* -------------------------------------------------------------------------- */

export function HermesCapabilitiesView({
  overview,
  catalog,
  onTryInChat,
}: {
  overview: PersonalHermesOverview | undefined;
  catalog: PersonalHermesToolsCatalog | undefined;
  onTryInChat: (item: { kind: "skill" | "tool"; id: string; label: string }) => void;
}) {
  const skills = catalog?.skills ?? [];
  const tools = catalog?.tools ?? [];
  const a2aAgents = tools.filter((t) => t.category === "A2A Agent");
  const otherTools = tools.filter((t) => t.category !== "A2A Agent");

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 overflow-y-auto px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Puzzle className="size-4 text-primary" />
          <h2 className="text-base font-semibold text-foreground">Capabilities</h2>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground">
          <ShieldCheck className="size-3.5 text-emerald-500" />
          Governed by Project Administrator
        </span>
      </div>

      {/* Active Runtime Summary */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="text-[11px] text-muted-foreground">Persona</div>
          <div className="mt-1 text-sm font-semibold text-foreground">
            {overview?.instance.personaName ?? "General Purpose"}
          </div>
          {overview?.instance.personaRole && (
            <div className="mt-0.5 text-xs text-muted-foreground">{overview.instance.personaRole}</div>
          )}
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="text-[11px] text-muted-foreground">Model Routing</div>
          <div className="mt-1 truncate font-mono text-xs font-semibold text-foreground">
            {overview?.instance.modelRoutingName ?? "Default (LiteLLM)"}
          </div>
          {overview?.instance.contextLength && (
            <div className="mt-0.5 text-xs text-muted-foreground">
              {Math.round(overview.instance.contextLength / 1000)}k context window
            </div>
          )}
        </div>
        <div className="rounded-xl border border-border bg-card p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Database className="size-3" />
            <span>Memory</span>
          </div>
          <div className="mt-1 text-sm font-semibold text-foreground">
            {overview?.instance.memory === "durable" ? "Durable (Hindsight)" : "Native Session"}
          </div>
          <div className="mt-0.5 text-xs text-muted-foreground">Isolated to your account</div>
        </div>
      </div>

      {/* A2A Collaborators */}
      {a2aAgents.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            A2A Agents ({a2aAgents.length})
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {a2aAgents.map((agent) => (
              <div key={agent.id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-3.5">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <Sparkles className="size-3.5 shrink-0 text-primary" />
                    <span className="truncate font-mono text-xs font-semibold text-foreground">{agent.name}</span>
                  </div>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{agent.description}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0 px-2.5 text-xs"
                  onClick={() => onTryInChat({ kind: "tool", id: agent.id, label: agent.name })}
                >
                  Use
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Skills */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Skills ({skills.length})
        </h3>
        {skills.length === 0 ? (
          <p className="text-xs text-muted-foreground">No skills bound to this workspace.</p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {skills.map((skill) => (
              <div key={skill.id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-3.5">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-semibold text-foreground">{skill.name}</span>
                    {skill.bound && (
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">Active</Badge>
                    )}
                  </div>
                  {skill.description && (
                    <p className="line-clamp-2 text-xs text-muted-foreground">{skill.description}</p>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 shrink-0 px-2 text-xs"
                  onClick={() => onTryInChat({ kind: "skill", id: skill.id, label: skill.name })}
                >
                  @Use
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Built-in & MCP Tools */}
      {otherTools.length > 0 && (
        <section className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Tools ({otherTools.length})
          </h3>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {otherTools.map((tool) => (
              <div key={tool.id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-3.5">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <Wrench className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate text-xs font-semibold text-foreground">{tool.name}</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {tool.category}
                    </span>
                  </div>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{tool.description}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 shrink-0 px-2 text-xs"
                  onClick={() => onTryInChat({ kind: "tool", id: tool.id, label: tool.name })}
                >
                  @Use
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
