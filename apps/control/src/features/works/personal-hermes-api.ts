import type { InstanceStatus, ProvisioningStage } from "@tali/contracts";

export type PersonalHermesMemory = "native" | "durable";

export type PersonalHermesPortalView =
  | "chat"
  | "schedules"
  | "tasks"
  | "files"
  | "capabilities";

export type PersonalHermesStatus =
  | { state: "available" | "not_configured" | "routing_unavailable" }
  | {
    state: "starting";
    memory: PersonalHermesMemory;
    instanceId: string;
    instanceName: string;
    stage: ProvisioningStage;
    memoryReady: boolean;
  }
  | {
    state: "unavailable";
    memory: PersonalHermesMemory;
    instanceId: string;
    instanceName: string;
    stage: ProvisioningStage | null;
    instanceStatus: InstanceStatus;
  }
  | {
    state: "ready";
    memory: PersonalHermesMemory;
    instanceId: string;
    instanceName: string;
    sandboxName: string;
    durableMemoryId: string | null;
  };

export interface PersonalHermesAssignment {
  instanceId: string;
  instanceName: string;
  sandboxName: string;
  status: InstanceStatus;
  memory: PersonalHermesMemory;
  durableMemoryId: string | null;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    username: string;
    displayName: string;
    email: string;
    image: string | null;
  };
}

export interface PersonalHermesConfig {
  personaId: string;
  modelRoutingId: string | null;
  memory: PersonalHermesMemory;
}

export interface PersonalHermesPersonaOption {
  id: string;
  name: string;
  roleLabel: string;
  description: string;
  icon: string;
  skillCount: number;
  mcpCount: number;
  knowledgeCount: number;
}

export interface PersonalHermesRoutingOption {
  id: string;
  name: string;
  status: string;
  isDefault: boolean;
}

export interface PersonalHermesDirectory {
  personaId: string | null;
  assignments: PersonalHermesAssignment[];
}

export interface PersonalHermesSettings {
  config: PersonalHermesConfig | null;
  personas: PersonalHermesPersonaOption[];
  modelRoutings: PersonalHermesRoutingOption[];
  durableMemoryAvailable: boolean;
  assignments: PersonalHermesAssignment[];
}

export interface PersonalHermesMemoryHighlight {
  id: string;
  kind: "fact" | "experience" | "insight";
  text: string;
  updatedAt: string;
  score: number | null;
}

export interface PersonalHermesMentalModelSummary {
  id: string;
  name: string;
  content: string;
  sourceQuery: string;
  lastRefreshedAt: string | null;
}

export interface PersonalHermesMemorySnapshot {
  mode: PersonalHermesMemory;
  instanceId: string;
  instanceName: string;
  memoryId: string | null;
  memoryName: string | null;
  status: string | null;
  counts: {
    total: number;
    facts: number;
    experiences: number;
    insights: number;
  };
  mentalModels: PersonalHermesMentalModelSummary[];
  highlights: PersonalHermesMemoryHighlight[];
  query: string | null;
}

export interface PersonalHermesModelRoutingOption {
  id: string;
  name: string;
  description: string;
  mode: string;
  isDefault: boolean;
  publicModelAlias: string;
}

export interface PersonalHermesOverview {
  instance: {
    id: string;
    name: string;
    sandboxName: string;
    status: string;
    memory: PersonalHermesMemory;
    personaName: string | null;
    personaRole: string | null;
    modelRoutingId: string | null;
    modelRoutingName: string | null;
    modelName: string | null;
    contextLength: number | null;
  };
  modelRoutings: PersonalHermesModelRoutingOption[];
  budget: {
    hardBudgetUsd: number | null;
    budgetDuration: string | null;
    budgetPeriodStartedAt: string | null;
    budgetResetsAt: string | null;
    projectSpendUsd: number;
    projectTotalTokens: number;
    instanceSpendUsd: number;
    instanceTotalTokens: number;
    instanceCalls: number;
    tpmLimit: number | null;
    percentUsed: number | null;
  };
  analytics: {
    periodDays: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalCacheReadTokens: number;
    totalApiCalls: number;
    totalSessions: number;
    totalMessages: number;
    daily: Array<Record<string, unknown>>;
    models: Array<Record<string, unknown>>;
  };
  counts: {
    activeSchedules: number;
    totalSchedules: number;
    activeTasks: number;
  };
}

export interface HermesCronJob {
  id: string;
  name?: string;
  schedule?: string;
  schedule_display?: string;
  prompt?: string;
  paused?: boolean;
  state?: string;
  next_run_at?: string | null;
  last_run_at?: string | null;
  last_status?: string | null;
  timezone?: string | null;
}

export interface HermesCronRun {
  id?: string;
  started_at?: string | number | null;
  finished_at?: string | number | null;
  status?: string;
  summary?: string;
  output?: string;
  error?: string | null;
}

export interface HermesKanbanBoardSummary {
  slug: string;
  name: string;
  description?: string;
  icon?: string;
  color?: string;
  archived?: boolean;
  is_current?: boolean;
  counts?: Record<string, number>;
  total?: number;
}

export interface HermesKanbanTask {
  id: string;
  title: string;
  body?: string | null;
  status?: string;
  priority?: number;
  assignee?: string | null;
  created_by?: string | null;
  created_at?: string | number | null;
  updated_at?: string | number | null;
  latest_summary?: string | null;
  result?: string | null;
  comment_count?: number;
  link_counts?: { parents?: number; children?: number };
  progress?: { done?: number; total?: number };
}

export interface HermesKanbanBoardResponse {
  boards: HermesKanbanBoardSummary[];
  activeBoard: string;
  board: {
    columns: Array<{
      name: string;
      tasks: HermesKanbanTask[];
    }>;
  };
  stats: {
    by_status?: Record<string, number>;
  };
}

export interface HermesKanbanTaskDetailResponse {
  task: HermesKanbanTask;
  comments?: Array<{
    id: string | number;
    author?: string;
    body?: string;
    created_at?: string | number | null;
  }>;
  events?: Array<{
    id: string | number;
    kind?: string;
    created_at?: string | number | null;
    payload?: Record<string, unknown>;
  }>;
  links?: {
    parents?: Array<{ id?: string; task_id?: string; title?: string; status?: string }>;
    children?: Array<{ id?: string; task_id?: string; title?: string; status?: string }>;
  };
  attachments?: Array<{
    id: string | number;
    filename?: string;
    name?: string;
    mime_type?: string;
    size?: number;
  }>;
}

export interface HermesFileEntry {
  name: string;
  path: string;
  is_directory?: boolean;
  is_dir?: boolean;
  kind?: string;
  size?: number | null;
  mtime?: number | null;
  mime_type?: string | null;
}

export interface HermesUploadedAttachment {
  name: string;
  size: number;
  mimeType: string;
  path: string;
}

export class PersonalHermesRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function fetchPersonalHermes(projectId: string, path: string, init?: RequestInit) {
  const response = await fetch(`/api/v1/projects/${encodeURIComponent(projectId)}/personal-hermes${path}`, {
    cache: "no-store",
    ...init,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new PersonalHermesRequestError(payload?.detail ?? `Hermes request failed (${response.status}).`, response.status);
  }
  return response;
}

export async function requestPersonalHermes<T>(projectId: string, path = "", init?: RequestInit): Promise<T> {
  return (await fetchPersonalHermes(projectId, path, init)).json();
}

export interface HermesConversation {
  id: string;
  title: string;
  updatedAt?: string | null;
}

export interface HermesMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export interface HermesMentionAttachment {
  kind: "skill" | "tool";
  id: string;
  label: string;
}

export interface PersonalHermesToolsCatalog {
  instanceId: string;
  instanceName: string;
  skills: Array<{
    id: string;
    name: string;
    category: string;
    description: string;
    bound: boolean;
  }>;
  tools: Array<{
    id: string;
    name: string;
    category: string;
    description: string;
  }>;
}

export type TurnEvent =
  | { type: "delta" | "final" | "thinking"; text: string }
  | { type: "tool_start"; tool: string; preview?: string }
  | { type: "tool_end"; tool: string; status: "completed" | "failed"; preview?: string }
  | { type: "started" | "working" | "approval_required" | "complete" | "cancelled" | "error" };

export const hermesConversationsPath = "/conversations";
export const hermesMessagesPath = (id: string) => `${hermesConversationsPath}/${encodeURIComponent(id)}/messages`;

export async function renameHermesConversation(projectId: string, conversationId: string, title: string) {
  return requestPersonalHermes<{ id: string; title: string }>(
    projectId,
    `${hermesConversationsPath}/${encodeURIComponent(conversationId)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title }),
    },
  );
}

export interface HermesConversationFeedbackItem {
  id: string;
  rating: "up" | "down" | null;
  tags: string[];
  note: string | null;
  syncedToMemory: boolean;
  curationStatus: "pending" | "approved" | "excluded";
}

export async function getHermesConversationFeedback(
  projectId: string,
  conversationId: string,
  signal?: AbortSignal,
): Promise<Record<string, HermesConversationFeedbackItem>> {
  const data = await requestPersonalHermes<{ feedback: Record<string, HermesConversationFeedbackItem> }>(
    projectId,
    `${hermesConversationsPath}/${encodeURIComponent(conversationId)}/feedback`,
    signal ? { signal } : undefined,
  );
  return data.feedback ?? {};
}

export async function submitHermesConversationFeedback(
  projectId: string,
  conversationId: string,
  payload: {
    messageKey: string;
    userPrompt: string;
    assistantReply: string;
    thinking?: string;
    toolCalls?: Array<{ tool: string; status: string; preview?: string }>;
    recalledMemories?: Array<{ id?: string; type?: string; text: string }>;
    modelRoutingId?: string | null;
    rating: "up" | "down";
    tags?: string[];
    note?: string;
    syncToMemory?: boolean;
  },
): Promise<HermesConversationFeedbackItem> {
  const saved = await requestPersonalHermes<{
    id: string;
    feedbackRating: "up" | "down" | null;
    feedbackTags: string[];
    feedbackNote: string | null;
    syncedToMemory: boolean;
    curationStatus: "pending" | "approved" | "excluded";
  }>(
    projectId,
    `${hermesConversationsPath}/${encodeURIComponent(conversationId)}/feedback`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
  return {
    id: saved.id,
    rating: saved.feedbackRating,
    tags: saved.feedbackTags ?? [],
    note: saved.feedbackNote ?? null,
    syncedToMemory: Boolean(saved.syncedToMemory),
    curationStatus: saved.curationStatus ?? "pending",
  };
}

export async function deleteHermesConversation(projectId: string, conversationId: string) {
  return requestPersonalHermes<{ id: string; deleted: boolean }>(
    projectId,
    `${hermesConversationsPath}/${encodeURIComponent(conversationId)}`,
    { method: "DELETE" },
  );
}

export async function uploadHermesFile(
  projectId: string,
  file: File,
  dir?: string,
): Promise<HermesUploadedAttachment> {
  const form = new FormData();
  form.append("file", file);
  const query = dir ? `?dir=${encodeURIComponent(dir)}` : "";
  return requestPersonalHermes<HermesUploadedAttachment>(projectId, `/files/upload${query}`, {
    method: "POST",
    body: form,
  });
}

export function hermesFileDownloadUrl(projectId: string, path: string): string {
  return `/api/v1/projects/${encodeURIComponent(projectId)}/personal-hermes/files/download?path=${encodeURIComponent(path)}`;
}

export function hermesFileInlineUrl(projectId: string, path: string): string {
  return `/api/v1/projects/${encodeURIComponent(projectId)}/personal-hermes/files/download?path=${encodeURIComponent(path)}&inline=1`;
}

export async function streamHermesTurn(
  projectId: string,
  conversationId: string,
  message: string,
  signal: AbortSignal,
  onEvent: (event: TurnEvent) => void,
  mentions?: HermesMentionAttachment[],
  attachments?: Array<{ name: string; path: string; mimeType?: string }>,
  modelRoutingId?: string,
) {
  const response = await fetchPersonalHermes(projectId, `${hermesConversationsPath}/${encodeURIComponent(conversationId)}/turn`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message,
      ...(mentions?.length ? { mentions } : {}),
      ...(attachments?.length ? { attachments } : {}),
      ...(modelRoutingId ? { modelRoutingId } : {}),
    }),
    signal,
  });
  if (!response.body) throw new Error("Missing Hermes response stream.");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    let pending = "";
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      const lines = (pending + chunk.value).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (line) onEvent(JSON.parse(line) as TurnEvent);
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
