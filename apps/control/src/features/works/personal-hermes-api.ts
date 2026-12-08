import type { InstanceStatus, ProvisioningStage } from "@tali/contracts";

export type PersonalHermesMemory = "native" | "durable";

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

export async function streamHermesTurn(
  projectId: string,
  conversationId: string,
  message: string,
  signal: AbortSignal,
  onEvent: (event: TurnEvent) => void,
  mentions?: HermesMentionAttachment[],
) {
  const response = await fetchPersonalHermes(projectId, `${hermesConversationsPath}/${encodeURIComponent(conversationId)}/turn`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message, ...(mentions?.length ? { mentions } : {}) }),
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
