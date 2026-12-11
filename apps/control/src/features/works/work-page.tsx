import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronRight,
  FileText,
  LayoutPanelLeft,
  MessageSquare,
  Plus,
  RefreshCw,
  Square,
  Users,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  isOwnWorkMessage,
  type WorkCommand,
  type WorkSnapshot,
  type WorkTask,
  type PersonalOnboardingStatus,
} from "@tali/contracts";
import { useAuth } from "@/components/auth/auth-provider";
import { useAccessContext } from "@/components/auth/access-context-provider";
import { useProject } from "@/hooks/use-project";
import { PageHeader } from "@/components/layout/page-header";
import { SurfacePanel, SurfacePanelContent, SurfacePanelHeader, SurfacePanelTitle } from "@/components/layout/surface-panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PersonalOnboarding } from "./personal-onboarding";
import "./work.css";

async function request<T>(url: string, data?: unknown): Promise<T> {
  const response = await fetch(
    url,
    data
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  const body = await response.json();
  if (!response.ok)
    throw new Error(body.detail ?? `请求失败（${response.status}）`);
  return body as T;
}
type WorkList = Array<{
  id: string;
  title: string;
  decisions: number;
}>;
type Candidate = { id: string; name: string; capability: string };
const runLabels: Record<string, string> = {
  queued: "等待执行",
  running: "执行中",
  blocked: "运行受阻",
  cancel_requested: "正在请求停止",
  stopped: "已停止",
  outcome_unknown: "结果待核实",
  reviewed_unknown: "已核查并结束本次尝试",
  succeeded: "执行结束",
};
const columns = [
  {
    name: "待开始",
    statuses: ["todo", "deferred", "cancelled"],
    color: "neutral",
  },
  { name: "执行中", statuses: ["running"], color: "active" },
  { name: "待你决定", statuses: ["decision"], color: "warning" },
  { name: "已完成", statuses: ["done"], color: "success" },
];

export function WorkPage() {
  const { locale, timeZone } = usePlatformFormatting();
  const { currentProject } = useProject();
  const { user } = useAuth();
  const { active } = useAccessContext();
  const { t } = useTranslation(["workPortal", "sidebar"]);
  const navigate = useNavigate();
  const search = useRouterState({
    select: (state) => state.location.search,
  }) as { work?: string; section?: "groups" };
  const projectId = currentProject?.id ?? "";
  const personalWorks = user && active?.level === "project" && active.resourceId === projectId && active.roleId === "ROLE_USER";
  const base = `/api/v1/projects/${encodeURIComponent(projectId)}/works`;
  const client = useQueryClient();
  const [creating, setCreating] = useState(false),
    [title, setTitle] = useState(""),
    [goal, setGoal] = useState("");
  const [startPlanning, setStartPlanning] = useState(true);
  const [text, setText] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [view, setView] = useState<"chat" | "board" | "artifacts">("chat");
  const [artifactId, setArtifactId] = useState<string | null>(null),
    [evidence, setEvidence] = useState("");
  const [reviewRunId, setReviewRunId] = useState<string | null>(null),
    [reviewEvidence, setReviewEvidence] = useState("");
  const [bindingId, setBindingId] = useState(""),
    [bindingRole, setBindingRole] = useState<"coordinator" | "expert">(
      "coordinator",
    );
  const messages = useRef<HTMLDivElement>(null);
  const pendingCommand = useRef<{ action: string; key: string } | null>(null);
  const pendingCreate = useRef<{ input: string; key: string } | null>(null);
  const workId = search.work;
  const [setupOpen, setSetupOpen] = useState(false);
  const onboarding = useQuery({
    queryKey: ["personal-onboarding", projectId, user?.id],
    queryFn: () => request<PersonalOnboardingStatus>(`/api/v1/projects/${encodeURIComponent(projectId)}/personal-onboarding`),
    enabled: !!projectId,
    refetchInterval: (query) => query.state.data?.busy || (setupOpen && query.state.data?.status !== "READY") ? 2000 : false,
  });
  const listKey = ["works", projectId, user?.id];
  const snapshotKey = ["work", projectId, user?.id, workId];
  const list = useQuery({
    queryKey: listKey,
    queryFn: () => request<WorkList>(base),
    enabled: !!projectId,
    refetchInterval: 10_000,
  });
  const snapshot = useQuery({
    queryKey: snapshotKey,
    queryFn: () => request<WorkSnapshot>(`${base}/${workId}`),
    enabled: !!projectId && !!workId,
    refetchInterval: 3000,
  });
  const candidates = useQuery({
    queryKey: ["work-candidates", projectId, user?.id],
    queryFn: () => request<Candidate[]>(`${base}/candidates`),
    enabled: !!projectId && !!workId,
    staleTime: 30_000,
  });
  const work = snapshot.isError ? undefined : snapshot.data;
  useEffect(() => {
    setError("");
    setText("");
    setArtifactId(null);
    setEvidence("");
    setReviewRunId(null);
    setReviewEvidence("");
    setBindingId("");
    setSetupOpen(false);
  }, [workId, projectId]);
  useEffect(() => {
    if (work?.state.defaultView) setView(work.state.defaultView);
  }, [work?.id, work?.state.defaultView]);
  useEffect(() => {
    if (messages.current) messages.current.scrollTop = messages.current.scrollHeight;
  }, [work?.id, work?.messages.length]);
  // Cursor replay also triggers snapshots after reconnect; snapshots remain the
  // sole renderer input, so repeated events never duplicate messages or cards.
  useEffect(() => {
    if (!work) return;
    const controller = new AbortController();
    const refresh = () => {
      void request<Array<{ sequence: number }>>(
        `${base}/${work.id}/events?after=${work.revision}`,
      )
        .then((events) => {
          if (events.length && !controller.signal.aborted)
            void client.invalidateQueries({ queryKey: snapshotKey });
        })
        .catch(() => undefined);
    };
    window.addEventListener("online", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("online", refresh);
    };
  }, [work?.revision, work?.id]);
  async function command(action: WorkCommand["action"]) {
    if (!work || busy) return false;
    setBusy(true);
    setError("");
    const encoded = JSON.stringify({ projectId, workId, action });
    if (pendingCommand.current?.action !== encoded)
      pendingCommand.current = { action: encoded, key: crypto.randomUUID() };
    try {
      const result = await request<WorkSnapshot>(
        `${base}/${work.id}/commands`,
        {
          expectedRevision: work.revision,
          idempotencyKey: pendingCommand.current.key,
          action,
        },
      );
      pendingCommand.current = null;
      client.setQueryData(snapshotKey, result);
      void client.invalidateQueries({ queryKey: listKey });
      return true;
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "提交失败，输入已保留。",
      );
      void snapshot.refetch();
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function create() {
    setBusy(true);
    setError("");
    const shouldPlan = onboarding.data?.status === "READY" && startPlanning;
    const input = JSON.stringify({ projectId, title, goal, startPlanning: shouldPlan });
    if (pendingCreate.current?.input !== input)
      pendingCreate.current = { input, key: crypto.randomUUID() };
    try {
      const result = await request<{ id: string }>(base, {
        title,
        goal,
        idempotencyKey: pendingCreate.current.key,
        startPlanning: shouldPlan,
      });
      pendingCreate.current = null;
      setCreating(false);
      setTitle("");
      setGoal("");
      await client.invalidateQueries({ queryKey: listKey });
      void navigate({
        to: "/$projectId/works",
        params: { projectId },
        search: { work: result.id },
      });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "创建失败");
    } finally {
      setBusy(false);
    }
  }
  const artifact = work?.state.artifacts.find((a) => a.id === artifactId);
  const lastIntent = work?.messages.filter((m) => m.kind === "human").at(-1);
  const activeRuns =
    work?.runs.filter((run) =>
      ["queued", "running", "cancel_requested"].includes(run.status),
    ) ?? [];
  const coordinator = work?.state.agents.find((a) => a.role === "coordinator");
  function showSource(task: WorkTask) {
    document
      .getElementById(`message-${task.sourceMessageId}`)
      ?.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    document.getElementById(`message-${task.sourceMessageId}`)?.focus();
  }
  return (
    <div className="work-shell" data-view={view}>
      {onboarding.data?.eligible && setupOpen ? (
        <PersonalOnboarding key={projectId} projectId={projectId} status={onboarding.data}
          onContinue={() => { setSetupOpen(false); setCreating(true); }}
          onSkip={() => setSetupOpen(false)} />
      ) : !work ? (
        <div className="space-y-6">
          <PageHeader
            title={t("sidebar:navigation.items.works")}
            actions={onboarding.data?.eligible && (
              <>
                <Button variant="outline" asChild>
                  <a href={`/${encodeURIComponent(projectId)}/cost?groupBy=work&range=7d`}>
                    {t("usage")}
                  </a>
                </Button>
                <Button variant="outline" onClick={() => setSetupOpen(true)}>
                  {t("setup")}
                </Button>
              </>
            )}
          />
          {workId && (
            <SurfacePanel aria-label={t("groupLoadError")}>
              <SurfacePanelContent>
                {snapshot.isError ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div role="alert">
                      <p className="text-sm font-medium">{t("groupLoadError")}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{snapshot.error.message}</p>
                    </div>
                    <Button variant="outline" onClick={() => void snapshot.refetch()}>
                      <RefreshCw />{t("retry")}
                    </Button>
                  </div>
                ) : <p role="status" className="text-sm text-muted-foreground">{t("loadingGroup")}</p>}
              </SurfacePanelContent>
            </SurfacePanel>
          )}
          <SurfacePanel aria-labelledby="work-groups-title">
            <SurfacePanelHeader className="flex-wrap items-center">
              <SurfacePanelTitle id="work-groups-title">{t("groups")}</SurfacePanelTitle>
              <Button onClick={() => setCreating(true)}>
                <Plus />{t("newGroup")}
              </Button>
            </SurfacePanelHeader>
            {list.isPending ? (
              <SurfacePanelContent role="status" aria-label={t("loadingGroups")}>
                <Skeleton className="h-4 w-44 max-w-full" />
              </SurfacePanelContent>
            ) : list.isError ? (
              <SurfacePanelContent className="flex flex-wrap items-center justify-between gap-3">
                <p role="alert" className="text-sm text-muted-foreground">{t("listError")}</p>
                <Button variant="outline" onClick={() => void list.refetch()}>
                  <RefreshCw />{t("retry")}
                </Button>
              </SurfacePanelContent>
            ) : list.data?.length ? (
              <ul className="divide-y divide-border">
                {list.data.map((item) => (
                  <li key={item.id}>
                    <Link
                      to="/$projectId/works"
                      params={{ projectId }}
                      search={{ work: item.id }}
                      className="flex min-h-14 items-center gap-3 px-5 py-3 text-sm hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:px-6"
                    >
                      <MessageSquare aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{item.title}</span>
                      {item.decisions > 0 && <span className="text-xs text-muted-foreground">{t("decisions", { count: item.decisions })}</span>}
                      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <SurfacePanelContent>
                <p className="text-sm text-muted-foreground">{t("emptyGroups")}</p>
              </SurfacePanelContent>
            )}
          </SurfacePanel>
        </div>
      ) : (
        <>
          <PageHeader
            title={work.state.title}
            actions={(
              <>
                <Button variant="ghost" asChild>
                  <Link to="/$projectId/works" params={{ projectId }} search={personalWorks ? { section: "groups" } : {}}>
                    <ArrowLeft />{t("groups")}
                  </Link>
                </Button>
                {onboarding.data?.eligible && (
                  <Button variant="outline" asChild>
                    <a href={`/${encodeURIComponent(projectId)}/cost?groupBy=work&range=7d&filters=${encodeURIComponent(`work=${work.id}`)}`}>
                      {t("usage")}
                    </a>
                  </Button>
                )}
                <Button
                  variant="outline"
                  aria-expanded={view !== "chat"}
                  onClick={() => void command({ type: "view", view: view === "chat" ? "board" : "chat" })}
                >
                  <LayoutPanelLeft />{view === "chat" ? t("showBoard") : t("hideBoard")}
                </Button>
              </>
            )}
          />
          <div className="work-layout">
            <SurfacePanel className="work-conversation" aria-label="工作群对话">
              <section className="work-context">
                <span className="work-caption font-medium">本群目标</span>
                <p>{work.state.goal}</p>
                <details className="work-members">
                  <summary>
                    <Users size={15} />
                    群成员{" "}
                    <span>
                      {work.state.memberUserIds.length} 位人类 ·{" "}
                      {work.state.agents.length} 个实例
                    </span>
                    <ChevronRight size={14} />
                  </summary>
                  <div className="work-member-details">
                    {work.state.agents.map((agent) => (
                      <div key={agent.instanceId}>
                        <strong>{agent.name}</strong>
                        <small>
                          {agent.role === "coordinator" ? "协调者" : "专家"} ·{" "}
                          {agent.instanceId}
                        </small>
                        <p>{agent.capability}</p>
                      </div>
                    ))}
                    {work.state.ownerUserId === user?.id && (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          void command({
                            type: "bind",
                            instanceId: bindingId,
                            role: bindingRole,
                          });
                        }}
                      >
                        <label>
                          分配已有实例
                          <select
                            value={bindingId}
                            onChange={(event) => setBindingId(event.target.value)}
                          >
                            <option value="">选择已授权、已就绪的实例</option>
                            {candidates.data?.map((candidate) => (
                              <option key={candidate.id} value={candidate.id}>
                                {candidate.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          职责
                          <select
                            value={bindingRole}
                            onChange={(event) =>
                              setBindingRole(
                                event.target.value as typeof bindingRole,
                              )
                            }
                          >
                            <option value="coordinator">协调者</option>
                            <option value="expert">专家</option>
                          </select>
                        </label>
                        <Button size="sm" disabled={!bindingId || busy}>
                          分配
                        </Button>
                        {!candidates.data?.length && (
                          <p>
                            这个 Project
                            还是空的，尚未配置可运行的专家。可以先记录目标与想法；配置就绪后继续执行。
                          </p>
                        )}
                      </form>
                    )}
                  </div>
                </details>
              </section>
              <div ref={messages} className="work-messages" aria-label="工作群聊天">
                {!work.messages.length && (
                  <div className="work-empty">
                    <MessageSquare />
                    <h2>先说说你的想法</h2>
                    <p>目标、讨论和成果会留在这里。简单问题不必变成任务。</p>
                  </div>
                )}
                {work.messages.map((message) => (
                  <article
                    key={message.id}
                    id={`message-${message.id}`}
                    tabIndex={-1}
                    className={`work-message ${isOwnWorkMessage(message, user?.id ?? "") ? "own" : ""}`}
                  >
                    <span
                      className={`work-avatar ${message.kind === "agent" ? "agent" : ""}`}
                    >
                      {message.name.slice(0, 1)}
                    </span>
                    <div>
                      <div className="work-message-author">
                        <strong>{message.name}</strong>
                        <time>
                          {new Date(message.createdAt).toLocaleTimeString(locale, { timeZone, ...{
                            hour: "2-digit",
                            minute: "2-digit",
                          } })}
                        </time>
                        {message.kind === "agent" && <small>Agent</small>}
                      </div>
                      <p>{message.text}</p>
                      {work.state.tasks
                        .filter((task) => task.sourceMessageId === message.id)
                        .map((task) => (
                          <button
                            className="work-reference"
                            key={task.id}
                            onClick={() => {
                              void command({ type: "view", view: "board" });
                              document.getElementById(`task-${task.id}`)?.focus();
                            }}
                          >
                            <span>{task.id}</span>
                            {task.title}
                            <ChevronRight size={14} />
                          </button>
                        ))}
                    </div>
                  </article>
                ))}
              </div>
              <div className="work-compose-area">
                {work.runs[0] && work.runs[0].status !== "succeeded" && (
                  <div className="work-run-status" role="status">
                    <strong>
                      {runLabels[work.runs[0].status] ?? work.runs[0].status}
                    </strong>
                    <span>
                      {work.runs[0].reason ?? "任务已持久化；Worker 就绪后继续。"}
                    </span>
                  </div>
                )}
                {error && (
                  <p className="work-error" role="alert">
                    {error}
                  </p>
                )}
                {activeRuns.map((run) => (
                  <button
                    key={run.id}
                    className="work-stop"
                    disabled={busy || run.status === "cancel_requested"}
                    onClick={() =>
                      void command({ type: "cancel", runId: run.id })
                    }
                  >
                    <Square size={12} />
                    {run.status === "cancel_requested"
                      ? "停止请求已提交"
                      : "停止本次执行"}
                  </button>
                ))}
                {work.runs
                  .filter((run) => run.status === "outcome_unknown")
                  .map((run) => (
                    <button
                      key={run.id}
                      className="work-stop"
                      onClick={() => {
                        setReviewRunId(run.id);
                        setReviewEvidence("");
                      }}
                    >
                      核查{run.kind === "plan" ? "规划" : run.taskId}的执行与计费
                      →
                    </button>
                  ))}
                <form
                  className="work-composer"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void command({ type: "message", text, source: "text" }).then(
                      (ok) => {
                        if (ok) setText("");
                      },
                    );
                  }}
                >
                  <textarea
                    aria-label="发送工作群消息"
                    placeholder="和这个工作群说说你的想法…"
                    value={text}
                    maxLength={8000}
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => {
                      if (
                        (event.metaKey || event.ctrlKey) &&
                        event.key === "Enter"
                      )
                        event.currentTarget.form?.requestSubmit();
                    }}
                  />
                  <div>
                    <small>Ctrl / ⌘ + Enter</small>
                    <button
                      type="submit"
                      className="work-send"
                      disabled={busy || !text.trim()}
                      aria-label="发送消息"
                    >
                      <ArrowUp size={21} />
                    </button>
                  </div>
                </form>
                <div className="work-compose-footer">
                  <span>规划与生成草稿各调用一次模型，计入 Project 用量。</span>
                  {lastIntent && (
                    <button
                      disabled={
                        busy ||
                        !coordinator ||
                        activeRuns.some((r) => r.kind === "plan")
                      }
                      title={
                        !coordinator
                          ? "请在群成员中分配协调者"
                          : "授权一次模型调用，仅处理本工作群上下文"
                      }
                      onClick={() =>
                        void command({
                          type: "plan",
                          sourceMessageId: lastIntent.id,
                        })
                      }
                    >
                      请协调者规划 →
                    </button>
                  )}
                </div>
              </div>
            </SurfacePanel>
            {view !== "chat" && (
              <SurfacePanel className="work-deliverables" aria-label="任务与产物">
                <header className="work-header">
                  <div className="work-tabs">
                    <button
                      aria-pressed={view === "board"}
                      onClick={() =>
                        void command({ type: "view", view: "board" })
                      }
                    >
                      任务看板 <span>{work.state.tasks.length}</span>
                    </button>
                    <button
                      aria-pressed={view === "artifacts"}
                      onClick={() =>
                        void command({ type: "view", view: "artifacts" })
                      }
                    >
                      产物 <span>{work.state.artifacts.length}</span>
                    </button>
                  </div>
                  <button
                    aria-label="收起右侧面板"
                    onClick={() => void command({ type: "view", view: "chat" })}
                  >
                    <X size={18} />
                  </button>
                </header>
                {view === "board" ? (
                  <div
                    className="work-board"
                    tabIndex={0}
                    aria-label="任务看板，可横向滚动"
                  >
                    {columns.map((column) => (
                      <section className="work-column" key={column.name}>
                        <h2>
                          <i data-color={column.color} />
                          {column.name}
                          <span>
                            {
                              work.state.tasks.filter((t) =>
                                column.statuses.includes(t.status),
                              ).length
                            }
                          </span>
                        </h2>
                        {work.state.tasks
                          .filter((t) => column.statuses.includes(t.status))
                          .map((task) => (
                            <article
                              key={task.id}
                              id={`task-${task.id}`}
                              tabIndex={-1}
                              className={`work-task ${task.status === "running" ? "active" : ""}`}
                            >
                              <small>{task.id}</small>
                              <h3>{task.title}</h3>
                              {["deferred", "cancelled"].includes(
                                task.status,
                              ) && (
                                <span className="work-tag">
                                  {task.status === "deferred" ? "暂缓" : "已取消"}
                                </span>
                              )}
                              <p>{task.reason}</p>
                              <p className="work-task-owner">
                                {work.state.agents.find(
                                  (a) => a.instanceId === task.ownerInstanceId,
                                )?.name ?? "尚未分配负责人"}
                              </p>
                              <details>
                                <summary>验收与依赖</summary>
                                <p>{task.acceptance}</p>
                                <p>
                                  {task.dependencies.length
                                    ? task.dependencies.join("、")
                                    : "没有前置依赖"}
                                </p>
                              </details>
                              <button
                                className="work-reference"
                                onClick={() => showSource(task)}
                              >
                                <MessageSquare size={14} />
                                返回讨论
                                <ChevronRight size={14} />
                              </button>
                              {work.state.artifacts
                                .filter((a) => a.taskId === task.id)
                                .map((a) => (
                                  <button
                                    className="work-reference"
                                    key={a.id}
                                    onClick={() => {
                                      setArtifactId(a.id);
                                      setEvidence("");
                                    }}
                                  >
                                    <FileText size={14} />
                                    {a.title} · v{a.version}
                                    <ChevronRight size={14} />
                                  </button>
                                ))}
                              {["todo", "decision"].includes(task.status) && (
                                <button
                                  className="work-task-run"
                                  disabled={
                                    busy ||
                                    !task.ownerInstanceId ||
                                    task.dependencies.some(
                                      (id) =>
                                        work.state.tasks.find((t) => t.id === id)
                                          ?.status !== "done",
                                    )
                                  }
                                  onClick={() =>
                                    void command({
                                      type: "execute",
                                      taskId: task.id,
                                    })
                                  }
                                >
                                  授权生成草稿 →
                                </button>
                              )}
                            </article>
                          ))}
                        {!work.state.tasks.some((t) =>
                          column.statuses.includes(t.status),
                        ) && (
                          <p className="work-column-empty">
                            {column.name === "待开始"
                              ? "需要交付时，再安排任务"
                              : "暂无任务"}
                          </p>
                        )}
                      </section>
                    ))}
                  </div>
                ) : (
                  <div className="work-artifacts">
                    {!work.state.artifacts.length && (
                      <div className="work-empty">
                        <FileText />
                        <h2>成果会汇集到这里</h2>
                        <p>草稿经过验证后，再确认交付。</p>
                      </div>
                    )}
                    {work.state.artifacts.map((a) => (
                      <button
                        key={a.id}
                        onClick={() => {
                          setArtifactId(a.id);
                          setEvidence("");
                        }}
                      >
                        <FileText />
                        <span>
                          <strong>{a.title}</strong>
                          <small>
                            v{a.version} ·{" "}
                            {a.status === "draft"
                              ? "草稿"
                              : a.status === "verified"
                                ? "已验证"
                                : "已交付"}
                          </small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
                  </div>
                )}
                <section className="work-recent">
                  <h2>
                    最近变化 <small>记录到 #{work.revision}</small>
                  </h2>
                  <div>
                    {work.events.slice(-3).map((event) => (
                      <article key={event.sequence}>
                        <small>#{event.sequence}</small>
                        <p>{event.summary}</p>
                      </article>
                    ))}
                  </div>
                </section>
              </SurfacePanel>
            )}
          </div>
        </>
      )}
      <Dialog
        open={!!reviewRunId}
        onOpenChange={(open) => {
          if (!open) setReviewRunId(null);
        }}
      >
        <DialogContent className="work-dialog">
          <DialogHeader>
            <DialogTitle>核查执行结果</DialogTitle>
            <DialogDescription>记录这次执行的结果和计费证据。</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (reviewRunId)
                void command({
                  type: "resolve_unknown",
                  runId: reviewRunId,
                  evidence: reviewEvidence,
                }).then((ok) => {
                  if (ok) setReviewRunId(null);
                });
            }}
          >
            <p>
              先在 Provider / Project
              用量记录中核实这次请求的结果与费用。记录证据后结束本次尝试；不会自动重试，也不会将任务标为完成。
            </p>
            <p>执行编号：{reviewRunId}</p>
            <label>
              核查依据
              <textarea
                required
                maxLength={8000}
                value={reviewEvidence}
                onChange={(event) => setReviewEvidence(event.target.value)}
                placeholder="填写查询位置、请求记录与核查结论。"
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <Button disabled={busy || !reviewEvidence.trim()}>
              已核查，结束本次尝试
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="work-dialog">
          <DialogHeader>
            <DialogTitle>{t("newGroup")}</DialogTitle>
            <DialogDescription>{t(onboarding.data?.status === "READY" ? "createWithTeam" : "createDescription")}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <label>
              {t("groupName")}
              <input
                required
                value={title}
                maxLength={160}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <label>
              {t("groupGoal")}
              <textarea
                required
                value={goal}
                maxLength={8000}
                onChange={(event) => setGoal(event.target.value)}
              />
            </label>
            {onboarding.data?.status === "READY" && <label className="work-start-planning"><input type="checkbox" checked={startPlanning} onChange={(event) => setStartPlanning(event.target.checked)} />{t("startPlanning")}</label>}
            {error && <p role="alert">{error}</p>}
            <Button disabled={busy || !title.trim() || !goal.trim()}>
              {t(busy ? "creating" : "createGroup")}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!artifact}
        onOpenChange={(open) => {
          if (!open) setArtifactId(null);
        }}
      >
        <DialogContent className="work-dialog work-artifact-dialog">
          <DialogHeader>
            <DialogTitle>
              {artifact?.title} · v{artifact?.version}
            </DialogTitle>
            <DialogDescription>查看产物内容、来源和验证记录。</DialogDescription>
          </DialogHeader>
          {artifact && (
            <>
              <p className="work-caption">
                {artifact.status === "draft"
                  ? "草稿 · 尚未验证"
                  : artifact.status === "verified"
                    ? "已验证 · 待交付"
                    : "已确认交付"}{" "}
                · {artifact.taskId}
              </p>
              <div className="work-artifact-content">{artifact.content}</div>
              <details>
                <summary>来源与证据</summary>
                <p>
                  实例：{artifact.instanceId}
                  <br />
                  执行：{artifact.runId}
                  <br />
                  来源消息：{artifact.sourceMessageId}
                </p>
                <p>{artifact.evidence || "尚无验证证据"}</p>
              </details>
              {artifact.status === "draft" && (
                <>
                  <label>
                    记录你的验证证据
                    <textarea
                      value={evidence}
                      onChange={(event) => setEvidence(event.target.value)}
                      placeholder="说明检查了什么，哪些验收标准已满足。"
                    />
                  </label>
                  <Button
                    disabled={busy || !evidence.trim()}
                    onClick={() =>
                      void command({
                        type: "verify",
                        artifactId: artifact.id,
                        evidence,
                      })
                    }
                  >
                    <Check />
                    记录验证
                  </Button>
                </>
              )}
              {artifact.status === "verified" && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void command({ type: "deliver", artifactId: artifact.id })
                  }
                >
                  确认交付
                </Button>
              )}
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
