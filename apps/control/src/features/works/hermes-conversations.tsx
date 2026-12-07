import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArrowDown,
  Brain,
  Check,
  Copy,
  Database,
  LoaderCircle,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import { useTranslation } from "react-i18next";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import {
  AiPromptComposer,
  ThinkingBlock,
  ToolCallList,
  type AiMentionItem,
  type AiSlashCommand,
  type AiToolCall,
} from "@/components/ai-chat";
import { Button } from "@/components/ui/button";
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { cn } from "@/lib/utils";
import {
  hermesConversationsPath,
  hermesMessagesPath,
  PersonalHermesRequestError,
  requestPersonalHermes,
  streamHermesTurn,
  type HermesConversation,
  type HermesMentionAttachment,
  type HermesMessage,
  type PersonalHermesMemory,
  type PersonalHermesMemorySnapshot,
  type PersonalHermesToolsCatalog,
} from "./personal-hermes-api";
import { HermesWorkspaceHeader, HermesWorkspaceSidebar } from "./hermes-workspace-chrome";
import { hermesChatRoute, hermesConversationSlug } from "./hermes-chat-route";
import type { PersonalHermesWorkspaceProps } from "./personal-hermes-chat";
import { PersonalHermesMemoryDrawer } from "./personal-hermes-memory-drawer";

interface ConversationPage {
  conversations: HermesConversation[];
  nextOffset: number | null;
}

interface TurnArtifacts {
  thinking: string;
  toolCalls: AiToolCall[];
}

interface PendingTurn {
  conversationId: string | null;
  message: string;
  mentions: AiMentionItem[];
  answer: string;
  thinking: string;
  toolCalls: AiToolCall[];
  working: boolean;
}

type ChatNotice = "turnError" | "stopped" | "approvalRequired";

const hermesPlatform = getAgentPlatformPresentation("hermes");

export function HermesConversations({
  projectId,
  userId,
  instanceId,
  instanceName,
  memory,
  durableMemoryId,
  visible,
  conversationId,
}: PersonalHermesWorkspaceProps & {
  instanceId: string;
  instanceName?: string;
  memory: PersonalHermesMemory;
  durableMemoryId?: string | null;
}) {
  const { t } = useTranslation("workPortal");
  const { setOpenMobile } = useSidebar();
  const navigate = useNavigate();
  const router = useRouter();
  const client = useQueryClient();
  const [draftEntry, setDraftEntry] = useState<{ id: string | null; text: string } | null>(null);
  const [mentionsEntry, setMentionsEntry] = useState<{ id: string | null; items: AiMentionItem[] }>({ id: null, items: [] });
  const [turn, setTurn] = useState<PendingTurn | null>(null);
  const [artifactsByMessageId, setArtifactsByMessageId] = useState<Record<string, TurnArtifacts>>({});
  const [noticeEntry, setNoticeEntry] = useState<{ id: string | null; notice: ChatNotice } | null>(null);
  const [memoryRailOpen, setMemoryRailOpen] = useState(false);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const draft = draftEntry?.id === conversationId ? draftEntry.text : "";
  const selectedMentions = mentionsEntry.id === conversationId ? mentionsEntry.items : [];
  const notice = noticeEntry?.id === conversationId ? noticeEntry.notice : null;
  const currentTurn = turn?.conversationId === conversationId ? turn : null;
  const inFlight = useRef<AbortController | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const focusComposerOnOpen = useRef(false);
  const scrollPane = useRef<HTMLDivElement>(null);
  const followNewest = useRef(true);
  const listKey = ["hermes-conversations", projectId, userId, instanceId];

  const conversations = useInfiniteQuery({
    queryKey: listKey,
    queryFn: ({ pageParam, signal }) => requestPersonalHermes<ConversationPage>(
      projectId, `${hermesConversationsPath}?offset=${pageParam}`, { signal },
    ),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextOffset,
  });
  const items = [...new Map(conversations.data?.pages.flatMap((page) =>
    page.conversations.map((item) => [item.id, item] as const))).values()];

  const messagesQuery = (id: string) => ({
    queryKey: ["hermes-messages", projectId, userId, instanceId, id],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      requestPersonalHermes<{ messages: HermesMessage[] }>(projectId, hermesMessagesPath(id), { signal }),
  });
  const messages = useQuery({
    ...messagesQuery(conversationId ?? ""),
    enabled: visible && conversationId !== null && currentTurn === null,
    retry: (failureCount, error) => !(error instanceof PersonalHermesRequestError && error.status === 404) && failureCount < 2,
  });

  const memorySnapshot = useQuery({
    queryKey: ["personal-hermes-memory", projectId, userId, instanceId, ""],
    queryFn: ({ signal }) => requestPersonalHermes<PersonalHermesMemorySnapshot>(projectId, "/memory", { signal }),
    enabled: visible && memory === "durable" && Boolean(durableMemoryId),
    staleTime: 30_000,
  });

  const toolsCatalog = useQuery({
    queryKey: ["personal-hermes-tools", projectId, userId, instanceId],
    queryFn: ({ signal }) => requestPersonalHermes<PersonalHermesToolsCatalog>(projectId, "/tools", { signal }),
    enabled: visible,
    staleTime: 60_000,
  });

  const mentionItems = useMemo<AiMentionItem[]>(() => {
    const data = toolsCatalog.data;
    if (!data) return [];
    return [
      ...data.skills.map((skill) => ({
        kind: "skill" as const,
        id: skill.id,
        label: skill.name,
        category: skill.category,
        description: skill.description,
        bound: skill.bound,
      })),
      ...data.tools.map((tool) => ({
        kind: "tool" as const,
        id: tool.id,
        label: tool.name,
        category: tool.category,
        description: tool.description,
      })),
    ];
  }, [toolsCatalog.data]);

  const recalledCards = [
    ...(memorySnapshot.data?.mentalModels.slice(0, 2).map((model) => ({
      id: `mm-${model.id}`,
      badge: t("hermes.memoryMentalModels"),
      text: model.name,
      prompt: model.sourceQuery || model.name,
      isModel: true,
    })) ?? []),
    ...(memorySnapshot.data?.highlights.slice(0, 3).map((item) => ({
      id: `hi-${item.id}`,
      badge: item.kind === "fact"
        ? t("hermes.memoryFacts")
        : item.kind === "experience"
          ? t("hermes.memoryExperiences")
          : t("hermes.memoryObservations"),
      text: item.text,
      prompt: item.text,
      isModel: false,
    })) ?? []),
  ].slice(0, 4);

  const existing = messages.data?.messages ?? [];
  const historyLoading = currentTurn === null && conversationId !== null && messages.isPending;
  const historyError = currentTurn === null && conversationId !== null && messages.isError;
  const missingConversation = historyError && messages.error instanceof PersonalHermesRequestError && messages.error.status === 404;
  const conversationTitle = items.find((item) => item.id === conversationId)?.title
    || existing.find(({ role }) => role === "user")?.content.trim().slice(0, 160);
  const welcome = !existing.length && !currentTurn && !historyLoading && !historyError;

  useEffect(() => () => inFlight.current?.abort(), []);
  useEffect(() => {
    followNewest.current = true;
    setShowJumpToBottom(false);
  }, [conversationId, visible]);
  useEffect(() => {
    if (visible && scrollPane.current && followNewest.current) {
      scrollPane.current.scrollTop = scrollPane.current.scrollHeight;
    }
  }, [conversationId, existing.length, currentTurn, visible]);
  useEffect(() => {
    if (visible && conversationId === null && focusComposerOnOpen.current) {
      focusComposerOnOpen.current = false;
      composer.current?.focus();
    }
  }, [conversationId, visible]);

  function scrollToBottom() {
    if (!scrollPane.current) return;
    followNewest.current = true;
    setShowJumpToBottom(false);
    scrollPane.current.scrollTo({ top: scrollPane.current.scrollHeight, behavior: "smooth" });
  }

  function newChat() {
    setDraftEntry(null);
    setMentionsEntry({ id: null, items: [] });
    setNoticeEntry(null);
    if (visible && conversationId === null) composer.current?.focus();
    else focusComposerOnOpen.current = true;
    void navigate({ to: hermesChatRoute, params: { projectId, conversationId: undefined } });
  }

  function insertPrompt(prompt: string) {
    setDraftEntry({ id: conversationId, text: prompt });
    requestAnimationFrame(() => composer.current?.focus());
  }

  const slashCommands = useMemo<AiSlashCommand[]>(() => [
    ...(memory === "durable"
      ? [{
        id: "memory",
        command: "memory",
        label: t("hermes.memoryDrawerTitle"),
        description: "Open or hide your Hindsight personal memory rail",
        onSelect: () => setMemoryRailOpen((prev) => !prev),
      }]
      : []),
    {
      id: "new",
      command: "new",
      label: t("hermes.newConversation"),
      description: "Start a fresh Hermes conversation",
      onSelect: () => newChat(),
    },
    {
      id: "summarize",
      command: "summarize",
      label: "Summarize",
      description: "Summarize the current conversation into concise bullet points",
      onSelect: () => insertPrompt("Please summarize our discussion so far into concise key takeaways and next steps."),
    },
    {
      id: "review",
      command: "review",
      label: "Review & Critique",
      description: "Ask Hermes to review risks, edge cases, and improvements",
      onSelect: () => insertPrompt("Review the previous solution for edge cases, risks, and concrete improvements."),
    },
  ], [memory, t, conversationId, projectId]);

  async function send() {
    const message = draft.trim();
    if (!message || inFlight.current || historyLoading || historyError) return;
    const activeMentions = [...selectedMentions];
    const mentionPayload: HermesMentionAttachment[] = activeMentions.map((item) => ({
      kind: item.kind,
      id: item.id,
      label: item.label,
    }));
    const controller = new AbortController();
    const initialPath = router.state.location.pathname;
    inFlight.current = controller;
    setDraftEntry(null);
    setMentionsEntry({ id: conversationId, items: [] });
    setNoticeEntry(null);
    let id = conversationId;
    let answer = "";
    let thinking = "";
    let toolCalls: AiToolCall[] = [];
    let working = false;
    let completed = false;
    let admitted = false;
    let failure: ChatNotice | null = null;

    const syncTurn = () => {
      setTurn({
        conversationId: id,
        message,
        mentions: activeMentions,
        answer,
        thinking,
        toolCalls: [...toolCalls],
        working,
      });
    };
    syncTurn();
    followNewest.current = true;
    setShowJumpToBottom(false);

    try {
      if (!id) {
        const created = await requestPersonalHermes<{ id: string }>(projectId, hermesConversationsPath, {
          method: "POST", signal: controller.signal,
        });
        id = created.id;
        syncTurn();
        if (router.state.location.pathname === initialPath) {
          const slug = hermesConversationSlug(id);
          await navigate({ to: hermesChatRoute, params: { projectId, conversationId: slug } });
        }
      }
      await streamHermesTurn(projectId, id, message, controller.signal, (event) => {
        if (event.type === "started") {
          admitted = true;
        } else if (event.type === "complete") {
          completed = true;
          working = false;
          toolCalls = toolCalls.map((call) => call.status === "running"
            ? { ...call, status: "completed", finishedAt: Date.now() }
            : call);
          syncTurn();
        } else if (event.type === "cancelled") {
          failure = "stopped";
        } else if (event.type === "error") {
          failure = "turnError";
        } else if (event.type === "approval_required") {
          failure = "approvalRequired";
          controller.abort();
        } else if (event.type === "thinking") {
          thinking += event.text;
          syncTurn();
        } else if (event.type === "tool_start") {
          working = true;
          toolCalls = [
            ...toolCalls,
            {
              id: `${event.tool}-${Date.now()}-${toolCalls.length}`,
              tool: event.tool,
              status: "running",
              ...(event.preview ? { preview: event.preview } : {}),
              startedAt: Date.now(),
            },
          ];
          syncTurn();
        } else if (event.type === "tool_end") {
          const now = Date.now();
          let matched = false;
          toolCalls = toolCalls.map((call) => {
            if (!matched && call.tool === event.tool && call.status === "running") {
              matched = true;
              return {
                ...call,
                status: event.status,
                ...(event.preview ? { preview: event.preview } : {}),
                finishedAt: now,
              };
            }
            return call;
          });
          if (!matched) {
            toolCalls = [
              ...toolCalls,
              {
                id: `${event.tool}-${now}-${toolCalls.length}`,
                tool: event.tool,
                status: event.status,
                ...(event.preview ? { preview: event.preview } : {}),
                startedAt: now,
                finishedAt: now,
              },
            ];
          }
          working = toolCalls.some((call) => call.status === "running");
          syncTurn();
        } else if (event.type === "delta" || event.type === "final") {
          answer = event.type === "delta" ? answer + event.text : event.text;
          working = false;
          syncTurn();
        } else if (event.type === "working") {
          working = true;
          syncTurn();
        }
      }, mentionPayload);
    } catch {
      failure ??= controller.signal.aborted ? "stopped" : "turnError";
    } finally {
      if (!completed) {
        setNoticeEntry({ id, notice: failure ?? "turnError" });
        if (!admitted) {
          setDraftEntry((current) => current?.text ? current : { id, text: message });
          setMentionsEntry({ id, items: activeMentions });
        }
      }
      if (id) {
        const { queryKey } = messagesQuery(id);
        if (completed) {
          const userMsgId = crypto.randomUUID();
          const assistantMsgId = crypto.randomUUID();
          const additions: HermesMessage[] = [{ id: userMsgId, role: "user", content: message }];
          if (answer.trim()) {
            additions.push({ id: assistantMsgId, role: "assistant", content: answer });
            if (thinking.trim() || toolCalls.length > 0) {
              setArtifactsByMessageId((prev) => ({
                ...prev,
                [assistantMsgId]: { thinking, toolCalls },
              }));
            }
          }
          client.setQueryData(queryKey, { messages: [...existing, ...additions] });
        }
        void client.invalidateQueries({ queryKey });
        void client.invalidateQueries({ queryKey: listKey });
        void client.invalidateQueries({ queryKey: ["personal-hermes-memory", projectId, userId, instanceId] });
      }
      inFlight.current = null;
      setTurn(null);
    }
  }

  return (
    <>
      <HermesWorkspaceSidebar projectId={projectId} visible={visible} onNewChat={newChat} busy={turn !== null}>
        <SidebarGroup className="mt-4 group-data-[collapsible=icon]:hidden" aria-label={t("hermes.conversations")}>
          <SidebarGroupLabel className="mb-1 text-[11px] uppercase tracking-wider">{t("hermes.conversations")}</SidebarGroupLabel>
          {conversations.isPending && <p className="px-2.5 py-2 text-xs text-muted-foreground" role="status">{t("hermes.loadingConversations")}</p>}
          {!conversations.isPending && !conversations.isError && !items.length && (
            <p className="px-2.5 py-2 text-xs text-muted-foreground">{t("hermes.noConversations")}</p>
          )}
          <SidebarMenu className="gap-0.5">
            {items.map((item) => (
              <SidebarMenuItem key={item.id}>
                <SidebarMenuButton asChild isActive={visible && conversationId === item.id}>
                  <Link
                    to={hermesChatRoute}
                    params={{ projectId, conversationId: hermesConversationSlug(item.id) }}
                    activeOptions={{ exact: true }}
                    onClick={() => setOpenMobile(false)}
                    title={item.title || t("hermes.untitled")}
                  >
                    <MessageSquare className="size-3.5 shrink-0 opacity-65" aria-hidden="true" />
                    <span className="truncate">{item.title || t("hermes.untitled")}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
          {conversations.isError && (
            <div role="alert" className="space-y-2 px-2 py-2 text-sm text-muted-foreground">
              <p>{t("hermes.conversationsError")}</p>
              <Button size="sm" variant="outline" onClick={() => void conversations.refetch()}>{t("retry")}</Button>
            </div>
          )}
          {conversations.hasNextPage && (
            <Button size="sm" variant="ghost" disabled={conversations.isFetchingNextPage} onClick={() => void conversations.fetchNextPage()}>
              {t("hermes.loadMore")}
            </Button>
          )}
        </SidebarGroup>
      </HermesWorkspaceSidebar>

      {visible && (
        <section className="hermes-workspace" aria-label={conversationTitle || t("hermes.chatTitle")}>
          <HermesWorkspaceHeader
            title={conversationTitle}
            instanceName={instanceName}
            memory={memory}
            memoryCount={memorySnapshot.data?.counts.total}
            memoryOpen={memoryRailOpen}
            onToggleMemory={() => setMemoryRailOpen((prev) => !prev)}
            onNewChat={turn === null ? newChat : undefined}
          />
          <div className="hermes-workspace-main">
            <div className="hermes-chat-stage">
              <div className="hermes-chat-body" data-welcome={welcome}>
                {!welcome && (
                  <div
                    className="hermes-transcript focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    ref={scrollPane}
                    tabIndex={0}
                    aria-label={t("hermes.messages")}
                    onScroll={(event) => {
                      const element = event.currentTarget;
                      const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
                      followNewest.current = distanceFromBottom < 72;
                      setShowJumpToBottom(distanceFromBottom > 180);
                    }}
                  >
                    <div className="hermes-message-column">
                      {historyLoading ? (
                        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground" role="status">
                          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                          {t("hermes.loadingMessages")}
                        </div>
                      ) : historyError ? (
                        <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-5 text-center shadow-2xs" role="alert">
                          <p className="text-sm text-muted-foreground">{t(missingConversation ? "hermes.conversationNotFound" : "hermes.messagesError")}</p>
                          <div className="mt-3">
                            {missingConversation
                              ? <Button variant="outline" size="sm" disabled={turn !== null} onClick={newChat}>{t("hermes.newConversation")}</Button>
                              : <Button variant="outline" size="sm" onClick={() => void messages.refetch()}>{t("retry")}</Button>}
                          </div>
                        </div>
                      ) : (
                        <ol className="space-y-6">
                          {existing.map((message) => {
                            const artifacts = artifactsByMessageId[message.id];
                            return (
                              <Message
                                key={message.id}
                                role={message.role}
                                content={message.content}
                                thinking={artifacts?.thinking}
                                toolCalls={artifacts?.toolCalls}
                              />
                            );
                          })}
                          {currentTurn && (
                            <Message
                              role="user"
                              content={currentTurn.message}
                              mentions={currentTurn.mentions}
                            />
                          )}
                          {currentTurn && (
                            <Message
                              role="assistant"
                              content={currentTurn.answer}
                              thinking={currentTurn.thinking}
                              toolCalls={currentTurn.toolCalls}
                              streaming
                              working={currentTurn.working}
                            />
                          )}
                        </ol>
                      )}
                    </div>
                  </div>
                )}

                {showJumpToBottom && !welcome && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-36 z-10 flex justify-center">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      onClick={scrollToBottom}
                      aria-label="Scroll to latest message"
                      className="pointer-events-auto size-8 rounded-full border-border bg-card shadow-md hover:bg-accent"
                    >
                      <ArrowDown className="size-4" />
                    </Button>
                  </div>
                )}

                <div className="hermes-composer-dock">
                  <div className="hermes-composer-zone">
                    {welcome && (
                      <div className="hermes-welcome">
                        <AgentPlatformIcon
                          platform={hermesPlatform}
                          className="size-12 rounded-xl shadow-xs"
                          imageClassName="size-8"
                        />
                        <h2>{t("hermes.emptyTitle")}</h2>
                      </div>
                    )}
                    <form
                      className="hermes-composer"
                      onSubmit={(event) => { event.preventDefault(); void send(); }}
                    >
                      {notice && (
                        <p
                          role={notice === "stopped" ? "status" : "alert"}
                          className={cn(
                            "mb-2.5 rounded-md border px-3 py-2 text-xs",
                            notice === "stopped"
                              ? "border-border bg-card text-muted-foreground"
                              : "border-destructive/30 bg-destructive/5 text-destructive",
                          )}
                        >
                          {t(`hermes.${notice}`)}
                        </p>
                      )}
                      <AiPromptComposer
                        value={draft}
                        onChange={(next) => setDraftEntry({ id: conversationId, text: next })}
                        onSubmit={() => void send()}
                        onStop={() => inFlight.current?.abort()}
                        streaming={Boolean(currentTurn)}
                        disabled={turn !== null || historyLoading || historyError}
                        placeholder={`${t("hermes.composer")} (@ skill, / command)`}
                        hint={t("hermes.composerHint")}
                        sendLabel={t("hermes.send")}
                        stopLabel={t("hermes.stop")}
                        mentions={mentionItems}
                        selectedMentions={selectedMentions}
                        onSelectedMentionsChange={(next) => setMentionsEntry({ id: conversationId, items: next })}
                        slashCommands={slashCommands}
                        textareaRef={composer}
                        toolbarLeft={memory === "durable" ? (
                          <button
                            type="button"
                            onClick={() => setMemoryRailOpen((prev) => !prev)}
                            className={cn(
                              "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
                              memoryRailOpen
                                ? "bg-primary/10 text-primary"
                                : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                          >
                            <Database className="size-3" aria-hidden="true" />
                            <span>{t("hermes.durable")}</span>
                          </button>
                        ) : undefined}
                      />
                    </form>

                    {welcome && recalledCards.length > 0 && (
                      <div className="mt-5 space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                            <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                            {t("hermes.memoryRecalledTitle")}
                          </span>
                          <button
                            type="button"
                            onClick={() => setMemoryRailOpen(true)}
                            className="text-xs font-medium text-link hover:underline"
                          >
                            {t("hermes.memoryDrawerTitle")}
                          </button>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {recalledCards.map((card) => (
                            <button
                              key={card.id}
                              type="button"
                              onClick={() => insertPrompt(card.prompt)}
                              className="group flex flex-col items-start gap-1 rounded-lg border border-border bg-card px-3.5 py-2.5 text-left shadow-2xs transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              <span className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                {card.isModel ? <Brain className="size-3 text-primary" aria-hidden="true" /> : null}
                                {card.badge}
                              </span>
                              <span className="line-clamp-2 text-xs leading-relaxed text-foreground">
                                {card.text}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <PersonalHermesMemoryDrawer
              projectId={projectId}
              userId={userId}
              instanceId={instanceId}
              open={memoryRailOpen}
              onOpenChange={setMemoryRailOpen}
              initialSnapshot={memorySnapshot.data}
              onSelectPrompt={insertPrompt}
            />
          </div>
        </section>
      )}
    </>
  );
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Ignore clipboard permission errors cleanly.
    }
  }

  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={label}
      title={copied ? "Copied" : label}
      className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    >
      {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
      {copied ? <span>Copied</span> : null}
    </button>
  );
}

function MarkdownPre({ children }: { children?: ReactNode }) {
  const preRef = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    const codeText = preRef.current?.textContent ?? "";
    if (!codeText) return;
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Ignore clipboard permission errors.
    }
  }

  return (
    <div className="group/code relative my-3">
      <button
        type="button"
        onClick={() => void copyCode()}
        aria-label="Copy code"
        className="absolute top-2 right-2 z-10 inline-flex h-6 items-center gap-1 rounded border border-border bg-card/90 px-2 text-[11px] text-muted-foreground opacity-0 shadow-2xs transition-opacity hover:text-foreground group-hover/code:opacity-100 focus-visible:opacity-100"
      >
        {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
      <pre ref={preRef}>{children}</pre>
    </div>
  );
}

function Message({
  role,
  content,
  mentions,
  thinking,
  toolCalls,
  streaming,
  working,
}: Pick<HermesMessage, "role" | "content"> & {
  mentions?: readonly AiMentionItem[] | undefined;
  thinking?: string | undefined;
  toolCalls?: readonly AiToolCall[] | undefined;
  streaming?: boolean;
  working?: boolean;
}) {
  const { t } = useTranslation("workPortal");

  if (role === "user") {
    return (
      <li className="group flex flex-col items-end gap-1.5">
        {mentions && mentions.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1">
            {mentions.map((item) => (
              <span
                key={`${item.kind}:${item.id}`}
                className="inline-flex items-center gap-1 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary"
              >
                @{item.label}
              </span>
            ))}
          </div>
        )}
        <div className="max-w-[78%] rounded-2xl rounded-br-sm border border-border/80 bg-card px-4 py-2.5 text-[0.9375rem] leading-relaxed text-foreground shadow-2xs whitespace-pre-wrap [overflow-wrap:anywhere]">
          <span className="sr-only">{t("hermes.you")} </span>
          {content}
        </div>
        <div className="flex items-center gap-1 px-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <CopyButton text={content} label="Copy message" />
        </div>
      </li>
    );
  }

  const hasToolCalls = Boolean(toolCalls?.length);
  const showGenericWorking = streaming && !content && !hasToolCalls && !thinking;

  return (
    <li className="group flex items-start gap-3">
      <AgentPlatformIcon
        platform={hermesPlatform}
        className="mt-0.5 size-7 rounded-lg shadow-none"
        imageClassName="size-5"
      />
      <div className="min-w-0 flex-1 space-y-2.5">
        {thinking ? (
          <ThinkingBlock
            text={thinking}
            streaming={Boolean(streaming && !content)}
          />
        ) : null}

        {hasToolCalls && toolCalls ? <ToolCallList calls={toolCalls} /> : null}

        {content ? (
          <div className="hermes-markdown min-w-0">
            <span className="sr-only">Hermes </span>
            <ReactMarkdown
              skipHtml
              disallowedElements={["img"]}
              components={{
                a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
                pre: ({ node: _node, children }) => <MarkdownPre>{children}</MarkdownPre>,
              }}
            >
              {content}
            </ReactMarkdown>
            {streaming && !working && <span className="hermes-cursor" aria-hidden="true" />}
          </div>
        ) : null}

        {showGenericWorking && (
          <div
            className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground shadow-2xs"
            role="status"
          >
            <LoaderCircle className="size-3.5 animate-spin text-primary" aria-hidden="true" />
            <span>{t(working ? "hermes.working" : "hermes.replying")}</span>
          </div>
        )}

        {!streaming && content && (
          <div className="flex items-center gap-1 pt-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <CopyButton text={content} label="Copy reply" />
          </div>
        )}
      </div>
    </li>
  );
}
