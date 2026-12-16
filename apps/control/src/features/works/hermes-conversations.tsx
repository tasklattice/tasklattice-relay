import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArrowDown,
  Brain,
  Check,
  ChevronDown,
  Clock,
  CreditCard,
  Download,
  FileText,
  FolderOpen,
  KanbanSquare,
  LoaderCircle,
  MessageSquarePlus,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Route as RouteIcon,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import {
  AiPromptComposer,
  type AiMentionItem,
  type AiSlashCommand,
  type AiToolCall,
} from "@/components/ai-chat";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { cn } from "@/lib/utils";
import { HermesBudgetDialog } from "./hermes-budget-dialog";
import { hermesChatRoute, hermesConversationSlug } from "./hermes-chat-route";
import { HermesInspectorDrawer, type HermesInspectorTab } from "./hermes-inspector-drawer";
import {
  groupConversationsByDate,
  isImageAttachment,
  Message,
  type ChatNotice,
  type ConversationPage,
  type PendingTurn,
  type TurnArtifacts,
} from "./hermes-message";
import {
  HermesCapabilitiesView,
  HermesFilesView,
  HermesSchedulesView,
  HermesTasksView,
} from "./hermes-portal-views";
import { HermesWorkspaceHeader, HermesWorkspaceSidebar } from "./hermes-workspace-chrome";
import {
  deleteHermesConversation,
  getHermesConversationFeedback,
  hermesConversationsPath,
  hermesFileInlineUrl,
  hermesMessagesPath,
  PersonalHermesRequestError,
  renameHermesConversation,
  requestPersonalHermes,
  streamHermesTurn,
  submitHermesConversationFeedback,
  uploadHermesFile,
  type HermesConversationFeedbackItem,
  type HermesMentionAttachment,
  type HermesMessage,
  type HermesUploadedAttachment,
  type PersonalHermesMemory,
  type PersonalHermesMemorySnapshot,
  type PersonalHermesOverview,
  type PersonalHermesPortalView,
  type PersonalHermesToolsCatalog,
} from "./personal-hermes-api";
import type { PersonalHermesWorkspaceProps } from "./personal-hermes-chat";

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

  const [activeView, setActiveView] = useState<PersonalHermesPortalView>("chat");
  const [searchQuery, setSearchQuery] = useState("");
  const [budgetOpen, setBudgetOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<HermesInspectorTab>("memory");
  const [renameTarget, setRenameTarget] = useState<{ id: string; title: string } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const [draftEntry, setDraftEntry] = useState<{ id: string | null; text: string } | null>(null);
  const [mentionsEntry, setMentionsEntry] = useState<{ id: string | null; items: AiMentionItem[] }>({ id: null, items: [] });
  const [attachmentsEntry, setAttachmentsEntry] = useState<{ id: string | null; items: HermesUploadedAttachment[] }>({ id: null, items: [] });
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [routingMenuOpen, setRoutingMenuOpen] = useState(false);
  const [selectedRoutingId, setSelectedRoutingId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(`tali.hermes.routing.${projectId}`);
    } catch {
      return null;
    }
  });
  const [turn, setTurn] = useState<PendingTurn | null>(null);
  const [artifactsByMessageId, setArtifactsByMessageId] = useState<Record<string, TurnArtifacts>>({});
  const [noticeEntry, setNoticeEntry] = useState<{ id: string | null; notice: ChatNotice } | null>(null);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);

  const draft = draftEntry?.id === conversationId ? draftEntry.text : "";
  const selectedMentions = mentionsEntry.id === conversationId ? mentionsEntry.items : [];
  const selectedAttachments = attachmentsEntry.id === conversationId ? attachmentsEntry.items : [];
  const notice = noticeEntry?.id === conversationId ? noticeEntry.notice : null;
  const currentTurn = turn?.conversationId === conversationId ? turn : null;

  const inFlight = useRef<AbortController | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const fileUploadRef = useRef<HTMLInputElement>(null);
  const focusComposerOnOpen = useRef(false);
  const scrollPane = useRef<HTMLDivElement>(null);
  const followNewest = useRef(true);
  const listKey = ["hermes-conversations", projectId, userId, instanceId];

  const overview = useQuery({
    queryKey: ["personal-hermes-overview", projectId, userId, instanceId],
    queryFn: ({ signal }) => requestPersonalHermes<PersonalHermesOverview>(projectId, "/overview", { signal }),
    enabled: visible,
    staleTime: 30_000,
  });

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

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => (item.title || "").toLowerCase().includes(q));
  }, [items, searchQuery]);

  const groupedConversations = useMemo(
    () => groupConversationsByDate(filteredItems),
    [filteredItems],
  );

  const messagesQuery = (id: string) => ({
    queryKey: ["hermes-messages", projectId, userId, instanceId, id],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      requestPersonalHermes<{ messages: HermesMessage[] }>(projectId, hermesMessagesPath(id), { signal }),
  });
  const messages = useQuery({
    ...messagesQuery(conversationId ?? ""),
    enabled: visible && activeView === "chat" && conversationId !== null && currentTurn === null,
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

  const renameMutation = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) => renameHermesConversation(projectId, id, title),
    onSuccess: () => {
      setRenameTarget(null);
      void client.invalidateQueries({ queryKey: listKey });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteHermesConversation(projectId, id),
    onSuccess: (_res, deletedId) => {
      void client.invalidateQueries({ queryKey: listKey });
      if (conversationId === deletedId) {
        void navigate({ to: hermesChatRoute, params: { projectId, conversationId: undefined } });
      }
    },
  });

  const feedbackQueryKey = ["personal-hermes-feedback", projectId, conversationId] as const;
  const feedbackQuery = useQuery({
    queryKey: feedbackQueryKey,
    queryFn: ({ signal }) => getHermesConversationFeedback(projectId, conversationId!, signal),
    enabled: Boolean(conversationId),
    staleTime: 30_000,
    retry: false,
  });

  const feedbackMutation = useMutation({
    mutationFn: async (input: {
      messageKey: string;
      userPrompt: string;
      assistantReply: string;
      thinking?: string | undefined;
      toolCalls?: readonly AiToolCall[] | undefined;
      rating: "up" | "down";
      tags?: string[];
      note?: string;
      syncToMemory?: boolean;
    }) => {
      if (!conversationId) throw new Error("No active conversation.");
      const recalledMemories = [
        ...(memorySnapshot.data?.highlights.slice(0, 6).map((item) => ({
          id: item.id,
          type: item.kind,
          text: item.text,
        })) ?? []),
        ...(memorySnapshot.data?.mentalModels.slice(0, 4).map((model) => ({
          id: model.id,
          type: "mental_model",
          text: model.name,
        })) ?? []),
      ];
      return submitHermesConversationFeedback(projectId, conversationId, {
        messageKey: input.messageKey,
        userPrompt: input.userPrompt,
        assistantReply: input.assistantReply,
        ...(input.thinking ? { thinking: input.thinking } : {}),
        ...(input.toolCalls?.length
          ? {
              toolCalls: input.toolCalls.map((call) => ({
                tool: call.tool,
                status: call.status,
                ...(call.preview ? { preview: call.preview } : {}),
              })),
            }
          : {}),
        ...(recalledMemories.length ? { recalledMemories } : {}),
        modelRoutingId: activeRouting?.id ?? null,
        rating: input.rating,
        ...(input.tags?.length ? { tags: input.tags } : {}),
        ...(input.note?.trim() ? { note: input.note.trim() } : {}),
        syncToMemory: Boolean(input.syncToMemory),
      });
    },
    onSuccess: (saved, variables) => {
      client.setQueryData<Record<string, HermesConversationFeedbackItem>>(
        feedbackQueryKey,
        (prev) => ({ ...(prev ?? {}), [variables.messageKey]: saved }),
      );
      if (saved.syncedToMemory) {
        void client.invalidateQueries({ queryKey: ["personal-hermes-memory", projectId, userId, instanceId] });
      }
    },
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

  const quickPromptChips = useMemo(() => {
    const a2a = (toolsCatalog.data?.tools ?? []).filter((tool) => tool.category === "A2A Agent").slice(0, 2);
    const chips: Array<{ id: string; label: string; prompt: string }> = [
      ...a2a.map((agent) => ({
        id: `a2a-${agent.id}`,
        label: `Ask @${agent.name}`,
        prompt: `Delegate to ${agent.name} to check current status and summarize findings.`,
      })),
      {
        id: "workspace-files",
        label: "Summarize workspace files",
        prompt: "Inspect /sandbox/workspace and summarize what files or projects are currently there.",
      },
      {
        id: "daily-plan",
        label: "Create a scheduled check",
        prompt: "Help me set up a concise recurring checklist for this project.",
      },
    ];
    return chips.slice(0, 4);
  }, [toolsCatalog.data]);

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
    if (visible && activeView === "chat" && scrollPane.current && followNewest.current) {
      scrollPane.current.scrollTop = scrollPane.current.scrollHeight;
    }
  }, [conversationId, existing.length, currentTurn, visible, activeView]);
  useEffect(() => {
    if (visible && activeView === "chat" && conversationId === null && focusComposerOnOpen.current) {
      focusComposerOnOpen.current = false;
      composer.current?.focus();
    }
  }, [conversationId, visible, activeView]);

  function scrollToBottom() {
    if (!scrollPane.current) return;
    followNewest.current = true;
    setShowJumpToBottom(false);
    scrollPane.current.scrollTo({ top: scrollPane.current.scrollHeight, behavior: "smooth" });
  }

  function newChat() {
    setActiveView("chat");
    setDraftEntry(null);
    setMentionsEntry({ id: null, items: [] });
    setAttachmentsEntry({ id: null, items: [] });
    setNoticeEntry(null);
    if (visible && conversationId === null) composer.current?.focus();
    else focusComposerOnOpen.current = true;
    void navigate({ to: hermesChatRoute, params: { projectId, conversationId: undefined } });
  }

  function insertPrompt(prompt: string) {
    setActiveView("chat");
    setDraftEntry({ id: conversationId, text: prompt });
    requestAnimationFrame(() => composer.current?.focus());
  }

  function attachWorkspaceFile(file: { name: string; path: string }) {
    setActiveView("chat");
    setAttachmentsEntry((prev) => {
      const base = prev.id === conversationId ? prev.items : [];
      if (base.some((f) => f.path === file.path)) return { id: conversationId, items: base };
      return {
        id: conversationId,
        items: [...base, { name: file.name, path: file.path, size: 0, mimeType: "application/octet-stream" }],
      };
    });
    requestAnimationFrame(() => composer.current?.focus());
  }

  async function handleFilesSelect(files: readonly File[]) {
    if (!files.length) return;
    setUploadingFile(true);
    setUploadError(null);
    try {
      const uploadedItems: HermesUploadedAttachment[] = [];
      for (const file of files.slice(0, 8)) {
        const uploaded = await uploadHermesFile(projectId, file);
        uploadedItems.push(uploaded);
      }
      setAttachmentsEntry((prev) => {
        const base = prev.id === conversationId ? prev.items : [];
        const existingPaths = new Set(base.map((item) => item.path));
        const merged = [...base, ...uploadedItems.filter((item) => !existingPaths.has(item.path))].slice(0, 8);
        return { id: conversationId, items: merged };
      });
      void client.invalidateQueries({ queryKey: ["personal-hermes-files", projectId] });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to upload file.");
    } finally {
      setUploadingFile(false);
    }
  }

  function exportConversationMarkdown() {
    if (!existing.length) return;
    const lines = [
      `# ${conversationTitle || "Personal Hermes Chat"}`,
      "",
      ...existing.flatMap((msg) => [
        `## ${msg.role === "user" ? "You" : "Personal Hermes"}`,
        "",
        msg.content,
        "",
      ]),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${(conversationTitle || "hermes-chat").slice(0, 48).replace(/[^a-zA-Z0-9_-]+/g, "-")}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const availableRoutings = overview.data?.modelRoutings ?? [];
  const activeRouting = useMemo(() => {
    if (!availableRoutings.length) return null;
    return (
      availableRoutings.find((r) => r.id === selectedRoutingId)
      ?? availableRoutings.find((r) => r.id === overview.data?.instance.modelRoutingId)
      ?? availableRoutings.find((r) => r.isDefault)
      ?? availableRoutings[0]
      ?? null
    );
  }, [availableRoutings, overview.data?.instance.modelRoutingId, selectedRoutingId]);

  function handleSelectRouting(routingId: string) {
    setSelectedRoutingId(routingId);
    setRoutingMenuOpen(false);
    try {
      window.localStorage.setItem(`tali.hermes.routing.${projectId}`, routingId);
    } catch {
      // Ignore storage failures in private browsing.
    }
    requestAnimationFrame(() => composer.current?.focus());
  }

  function routingModeLabel(mode: string): string {
    switch (mode.toUpperCase()) {
      case "SINGLE": return "Single";
      case "COMPLEXITY": return "Complexity";
      case "SEMANTIC": return "Semantic";
      case "WEIGHTED": return "Weighted";
      case "LATENCY": return "Latency";
      default: return mode;
    }
  }

  const slashCommands = useMemo<AiSlashCommand[]>(() => [
    {
      id: "file",
      command: "file",
      label: "File",
      description: "Attach files or images (max 10 MB)",
      section: "add",
      icon: Paperclip,
      onSelect: () => fileUploadRef.current?.click(),
    },
    {
      id: "files",
      command: "files",
      label: "Workspace files",
      description: "Browse or download sandbox files",
      section: "add",
      icon: FolderOpen,
      onSelect: () => setActiveView("files"),
    },
    {
      id: "routing",
      command: "routing",
      label: "Routing",
      description: activeRouting
        ? `Current: ${activeRouting.name} — switch Project model routing`
        : "Choose Model Routing for this conversation",
      section: "command",
      icon: RouteIcon,
      onSelect: () => setRoutingMenuOpen(true),
    },
    {
      id: "summarize",
      command: "summarize",
      label: "Summarize",
      description: "Summarize this conversation into key takeaways",
      section: "command",
      icon: Sparkles,
      onSelect: () => insertPrompt("Please summarize our discussion so far into concise key takeaways and next steps."),
    },
    {
      id: "schedules",
      command: "schedules",
      label: "Schedules",
      description: "Manage recurring Hermes cron jobs",
      section: "command",
      icon: Clock,
      onSelect: () => setActiveView("schedules"),
    },
    {
      id: "tasks",
      command: "kanban",
      label: "Kanban",
      description: "View multi-agent Kanban boards and task cards",
      section: "command",
      icon: KanbanSquare,
      onSelect: () => setActiveView("tasks"),
    },
    {
      id: "budget",
      command: "budget",
      label: "Budget & Usage",
      description: "Inspect quota, spend, and token breakdown",
      section: "command",
      icon: CreditCard,
      onSelect: () => setBudgetOpen(true),
    },
    {
      id: "memory",
      command: "memory",
      label: t("hermes.memoryDrawerTitle"),
      description: "Toggle Memory & Files inspector",
      section: "command",
      icon: Brain,
      onSelect: () => {
        setInspectorTab("memory");
        setInspectorOpen((prev) => !prev);
      },
    },
    ...(existing.length > 0
      ? [{
          id: "export",
          command: "export",
          label: "Export",
          description: "Download current conversation as Markdown",
          section: "command" as const,
          icon: Download,
          onSelect: () => exportConversationMarkdown(),
        }]
      : []),
    {
      id: "new",
      command: "new",
      label: t("hermes.newConversation"),
      description: "Start a fresh conversation",
      section: "command",
      icon: MessageSquarePlus,
      onSelect: () => newChat(),
    },
  ], [activeRouting, existing.length, t, conversationId, projectId]);

  async function send(overrideMessage?: string) {
    const activeMentions = overrideMessage ? [] : [...selectedMentions];
    const activeAttachments = overrideMessage ? [] : [...selectedAttachments];
    const rawMessage = (overrideMessage ?? draft).trim();
    const message = rawMessage || (activeAttachments.length > 0 ? "Please inspect the attached file(s)." : "");
    if (!message || inFlight.current || historyLoading || historyError) return;
    setUploadError(null);
    const mentionPayload: HermesMentionAttachment[] = activeMentions.map((item) => ({
      kind: item.kind,
      id: item.id,
      label: item.label,
    }));
    const attachmentPayload = activeAttachments.map((file) => ({
      name: file.name,
      path: file.path,
      mimeType: file.mimeType,
    }));
    const controller = new AbortController();
    const initialPath = router.state.location.pathname;
    inFlight.current = controller;
    if (!overrideMessage) {
      setDraftEntry(null);
      setMentionsEntry({ id: conversationId, items: [] });
      setAttachmentsEntry({ id: conversationId, items: [] });
    }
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
        attachments: activeAttachments,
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
      }, mentionPayload, attachmentPayload, activeRouting?.id);
    } catch {
      failure ??= controller.signal.aborted ? "stopped" : "turnError";
    } finally {
      if (!completed) {
        setNoticeEntry({ id, notice: failure ?? "turnError" });
        if (!admitted && !overrideMessage) {
          setDraftEntry((current) => current?.text ? current : { id, text: message });
          setMentionsEntry({ id, items: activeMentions });
          setAttachmentsEntry({ id, items: activeAttachments });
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
        void client.invalidateQueries({ queryKey: ["personal-hermes-overview", projectId, userId, instanceId] });
        void client.invalidateQueries({ queryKey: ["personal-hermes-files", projectId] });
        void client.invalidateQueries({ queryKey: ["personal-hermes-tasks", projectId] });
      }
      inFlight.current = null;
      setTurn(null);
    }
  }

  const lastUserMessage = [...existing].reverse().find((m) => m.role === "user")?.content;
  const viewTitles: Record<Exclude<PersonalHermesPortalView, "chat">, string> = {
    schedules: "Schedules",
    tasks: "Kanban",
    files: "Files",
    capabilities: "Capabilities",
  };

  return (
    <>
      <HermesWorkspaceSidebar
        projectId={projectId}
        visible={visible}
        activeView={activeView}
        onViewChange={(view) => setActiveView(view)}
        onNewChat={newChat}
        busy={turn !== null}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        overview={overview.data}
        onOpenBudget={() => setBudgetOpen(true)}
      >
        <div className="group-data-[collapsible=icon]:hidden" aria-label={t("hermes.conversations")}>
          {conversations.isPending && (
            <p className="px-4 py-2 text-xs text-muted-foreground" role="status">
              {t("hermes.loadingConversations")}
            </p>
          )}
          {!conversations.isPending && !conversations.isError && !filteredItems.length && (
            <p className="px-4 py-2 text-xs text-muted-foreground">
              {searchQuery.trim() ? "No matching chats" : t("hermes.noConversations")}
            </p>
          )}
          {groupedConversations.map((group) => (
            <SidebarGroup key={group.key} className="py-1">
              <SidebarGroupLabel className="h-6 px-2.5 text-[11px] font-medium text-muted-foreground/75">
                {group.label}
              </SidebarGroupLabel>
              <SidebarMenu className="gap-0.5">
                {group.items.map((item) => (
                  <SidebarMenuItem key={item.id} className="group/chat relative">
                    <SidebarMenuButton
                      asChild
                      isActive={visible && activeView === "chat" && conversationId === item.id}
                      className="h-8 pr-8 text-[13px]"
                    >
                      <Link
                        to={hermesChatRoute}
                        params={{ projectId, conversationId: hermesConversationSlug(item.id) }}
                        activeOptions={{ exact: true }}
                        onClick={() => {
                          setActiveView("chat");
                          setOpenMobile(false);
                        }}
                        title={item.title || t("hermes.untitled")}
                      >
                        <span className="truncate">{item.title || t("hermes.untitled")}</span>
                      </Link>
                    </SidebarMenuButton>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          aria-label="Chat actions"
                          className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground group-hover/chat:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                        >
                          <MoreHorizontal className="size-3.5" />
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent side="right" align="start" className="w-36">
                        <DropdownMenuItem
                          onClick={() => {
                            setRenameTarget({ id: item.id, title: item.title || "" });
                            setRenameDraft(item.title || "");
                          }}
                        >
                          <Pencil className="size-3.5" />
                          Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onClick={() => deleteMutation.mutate(item.id)}
                        >
                          <Trash2 className="size-3.5" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
          {conversations.isError && (
            <div role="alert" className="space-y-2 px-3 py-2 text-xs text-muted-foreground">
              <p>{t("hermes.conversationsError")}</p>
              <Button size="sm" variant="outline" onClick={() => void conversations.refetch()}>{t("retry")}</Button>
            </div>
          )}
          {conversations.hasNextPage && (
            <div className="px-2 pt-1">
              <Button size="sm" variant="ghost" className="h-7 w-full text-xs" disabled={conversations.isFetchingNextPage} onClick={() => void conversations.fetchNextPage()}>
                {t("hermes.loadMore")}
              </Button>
            </div>
          )}
        </div>
      </HermesWorkspaceSidebar>

      {visible && (
        <section className="hermes-workspace" aria-label={conversationTitle || t("hermes.chatTitle")}>
          <HermesWorkspaceHeader
            title={activeView === "chat" ? conversationTitle : undefined}
            viewLabel={activeView === "chat" ? undefined : viewTitles[activeView]}
            instanceName={instanceName}
            overview={overview.data}
            memory={memory}
            memoryCount={memorySnapshot.data?.counts.total}
            inspectorOpen={inspectorOpen}
            onToggleInspector={() => setInspectorOpen((prev) => !prev)}
            onOpenBudget={() => setBudgetOpen(true)}
            onOpenCapabilities={() => setActiveView("capabilities")}
            onRenameConversation={
              activeView === "chat" && conversationId
                ? () => {
                  setRenameTarget({ id: conversationId, title: conversationTitle || "" });
                  setRenameDraft(conversationTitle || "");
                }
                : undefined
            }
            onExportConversation={
              activeView === "chat" && existing.length > 0 ? exportConversationMarkdown : undefined
            }
            onDeleteConversation={
              activeView === "chat" && conversationId ? () => deleteMutation.mutate(conversationId) : undefined
            }
          />

          <div className="hermes-workspace-main">
            <div className="hermes-chat-stage">
              {activeView === "schedules" ? (
                <HermesSchedulesView projectId={projectId} />
              ) : activeView === "tasks" ? (
                <HermesTasksView
                  projectId={projectId}
                  onDiscussInChat={(prompt) => {
                    setActiveView("chat");
                    insertPrompt(prompt);
                  }}
                />
              ) : activeView === "files" ? (
                <HermesFilesView projectId={projectId} onAttachInChat={attachWorkspaceFile} />
              ) : activeView === "capabilities" ? (
                <HermesCapabilitiesView
                  overview={overview.data}
                  catalog={toolsCatalog.data}
                  onTryInChat={(item) => {
                    setActiveView("chat");
                    setMentionsEntry((prev) => {
                      const base = prev.id === conversationId ? prev.items : [];
                      if (base.some((m) => m.kind === item.kind && m.id === item.id)) {
                        return { id: conversationId, items: base };
                      }
                      return { id: conversationId, items: [...base, item] };
                    });
                    requestAnimationFrame(() => composer.current?.focus());
                  }}
                />
              ) : (
                <div
                  className="hermes-chat-body relative"
                  data-welcome={welcome}
                  onDragOver={(event) => {
                    if (event.dataTransfer?.types.includes("Files")) {
                      event.preventDefault();
                      setDragActive(true);
                    }
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDragActive(false);
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragActive(false);
                    if (uploadingFile || turn !== null) return;
                    const dropped = Array.from(event.dataTransfer?.files ?? []);
                    if (dropped.length > 0) void handleFilesSelect(dropped);
                  }}
                >
                  {dragActive && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-background/85 backdrop-blur-xs"
                    >
                      <div className="flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-2 text-xs font-medium text-primary">
                        <Paperclip className="size-4" />
                        <span>Drop files or images to attach (max 10 MB)</span>
                      </div>
                    </div>
                  )}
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
                            <p className="text-sm text-muted-foreground">
                              {t(missingConversation ? "hermes.conversationNotFound" : "hermes.messagesError")}
                            </p>
                            <div className="mt-3">
                              {missingConversation
                                ? <Button variant="outline" size="sm" disabled={turn !== null} onClick={newChat}>{t("hermes.newConversation")}</Button>
                                : <Button variant="outline" size="sm" onClick={() => void messages.refetch()}>{t("retry")}</Button>}
                            </div>
                          </div>
                        ) : (
                          <ol className="space-y-6">
                            {existing.map((message, index) => {
                              const artifacts = artifactsByMessageId[message.id];
                              const isLastAssistant = message.role === "assistant" && index === existing.length - 1;
                              const precedingUserPrompt = message.role === "assistant"
                                ? ([...existing.slice(0, index)].reverse().find((m) => m.role === "user")?.content ?? "")
                                : "";
                              const savedFeedback = feedbackQuery.data?.[message.id];
                              return (
                                <Message
                                  key={message.id}
                                  projectId={projectId}
                                  role={message.role}
                                  content={message.content}
                                  thinking={artifacts?.thinking}
                                  toolCalls={artifacts?.toolCalls}
                                  durableMemoryEnabled={memory === "durable"}
                                  feedback={savedFeedback}
                                  feedbackSubmitting={
                                    feedbackMutation.isPending
                                    && feedbackMutation.variables?.messageKey === message.id
                                  }
                                  onSubmitFeedback={
                                    message.role === "assistant" && conversationId && !turn
                                      ? (payload) =>
                                          feedbackMutation.mutate({
                                            messageKey: message.id,
                                            userPrompt: precedingUserPrompt || conversationTitle || "(no prompt)",
                                            assistantReply: message.content,
                                            thinking: artifacts?.thinking,
                                            toolCalls: artifacts?.toolCalls,
                                            ...payload,
                                          })
                                      : undefined
                                  }
                                  onRegenerate={
                                    isLastAssistant && lastUserMessage && !turn
                                      ? () => void send(lastUserMessage)
                                      : undefined
                                  }
                                />
                              );
                            })}
                            {currentTurn && (
                              <Message
                                projectId={projectId}
                                role="user"
                                content={currentTurn.message}
                                mentions={currentTurn.mentions}
                                attachments={currentTurn.attachments}
                              />
                            )}
                            {currentTurn && (
                              <Message
                                projectId={projectId}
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
                            className="size-11 rounded-2xl shadow-xs"
                            imageClassName="size-7"
                          />
                          <h2>{t("hermes.emptyTitle")}</h2>
                        </div>
                      )}
                      <form
                        className="hermes-composer"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void send();
                        }}
                      >
                        {notice && (
                          <p
                            role={notice === "stopped" ? "status" : "alert"}
                            className={cn(
                              "mb-2.5 rounded-lg border px-3 py-2 text-xs",
                              notice === "stopped"
                                ? "border-border bg-card text-muted-foreground"
                                : "border-destructive/30 bg-destructive/5 text-destructive",
                            )}
                          >
                            {t(`hermes.${notice}`)}
                          </p>
                        )}
                        {uploadError && (
                          <div
                            role="alert"
                            className="mb-2.5 flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                          >
                            <span className="min-w-0 truncate">{uploadError}</span>
                            <button
                              type="button"
                              aria-label="Dismiss upload error"
                              onClick={() => setUploadError(null)}
                              className="shrink-0 rounded p-0.5 hover:bg-destructive/10"
                            >
                              <X className="size-3.5" />
                            </button>
                          </div>
                        )}
                        <input
                          ref={fileUploadRef}
                          type="file"
                          multiple
                          className="hidden"
                          onChange={(e) => {
                            const files = Array.from(e.target.files ?? []);
                            if (files.length > 0) void handleFilesSelect(files);
                            e.target.value = "";
                          }}
                        />
                        <AiPromptComposer
                          value={draft}
                          onChange={(next) => setDraftEntry({ id: conversationId, text: next })}
                          onSubmit={() => void send()}
                          onStop={() => inFlight.current?.abort()}
                          streaming={Boolean(currentTurn)}
                          disabled={turn !== null || historyLoading || historyError}
                          canSubmit={Boolean(draft.trim()) || selectedAttachments.length > 0}
                          onPasteFiles={(files) => {
                            if (!uploadingFile && turn === null) void handleFilesSelect(files);
                          }}
                          placeholder={`${t("hermes.composer")} (@ skill, / command)`}
                          hint={t("hermes.composerHint")}
                          sendLabel={t("hermes.send")}
                          stopLabel={t("hermes.stop")}
                          mentions={mentionItems}
                          selectedMentions={selectedMentions}
                          onSelectedMentionsChange={(next) => setMentionsEntry({ id: conversationId, items: next })}
                          slashCommands={slashCommands}
                          textareaRef={composer}
                          topSlot={
                            selectedAttachments.length > 0 ? (
                              <>
                                {selectedAttachments.map((file) => {
                                  const isImage = isImageAttachment(file);
                                  return (
                                    <span
                                      key={file.path}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/60 py-1 ps-1.5 pe-1.5 text-xs text-foreground"
                                    >
                                      {isImage ? (
                                        <img
                                          src={hermesFileInlineUrl(projectId, file.path)}
                                          alt={file.name}
                                          className="size-6 shrink-0 rounded object-cover"
                                        />
                                      ) : (
                                        <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                                      )}
                                      <span className="max-w-[11rem] truncate font-mono text-[11px]">{file.name}</span>
                                      <button
                                        type="button"
                                        aria-label={`Remove ${file.name}`}
                                        onClick={() =>
                                          setAttachmentsEntry((prev) => ({
                                            id: conversationId,
                                            items: (prev.id === conversationId ? prev.items : []).filter((f) => f.path !== file.path),
                                          }))
                                        }
                                        className="grid size-4 place-items-center rounded-full hover:bg-muted"
                                      >
                                        <X className="size-3" />
                                      </button>
                                    </span>
                                  );
                                })}
                              </>
                            ) : undefined
                          }
                          toolbarLeft={
                            uploadingFile ? (
                              <span className="inline-flex h-7 items-center gap-1.5 px-2 text-[11px] text-muted-foreground">
                                <LoaderCircle className="size-3 animate-spin" />
                                <span>Uploading…</span>
                              </span>
                            ) : undefined
                          }
                          toolbarRight={
                            availableRoutings.length > 0 && activeRouting ? (
                              <Popover open={routingMenuOpen} onOpenChange={setRoutingMenuOpen}>
                                <PopoverTrigger asChild>
                                  <button
                                    type="button"
                                    disabled={turn !== null}
                                    aria-label="Select Model Routing"
                                    title={`Model Routing: ${activeRouting.name}`}
                                    className="inline-flex h-8 max-w-[16rem] items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                                  >
                                    <span className="truncate text-foreground/90">{activeRouting.name}</span>
                                    <span className="hidden shrink-0 text-[11px] font-normal text-muted-foreground/80 sm:inline">
                                      {routingModeLabel(activeRouting.mode)}
                                    </span>
                                    <ChevronDown className="size-3.5 shrink-0 opacity-65" aria-hidden="true" />
                                  </button>
                                </PopoverTrigger>
                                <PopoverContent
                                  side="top"
                                  align="end"
                                  sideOffset={10}
                                  className="w-80 rounded-2xl border-border/80 p-1.5 shadow-xl"
                                >
                                  <div className="flex items-center justify-between px-2.5 py-1.5">
                                    <span className="text-[11px] font-medium text-muted-foreground">
                                      Model Routing
                                    </span>
                                    <span className="font-mono text-[10px] text-muted-foreground">
                                      {availableRoutings.length} ready
                                    </span>
                                  </div>
                                  <ul className="max-h-64 space-y-0.5 overflow-y-auto">
                                    {availableRoutings.map((routing) => {
                                      const selected = routing.id === activeRouting.id;
                                      return (
                                        <li key={routing.id}>
                                          <button
                                            type="button"
                                            onClick={() => handleSelectRouting(routing.id)}
                                            className={cn(
                                              "flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors",
                                              selected
                                                ? "bg-primary/[0.08] text-foreground"
                                                : "hover:bg-muted/70 text-foreground/90",
                                            )}
                                          >
                                            <RouteIcon
                                              className={cn(
                                                "mt-0.5 size-3.5 shrink-0",
                                                selected ? "text-primary" : "text-muted-foreground",
                                              )}
                                              aria-hidden="true"
                                            />
                                            <div className="min-w-0 flex-1">
                                              <div className="flex items-center gap-1.5">
                                                <span className="truncate text-xs font-medium text-foreground">
                                                  {routing.name}
                                                </span>
                                                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                                  {routingModeLabel(routing.mode)}
                                                </span>
                                                {routing.isDefault && (
                                                  <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                                                    Default
                                                  </span>
                                                )}
                                              </div>
                                              {routing.description && (
                                                <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                                                  {routing.description}
                                                </p>
                                              )}
                                            </div>
                                            {selected && (
                                              <Check className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                                            )}
                                          </button>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                </PopoverContent>
                              </Popover>
                            ) : undefined
                          }
                        />
                      </form>

                      {welcome && (
                        <div className="mt-4 space-y-4">
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            {quickPromptChips.map((chip) => (
                              <button
                                key={chip.id}
                                type="button"
                                onClick={() => insertPrompt(chip.prompt)}
                                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:bg-accent/50 hover:text-foreground"
                              >
                                <Sparkles className="size-3 text-primary" aria-hidden="true" />
                                <span>{chip.label}</span>
                              </button>
                            ))}
                          </div>

                          {recalledCards.length > 0 && (
                            <div className="space-y-2 pt-1">
                              <div className="flex items-center justify-between px-1">
                                <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                  <Brain className="size-3.5 text-primary" aria-hidden="true" />
                                  {t("hermes.memoryRecalledTitle")}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInspectorTab("memory");
                                    setInspectorOpen(true);
                                  }}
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
                                    className="group flex flex-col items-start gap-1 rounded-xl border border-border bg-card px-3.5 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring"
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
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <HermesInspectorDrawer
              projectId={projectId}
              userId={userId}
              instanceId={instanceId}
              conversationId={conversationId}
              open={inspectorOpen}
              tab={inspectorTab}
              onTabChange={setInspectorTab}
              onOpenChange={setInspectorOpen}
              initialMemory={memorySnapshot.data}
              overview={overview.data}
              onSelectPrompt={insertPrompt}
              onAttachFile={attachWorkspaceFile}
              onOpenBudget={() => setBudgetOpen(true)}
              onOpenFullFiles={() => {
                setInspectorOpen(false);
                setActiveView("files");
              }}
            />
          </div>
        </section>
      )}

      <HermesBudgetDialog
        open={budgetOpen}
        onOpenChange={setBudgetOpen}
        overview={overview.data}
        loading={overview.isFetching}
        onRefresh={() => void overview.refetch()}
      />

      <Dialog open={Boolean(renameTarget)} onOpenChange={(open) => { if (!open) setRenameTarget(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Rename chat</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!renameTarget || !renameDraft.trim()) return;
              renameMutation.mutate({ id: renameTarget.id, title: renameDraft.trim() });
            }}
          >
            <Input
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder="Conversation title"
              maxLength={160}
              autoFocus
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRenameTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={!renameDraft.trim() || renameMutation.isPending}>
                {renameMutation.isPending ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
