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
  History,
  KanbanSquare,
  LoaderCircle,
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
  requestPersonalHermes,
  uploadHermesFile,
  type HermesCronJob,
  type HermesCronRun,
  type HermesFileEntry,
  type HermesKanbanBoardResponse,
  type HermesKanbanTask,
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
/*  2. Tasks View (Hermes Kanban)                                             */
/* -------------------------------------------------------------------------- */

const TASK_STATUS_FLOW = ["todo", "ready", "running", "review", "done"] as const;

export function HermesTasksView({ projectId }: { projectId: string }) {
  const client = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [filter, setFilter] = useState<"active" | "done" | "all">("active");

  const tasksQuery = useQuery({
    queryKey: ["personal-hermes-tasks", projectId],
    queryFn: ({ signal }) => requestPersonalHermes<HermesKanbanBoardResponse>(projectId, "/tasks", { signal }),
  });

  const refreshAll = () => {
    void client.invalidateQueries({ queryKey: ["personal-hermes-tasks", projectId] });
    void client.invalidateQueries({ queryKey: ["personal-hermes-overview", projectId] });
  };

  const createMutation = useMutation({
    mutationFn: () =>
      requestPersonalHermes(projectId, "/tasks", {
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
      requestPersonalHermes(projectId, `/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      }),
    onSuccess: refreshAll,
  });

  const deleteMutation = useMutation({
    mutationFn: (taskId: string) =>
      requestPersonalHermes(projectId, `/tasks/${encodeURIComponent(taskId)}`, { method: "DELETE" }),
    onSuccess: refreshAll,
  });

  const allTasks: Array<HermesKanbanTask & { column: string }> = (tasksQuery.data?.board.columns ?? [])
    .flatMap((col) => (col.tasks ?? []).map((task) => ({ ...task, column: task.status || col.name })));

  const visibleTasks = allTasks.filter((task) => {
    if (filter === "done") return task.column === "done";
    if (filter === "active") return task.column !== "done";
    return true;
  });

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 overflow-y-auto px-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <KanbanSquare className="size-4 text-primary" />
          <h2 className="text-base font-semibold text-foreground">Tasks</h2>
          <div className="ml-2 inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
            {(["active", "done", "all"] as const).map((tab) => (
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
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8"
            disabled={tasksQuery.isFetching}
            aria-label="Refresh tasks"
            onClick={() => void tasksQuery.refetch()}
          >
            <RefreshCw className={cn("size-3.5", tasksQuery.isFetching && "animate-spin")} />
          </Button>
          <Button type="button" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            New task
          </Button>
        </div>
      </div>

      {tasksQuery.isPending ? (
        <div className="flex items-center justify-center py-16 text-xs text-muted-foreground">
          <LoaderCircle className="mr-2 size-4 animate-spin" />
          Loading tasks…
        </div>
      ) : visibleTasks.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border py-14 text-center">
          <KanbanSquare className="size-8 text-muted-foreground/50" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-foreground">No tasks in this view</p>
            <p className="text-xs text-muted-foreground">
              Queue background work for Hermes or track multi-step tasks here.
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" className="mt-1 h-8 gap-1.5 text-xs" onClick={() => setCreateOpen(true)}>
            <Plus className="size-3.5" />
            Create task
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {visibleTasks.map((task) => (
            <div key={task.id} className="flex items-start justify-between gap-3 rounded-xl border border-border bg-card p-3.5">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="h-5 font-mono text-[10px] uppercase">
                    {task.column}
                  </Badge>
                  <span className="text-sm font-medium text-foreground">{task.title}</span>
                </div>
                {task.body && (
                  <p className="line-clamp-2 text-xs text-muted-foreground">{task.body}</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <select
                  aria-label={`Status for ${task.title}`}
                  value={task.column}
                  onChange={(e) => updateMutation.mutate({ taskId: task.id, status: e.target.value })}
                  className="h-7 rounded-md border border-input bg-background px-2 font-mono text-[11px] text-foreground"
                >
                  {TASK_STATUS_FLOW.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7 text-muted-foreground hover:text-destructive"
                  aria-label="Delete task"
                  onClick={() => deleteMutation.mutate(task.id)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>New task</DialogTitle>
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
                placeholder="Optional instructions or acceptance criteria…"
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

  const previewQuery = useQuery({
    queryKey: ["personal-hermes-file-read", projectId, selectedFile?.path],
    queryFn: ({ signal }) =>
      requestPersonalHermes<{ content?: string; text?: string; truncated?: boolean }>(
        projectId,
        `/files/read?path=${encodeURIComponent(selectedFile!.path)}`,
        { signal },
      ),
    enabled: Boolean(selectedFile && !selectedFile.is_directory && !selectedFile.is_dir),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadHermesFile(projectId, file),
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
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) uploadMutation.mutate(file);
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
                {previewQuery.isPending ? (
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
