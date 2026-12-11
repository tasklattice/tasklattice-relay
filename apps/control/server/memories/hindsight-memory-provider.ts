import { getControlConfig } from "../config/control-config";
import { createHash } from "node:crypto";
import {
  HindsightClient,
  HindsightError,
  createClient,
  createConfig,
  sdk,
  type Client,
  type DocumentResponse,
  type RecallResult as HindsightRecallResult,
} from "@vectorize-io/hindsight-client";
import {
  memoryConversationSchema,
  type MemoryConversation,
  type MemoryEvidence,
  type MemoryExperience,
  type MemoryFact,
  type MemoryInsight,
  type MemoryItem,
  type MemoryPage,
} from "@tali/contracts";
import { z } from "zod";
import {
  MemoryProviderError,
  type AppendConversationInput,
  type AppendConversationResult,
  type ChangeMemoryItemStatusInput,
  type CreateDirectiveInput,
  type CreateMentalModelInput,
  type CreateProviderMemoryInput,
  type DeleteConversationInput,
  type DeleteProviderMemoryInput,
  type ExportProviderMemoryInput,
  type GetMemoryConversationInput,
  type GetMemoryItemInput,
  type ListMemoryItemsInput,
  type MemoryBankCognitiveProfile,
  type MemoryDirective,
  type MemoryEntityDetail,
  type MemoryEntitySummary,
  type MemoryMentalModel,
  type MemoryProvider,
  type MemoryProviderCapabilities,
  type MemoryProviderScope,
  type ProviderDeleteResult,
  type ProviderExportResult,
  type ProviderHealth,
  type ProviderHealthInput,
  type ProviderMemoryRef,
  type RecallInput,
  type RecallResult,
  type ReflectCitation,
  type ReflectInput,
  type ReflectResult,
  type RetainContentInput,
  type RetainContentResult,
  type UpdateBankProfileInput,
  type UpdateMemoryItemInput,
} from "./memory-provider";

const rawMemorySchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  type: z.string().nullable().optional(),
  context: z.string().nullable().optional(),
  occurred_start: z.string().nullable().optional(),
  occurred_end: z.string().nullable().optional(),
  mentioned_at: z.string().nullable().optional(),
  document_id: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  updated_at: z.string().nullable().optional(),
  state: z.string().nullable().optional(),
  source_fact_ids: z.array(z.string()).nullable().optional(),
}).passthrough();

type RawMemory = z.infer<typeof rawMemorySchema>;

const providerKindMap = {
  fact: "world",
  experience: "experience",
  insight: "observation",
} as const;

export interface HindsightMemoryProviderOptions {
  baseUrl?: string;
  apiKey?: string;
  requestTimeoutMs?: number;
}

function requireConfigured(value: string | undefined, name: string): string {
  const configured = value?.trim();
  if (!configured) throw new Error(`${name} is required for the Hindsight Memory provider.`);
  return configured;
}

function normalizeBaseUrl(value: string): string {
  const url = new URL(value);
  if (!new Set(["http:", "https:"]).has(url.protocol)) {
    throw new Error("memory.baseUrl must use HTTP or HTTPS.");
  }
  url.pathname = url.pathname.replace(/\/+$/, "");
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/$/, "");
}

function providerReference(input: CreateProviderMemoryInput): string {
  const digest = createHash("sha256")
    .update(`${input.projectId}\0${input.memoryId}`)
    .digest("hex")
    .slice(0, 40);
  return `tali_${digest}`;
}

function operationUuid(input: string): string {
  const bytes = Buffer.from(createHash("sha256").update(input).digest().subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | null | undefined): number {
  if (!cursor) return 0;
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      offset?: unknown;
    };
    if (typeof value.offset === "number" && Number.isInteger(value.offset) && value.offset >= 0) {
      return value.offset;
    }
  } catch {
    // Mapped to the stable validation error below.
  }
  throw new MemoryProviderError({
    code: "invalid_request",
    message: "The Memory page cursor is invalid.",
    retryable: false,
  });
}

function itemTimestamp(raw: RawMemory): string {
  return raw.updated_at
    ?? raw.created_at
    ?? raw.mentioned_at
    ?? raw.occurred_start
    ?? "1970-01-01T00:00:00.000Z";
}

function evidence(raw: RawMemory): MemoryEvidence[] {
  if (!raw.document_id) return [];
  return [{
    sourceDocumentId: raw.document_id,
    sourceItemId: raw.id,
    excerpt: raw.text,
    occurredAt: raw.mentioned_at ?? raw.occurred_start ?? null,
  }];
}

function itemStatus(raw: RawMemory): "active" | "invalidated" {
  return raw.state === "invalidated" ? "invalidated" : "active";
}

function mapFact(raw: RawMemory): MemoryFact {
  const timestamp = itemTimestamp(raw);
  return {
    kind: "fact",
    id: raw.id,
    text: raw.text,
    status: itemStatus(raw),
    evidence: evidence(raw),
    createdAt: raw.created_at ?? timestamp,
    updatedAt: timestamp,
  };
}

function mapExperience(raw: RawMemory): MemoryExperience {
  const timestamp = itemTimestamp(raw);
  return {
    kind: "experience",
    id: raw.id,
    title: raw.context?.trim() || "Experience",
    summary: raw.text,
    situation: "",
    goal: "",
    actions: [],
    outcome: "",
    lessonLearned: "",
    status: itemStatus(raw),
    occurredStart: raw.occurred_start ?? null,
    occurredEnd: raw.occurred_end ?? null,
    hindsightMemoryIds: [raw.id],
    sourceDocumentIds: raw.document_id ? [raw.document_id] : [],
    evidence: evidence(raw),
    version: 1,
    createdAt: raw.created_at ?? timestamp,
    updatedAt: timestamp,
  };
}

function mapInsight(raw: RawMemory): MemoryInsight {
  const timestamp = itemTimestamp(raw);
  return {
    kind: "insight",
    id: raw.id,
    text: raw.text,
    status: itemStatus(raw),
    evidence: evidence(raw),
    createdAt: raw.created_at ?? timestamp,
    updatedAt: timestamp,
  };
}

function mapItem(value: unknown): MemoryItem {
  const raw = rawMemorySchema.parse(value);
  if (raw.type === "experience") return mapExperience(raw);
  if (raw.type === "observation") return mapInsight(raw);
  return mapFact(raw);
}

function experienceText(item: MemoryExperience): string {
  return [
    item.summary,
    item.situation && `Situation: ${item.situation}`,
    item.goal && `Goal: ${item.goal}`,
    item.actions.length ? `Actions:\n${item.actions.map((action) => `- ${action}`).join("\n")}` : "",
    item.outcome && `Outcome: ${item.outcome}`,
    item.lessonLearned && `Lesson learned: ${item.lessonLearned}`,
  ].filter(Boolean).join("\n\n");
}

function conversationContent(conversation: MemoryConversation): string {
  return JSON.stringify(conversation);
}

function documentConversation(document: DocumentResponse): MemoryConversation {
  if (document.original_text) {
    try {
      return memoryConversationSchema.parse(JSON.parse(document.original_text));
    } catch {
      // Older/external Hindsight documents fall back to a readable projection.
    }
  }
  return {
    id: document.id,
    title: null,
    summary: null,
    sourceDocumentIds: [document.id],
    startedAt: document.created_at,
    endedAt: document.updated_at,
    messages: document.original_text
      ? [{
          id: `${document.id}:source`,
          role: "system",
          text: document.original_text,
          occurredAt: document.created_at,
        }]
      : [],
  };
}

export class HindsightMemoryProvider implements MemoryProvider {
  readonly kind = "hindsight";
  readonly capabilities: MemoryProviderCapabilities = {
    typedMemory: true,
    evidence: true,
    curation: true,
    invalidation: true,
    export: true,
    asyncRetain: true,
    observations: true,
  };

  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly requestTimeoutMs: number;
  private readonly client: HindsightClient;
  private readonly rawClient: Client;

  constructor(options: HindsightMemoryProviderOptions = {}) {
    this.baseUrl = normalizeBaseUrl(requireConfigured(
      options.baseUrl ?? getControlConfig().memory.baseUrl,
      "memory.baseUrl",
    ));
    this.apiKey = requireConfigured(
      options.apiKey ?? getControlConfig().memory.apiKey,
      "memory.apiKey",
    );
    this.requestTimeoutMs = options.requestTimeoutMs ?? 7_000;
    const headers = {
      Authorization: `Bearer ${this.apiKey}`,
      "User-Agent": "tasklattice-relay-memory/1",
    };
    this.client = new HindsightClient({
      // Relay owns the recall deadline and durable outbox retry schedule.
      maxAttempts: 1,
      baseUrl: this.baseUrl,
      apiKey: this.apiKey,
      userAgent: headers["User-Agent"],
    });
    this.rawClient = createClient(createConfig({ baseUrl: this.baseUrl, headers }));
  }

  async createMemory(input: CreateProviderMemoryInput): Promise<ProviderMemoryRef> {
    const providerRef = providerReference(input);
    await this.withErrors("create", () => this.client.createBank(providerRef, {
      name: input.displayName,
      retainMission: "Retain durable facts, completed work, outcomes, and lessons that help this agent in future conversations.",
      enableObservations: true,
      observationsMission: "Synthesize stable, evidence-backed insights that remain useful across conversations.",
      signal: this.signal(),
    }));
    return { providerRef };
  }

  async appendConversation(input: AppendConversationInput): Promise<AppendConversationResult> {
    const operationId = operationUuid(`${input.providerRef}:${input.idempotencyKey}`);
    const response = await this.withErrors("retain", () => this.client.retain(
      input.providerRef,
      conversationContent(input.conversation),
      {
        async: true,
        operationId,
        documentId: input.conversation.id,
        context: "TaskLattice Agent conversation",
        timestamp: input.conversation.endedAt ?? input.conversation.startedAt,
        metadata: {
          relay_content_type: "conversation",
          relay_conversation_id: input.conversation.id,
        },
        signal: this.signal(),
      },
    ));
    return {
      conversationId: input.conversation.id,
      operationId: response.operation_id ?? operationId,
      acceptedAt: new Date().toISOString(),
    };
  }

  async recall(input: RecallInput): Promise<RecallResult> {
    const response = await this.withErrors("recall", () => this.client.recall(
      input.providerRef,
      input.query,
      {
        ...(input.types
          ? { types: input.types.map((type) => providerKindMap[type]) }
          : {}),
        ...(input.budget ? { budget: input.budget } : {}),
        preferObservations: true,
        includeSourceFacts: true,
        includeChunks: false,
        maxTokens: Math.max(256, Math.min(8_192, input.maxItems * 384)),
        signal: input.signal ?? this.signal(20_000),
      },
    ));
    return {
      items: response.results.slice(0, input.maxItems).map((result) => ({
        item: mapItem(result),
        score: this.recallScore(result),
      })),
      summary: null,
    };
  }

  async retainContent(input: RetainContentInput): Promise<RetainContentResult> {
    const data = await this.bankJson<{
      success?: boolean;
      items_count?: number;
      async?: boolean;
      operation_id?: string | null;
    }>(
      "retain content",
      "POST",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/memories`,
      {
        async: input.async ?? false,
        items: [
          {
            content: input.content,
            ...(input.context ? { context: input.context } : {}),
            ...(input.documentId ? { document_id: input.documentId } : {}),
            ...(input.timestamp ? { timestamp: input.timestamp } : {}),
            ...(input.tags?.length ? { tags: input.tags } : {}),
          },
        ],
      },
      45_000,
    );
    return {
      success: data.success !== false,
      itemsCount: data.items_count ?? 1,
      async: Boolean(data.async),
      operationId: data.operation_id ?? null,
    };
  }

  async reflect(input: ReflectInput): Promise<ReflectResult> {
    const data = await this.bankJson<{
      text?: string;
      based_on?: Record<string, Array<{
        id?: string;
        text?: string;
        content?: string;
        name?: string;
        context?: string | null;
        occurred_start?: string | null;
        mentioned_at?: string | null;
      }>>;
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        total_tokens?: number;
      };
    }>(
      "reflect",
      "POST",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/reflect`,
      {
        query: input.query,
        budget: input.budget ?? "mid",
        ...(input.context ? { context: input.context } : {}),
        ...(input.maxTokens ? { max_tokens: input.maxTokens } : {}),
        include: { facts: {} },
      },
      60_000,
    );

    const basedOn: ReflectCitation[] = [];
    const kindMapping: Record<string, ReflectCitation["kind"]> = {
      world: "fact",
      fact: "fact",
      facts: "fact",
      experience: "experience",
      experiences: "experience",
      observation: "insight",
      observations: "insight",
      mental_model: "mental_model",
      mental_models: "mental_model",
      directive: "directive",
      directives: "directive",
    };
    for (const [bucket, entries] of Object.entries(data.based_on ?? {})) {
      if (!Array.isArray(entries)) continue;
      const kind = kindMapping[bucket.toLowerCase()] ?? "fact";
      for (const entry of entries) {
        const text = (entry.text ?? entry.content ?? entry.name ?? "").trim();
        if (!text) continue;
        basedOn.push({
          id: entry.id ?? `${bucket}-${basedOn.length}`,
          kind,
          text,
          context: entry.context ?? null,
          occurredAt: entry.occurred_start ?? entry.mentioned_at ?? null,
        });
      }
    }

    return {
      text: (data.text ?? "").trim(),
      basedOn,
      ...(data.usage
        ? {
            usage: {
              ...(data.usage.input_tokens !== undefined ? { inputTokens: data.usage.input_tokens } : {}),
              ...(data.usage.output_tokens !== undefined ? { outputTokens: data.usage.output_tokens } : {}),
              ...(data.usage.total_tokens !== undefined ? { totalTokens: data.usage.total_tokens } : {}),
            },
          }
        : {}),
    };
  }

  async listMentalModels(input: MemoryProviderScope): Promise<MemoryMentalModel[]> {
    const data = await this.bankJson<{
      items?: Array<{
        id: string;
        name: string;
        source_query?: string;
        content?: string;
        tags?: string[];
        is_stale?: boolean;
        last_refreshed_at?: string | null;
        created_at?: string | null;
      }>;
    }>(
      "list mental models",
      "GET",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/mental-models?limit=100`,
    );
    return (data.items ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      sourceQuery: item.source_query ?? "",
      content: item.content ?? "",
      tags: Array.isArray(item.tags) ? item.tags : [],
      isStale: Boolean(item.is_stale),
      lastRefreshedAt: item.last_refreshed_at ?? null,
      createdAt: item.created_at ?? null,
    }));
  }

  async createMentalModel(
    input: CreateMentalModelInput,
  ): Promise<{ id: string; operationId?: string | null }> {
    const data = await this.bankJson<{
      mental_model_id?: string;
      id?: string;
      operation_id?: string | null;
    }>(
      "create mental model",
      "POST",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/mental-models`,
      {
        name: input.name,
        source_query: input.sourceQuery,
        ...(input.tags?.length ? { tags: input.tags } : {}),
        ...(input.maxTokens ? { max_tokens: input.maxTokens } : {}),
      },
      30_000,
    );
    return {
      id: data.mental_model_id ?? data.id ?? "",
      operationId: data.operation_id ?? null,
    };
  }

  async refreshMentalModel(
    input: MemoryProviderScope & { mentalModelId: string },
  ): Promise<{ operationId?: string | null; status?: string }> {
    const data = await this.bankJson<{
      operation_id?: string | null;
      status?: string;
    }>(
      "refresh mental model",
      "POST",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/mental-models/${encodeURIComponent(input.mentalModelId)}/refresh`,
      {},
      30_000,
    );
    return {
      operationId: data.operation_id ?? null,
      status: data.status ?? "submitted",
    };
  }

  async deleteMentalModel(
    input: MemoryProviderScope & { mentalModelId: string },
  ): Promise<void> {
    await this.bankJson(
      "delete mental model",
      "DELETE",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/mental-models/${encodeURIComponent(input.mentalModelId)}`,
    );
  }

  async triggerConsolidation(
    input: MemoryProviderScope,
  ): Promise<{ operationId?: string | null; deduplicated?: boolean }> {
    const data = await this.bankJson<{
      operation_id?: string | null;
      deduplicated?: boolean;
    }>(
      "consolidate",
      "POST",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/consolidate`,
      {},
      30_000,
    );
    return {
      operationId: data.operation_id ?? null,
      deduplicated: Boolean(data.deduplicated),
    };
  }

  async listEntities(
    input: MemoryProviderScope & { limit?: number; offset?: number },
  ): Promise<{ items: MemoryEntitySummary[]; total: number }> {
    const limit = Math.max(1, Math.min(200, input.limit ?? 50));
    const offset = Math.max(0, input.offset ?? 0);
    const data = await this.bankJson<{
      items?: Array<{
        id: string;
        canonical_name: string;
        mention_count?: number;
        first_seen?: string | null;
        last_seen?: string | null;
      }>;
      total?: number;
    }>(
      "list entities",
      "GET",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/entities?limit=${limit}&offset=${offset}`,
    );
    const items = (data.items ?? []).map((item) => ({
      id: item.id,
      canonicalName: item.canonical_name,
      mentionCount: item.mention_count ?? 0,
      firstSeen: item.first_seen ?? null,
      lastSeen: item.last_seen ?? null,
    }));
    return { items, total: data.total ?? items.length };
  }

  async getEntity(
    input: MemoryProviderScope & { entityId: string },
  ): Promise<MemoryEntityDetail> {
    const data = await this.bankJson<{
      id: string;
      canonical_name: string;
      mention_count?: number;
      first_seen?: string | null;
      last_seen?: string | null;
      observations?: Array<{ text?: string; mentioned_at?: string | null }>;
    }>(
      "get entity",
      "GET",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/entities/${encodeURIComponent(input.entityId)}`,
    );
    return {
      id: data.id,
      canonicalName: data.canonical_name,
      mentionCount: data.mention_count ?? 0,
      firstSeen: data.first_seen ?? null,
      lastSeen: data.last_seen ?? null,
      observations: (data.observations ?? [])
        .filter((o) => Boolean(o.text))
        .map((o) => ({ text: o.text ?? "", mentionedAt: o.mentioned_at ?? null })),
    };
  }

  async regenerateEntity(
    input: MemoryProviderScope & { entityId: string },
  ): Promise<MemoryEntityDetail> {
    const data = await this.bankJson<{
      id: string;
      canonical_name: string;
      mention_count?: number;
      first_seen?: string | null;
      last_seen?: string | null;
      observations?: Array<{ text?: string; mentioned_at?: string | null }>;
    }>(
      "regenerate entity",
      "POST",
      `/v1/default/banks/${encodeURIComponent(input.providerRef)}/entities/${encodeURIComponent(input.entityId)}/regenerate`,
      {},
      30_000,
    );
    return {
      id: data.id,
      canonicalName: data.canonical_name,
      mentionCount: data.mention_count ?? 0,
      firstSeen: data.first_seen ?? null,
      lastSeen: data.last_seen ?? null,
      observations: (data.observations ?? [])
        .filter((o) => Boolean(o.text))
        .map((o) => ({ text: o.text ?? "", mentionedAt: o.mentioned_at ?? null })),
    };
  }

  async getCognitiveProfile(
    input: MemoryProviderScope,
  ): Promise<MemoryBankCognitiveProfile> {
    const bank = encodeURIComponent(input.providerRef);
    const [profile, directivesResp, statsResp] = await Promise.all([
      this.bankJson<{
        mission?: string | null;
        background?: string | null;
        disposition?: { skepticism?: number; literalism?: number; empathy?: number };
      }>("get bank profile", "GET", `/v1/default/banks/${bank}/profile`),
      this.bankJson<{
        items?: Array<{
          id: string;
          name: string;
          content: string;
          priority?: number;
          is_active?: boolean;
          tags?: string[];
          created_at?: string | null;
        }>;
      }>("list directives", "GET", `/v1/default/banks/${bank}/directives?limit=100`).catch(
        () => ({ items: [] }),
      ),
      this.bankJson<{
        total_nodes?: number;
        total_links?: number;
        total_documents?: number;
        total_observations?: number;
        pending_operations?: number;
        pending_consolidation?: number;
        last_consolidated_at?: string | null;
        last_memory_write_at?: string | null;
      }>("get bank stats", "GET", `/v1/default/banks/${bank}/stats`).catch(() => undefined),
    ]);

    return {
      mission: profile.mission ?? "",
      background: profile.background ?? "",
      disposition: {
        skepticism: profile.disposition?.skepticism ?? 3,
        literalism: profile.disposition?.literalism ?? 3,
        empathy: profile.disposition?.empathy ?? 3,
      },
      directives: (directivesResp.items ?? []).map((item) => ({
        id: item.id,
        name: item.name,
        content: item.content,
        priority: item.priority ?? 0,
        isActive: item.is_active !== false,
        tags: Array.isArray(item.tags) ? item.tags : [],
        createdAt: item.created_at ?? null,
      })),
      stats: {
        totalNodes: statsResp?.total_nodes ?? 0,
        totalLinks: statsResp?.total_links ?? 0,
        totalDocuments: statsResp?.total_documents ?? 0,
        totalObservations: statsResp?.total_observations ?? 0,
        pendingOperations: statsResp?.pending_operations ?? 0,
        pendingConsolidation: statsResp?.pending_consolidation ?? 0,
        lastConsolidatedAt: statsResp?.last_consolidated_at ?? null,
        lastMemoryWriteAt: statsResp?.last_memory_write_at ?? null,
      },
    };
  }

  async updateCognitiveProfile(
    input: UpdateBankProfileInput,
  ): Promise<MemoryBankCognitiveProfile> {
    const bank = encodeURIComponent(input.providerRef);
    const body: Record<string, unknown> = {};
    if (input.mission !== undefined) body.mission = input.mission;
    if (input.disposition) {
      body.disposition = input.disposition;
      body.disposition_skepticism = input.disposition.skepticism;
      body.disposition_literalism = input.disposition.literalism;
      body.disposition_empathy = input.disposition.empathy;
    }
    await this.bankJson("update bank profile", "PATCH", `/v1/default/banks/${bank}`, body);
    return this.getCognitiveProfile(input);
  }

  async createDirective(input: CreateDirectiveInput): Promise<MemoryDirective> {
    const bank = encodeURIComponent(input.providerRef);
    const data = await this.bankJson<{
      id: string;
      name: string;
      content: string;
      priority?: number;
      is_active?: boolean;
      tags?: string[];
      created_at?: string | null;
    }>("create directive", "POST", `/v1/default/banks/${bank}/directives`, {
      name: input.name,
      content: input.content,
      priority: input.priority ?? 0,
      is_active: input.isActive ?? true,
      ...(input.tags?.length ? { tags: input.tags } : {}),
    });
    return {
      id: data.id,
      name: data.name,
      content: data.content,
      priority: data.priority ?? 0,
      isActive: data.is_active !== false,
      tags: Array.isArray(data.tags) ? data.tags : [],
      createdAt: data.created_at ?? null,
    };
  }

  async deleteDirective(
    input: MemoryProviderScope & { directiveId: string },
  ): Promise<void> {
    const bank = encodeURIComponent(input.providerRef);
    await this.bankJson(
      "delete directive",
      "DELETE",
      `/v1/default/banks/${bank}/directives/${encodeURIComponent(input.directiveId)}`,
    );
  }

  async listConversations(input: ListMemoryItemsInput): Promise<MemoryPage<MemoryConversation>> {
    const offset = decodeCursor(input.cursor);
    const response = await this.withErrors("list conversations", () => this.client.listDocuments(
      input.providerRef,
      { limit: input.limit, offset, signal: this.signal() },
    ));
    const documents = await Promise.all(response.items.map(async (item) => {
      const id = z.object({ id: z.string().min(1) }).passthrough().parse(item).id;
      const document = await this.withErrors("get conversation", () => this.client.getDocument(
        input.providerRef,
        id,
        { signal: this.signal() },
      ));
      if (!document) {
        throw new MemoryProviderError({
          code: "not_found",
          message: "A Memory conversation disappeared while its page was loading.",
          retryable: true,
        });
      }
      return documentConversation(document);
    }));
    const nextOffset = offset + documents.length;
    return {
      items: documents,
      nextCursor: nextOffset < response.total ? encodeCursor(nextOffset) : null,
      totalCount: response.total,
    };
  }

  async getConversation(input: GetMemoryConversationInput): Promise<MemoryConversation> {
    const document = await this.withErrors("get conversation", () =>
      this.client.getDocument(input.providerRef, input.conversationId, {
        signal: this.signal(),
      })
    );
    if (!document) {
      throw new MemoryProviderError({
        code: "not_found",
        message: "The requested Memory conversation was not found.",
        retryable: false,
      });
    }
    return documentConversation(document);
  }

  async listFacts(input: ListMemoryItemsInput): Promise<MemoryPage<MemoryFact>> {
    return this.listTyped(input, "world", (raw) => mapFact(raw));
  }

  async listExperiences(input: ListMemoryItemsInput): Promise<MemoryPage<MemoryExperience>> {
    return this.listTyped(input, "experience", (raw) => mapExperience(raw));
  }

  async listInsights(input: ListMemoryItemsInput): Promise<MemoryPage<MemoryInsight>> {
    return this.listTyped(input, "observation", (raw) => mapInsight(raw));
  }

  async getItem(input: GetMemoryItemInput): Promise<MemoryItem> {
    const response = await this.withErrors("get item", () => sdk.getMemory({
      client: this.rawClient,
      path: { bank_id: input.providerRef, memory_id: input.itemId },
      signal: this.signal(),
    }));
    return mapItem(this.sdkData(response, "get item"));
  }

  async updateItem(input: UpdateMemoryItemInput): Promise<MemoryItem> {
    const item = input.item;
    if (item.kind === "insight") {
      throw new MemoryProviderError({
        code: "invalid_request",
        message: "Learned Insights are derived and cannot be edited directly.",
        retryable: false,
      });
    }
    await this.withErrors("update item", () => sdk.updateMemory({
      client: this.rawClient,
      path: { bank_id: input.providerRef, memory_id: item.id },
      body: item.kind === "fact"
        ? { text: item.text, state: item.status === "active" ? "valid" : "invalidated" }
        : {
            text: experienceText(item),
            context: item.title,
            occurred_start: item.occurredStart ?? "",
            occurred_end: item.occurredEnd ?? "",
            fact_type: "experience",
            state: item.status === "active" ? "valid" : "invalidated",
          },
      signal: this.signal(),
    }).then((response) => this.sdkData(response, "update item")));
    return item;
  }

  async invalidateItem(input: ChangeMemoryItemStatusInput): Promise<void> {
    await this.changeItemState(input, "invalidated");
  }

  async restoreItem(input: ChangeMemoryItemStatusInput): Promise<void> {
    await this.changeItemState(input, "valid");
  }

  async deleteConversation(input: DeleteConversationInput): Promise<ProviderDeleteResult> {
    const existing = await this.withErrors("get conversation", () => this.client.getDocument(
      input.providerRef,
      input.conversationId,
      { signal: this.signal() },
    ));
    if (!existing) return { deleted: false, verifiedAbsent: true };
    await this.withErrors("delete conversation", () => sdk.deleteDocument({
      client: this.rawClient,
      path: { bank_id: input.providerRef, document_id: input.conversationId },
      signal: this.signal(),
    }).then((response) => this.sdkData(response, "delete conversation")));
    const remaining = await this.withErrors("verify conversation deletion", () =>
      this.client.getDocument(input.providerRef, input.conversationId, { signal: this.signal() })
    );
    return { deleted: true, verifiedAbsent: remaining === null };
  }

  async exportMemory(input: ExportProviderMemoryInput): Promise<ProviderExportResult> {
    const content = await this.withErrors("export", () => this.client.exportDocuments(
      input.providerRef,
      { includeObservations: true, timeoutMs: 300_000, signal: this.signal(300_000) },
    ));
    return {
      contentType: "application/zip",
      filename: `${input.memoryId}.zip`,
      content,
    };
  }

  async deleteMemory(input: DeleteProviderMemoryInput): Promise<ProviderDeleteResult> {
    if (!(await this.bankExists(input.providerRef))) {
      return { deleted: false, verifiedAbsent: true };
    }
    await this.withErrors("delete", () => sdk.deleteBank({
      client: this.rawClient,
      path: { bank_id: input.providerRef },
      signal: this.signal(),
    }).then((response) => this.sdkData(response, "delete")));
    return { deleted: true, verifiedAbsent: !(await this.bankExists(input.providerRef)) };
  }

  async healthCheck(_input: ProviderHealthInput): Promise<ProviderHealth> {
    const checkedAt = new Date().toISOString();
    try {
      await this.client.getVersion({ signal: this.signal() });
      return { status: "healthy", checkedAt };
    } catch (error) {
      const mapped = this.mapError(error, "health check");
      return {
        status: mapped.code === "authentication" ? "degraded" : "unavailable",
        checkedAt,
      };
    }
  }

  private async listTyped<T>(
    input: ListMemoryItemsInput,
    type: "world" | "experience" | "observation",
    project: (raw: RawMemory) => T,
  ): Promise<MemoryPage<T>> {
    const offset = decodeCursor(input.cursor);
    const response = await this.withErrors(`list ${type}`, () => this.client.listMemories(
      input.providerRef,
      {
        type,
        limit: input.limit,
        offset,
        ...(input.query ? { q: input.query } : {}),
        ...(input.status
          ? { state: input.status === "active" ? "valid" : "invalidated" }
          : {}),
        ...(input.sourceDocumentId
          ? { documentId: input.sourceDocumentId }
          : {}),
        signal: this.signal(),
      },
    ));
    const items = response.items.map((item) => project(rawMemorySchema.parse(item)));
    const nextOffset = offset + items.length;
    return {
      items,
      nextCursor: nextOffset < response.total ? encodeCursor(nextOffset) : null,
      totalCount: response.total,
    };
  }

  private async changeItemState(
    input: ChangeMemoryItemStatusInput,
    state: "valid" | "invalidated",
  ): Promise<void> {
    await this.withErrors("change item state", () => sdk.updateMemory({
      client: this.rawClient,
      path: { bank_id: input.providerRef, memory_id: input.itemId },
      body: { state },
      signal: this.signal(),
    }).then((response) => this.sdkData(response, "change item state")));
  }

  private recallScore(result: HindsightRecallResult): number {
    return result.scores?.final
      ?? result.scores?.reranker
      ?? result.scores?.semantic
      ?? 0;
  }

  private async bankJson<T = Record<string, unknown>>(
    operation: string,
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body?: unknown,
    timeoutMs = this.requestTimeoutMs,
  ): Promise<T> {
    return this.withErrors(operation, async () => {
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "User-Agent": "tasklattice-relay-memory/1",
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: this.signal(timeoutMs),
      });
      const text = await response.text();
      if (!response.ok) {
        throw new HindsightError(`${operation} failed`, response.status, text);
      }
      if (!text.trim()) return {} as T;
      return JSON.parse(text) as T;
    });
  }

  private async bankExists(providerRef: string): Promise<boolean> {
    try {
      await this.client.getBankConfig(providerRef, { signal: this.signal() });
      return true;
    } catch (error) {
      if (error instanceof HindsightError && error.statusCode === 404) return false;
      throw this.mapError(error, "verify deletion");
    }
  }

  private sdkData<T extends { data?: unknown; error?: unknown; response?: Response }>(
    result: T,
    operation: string,
  ): unknown {
    if (result.data !== undefined) return result.data;
    throw new HindsightError(
      `${operation} failed`,
      result.response?.status,
      result.error,
    );
  }

  private signal(timeoutMs = this.requestTimeoutMs): AbortSignal {
    return AbortSignal.timeout(timeoutMs);
  }

  private async withErrors<T>(operation: string, action: () => Promise<T>): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (error instanceof MemoryProviderError) throw error;
      throw this.mapError(error, operation);
    }
  }

  private mapError(error: unknown, operation: string): MemoryProviderError {
    if (
      error instanceof DOMException && error.name === "TimeoutError"
      || error instanceof Error && error.name === "AbortError"
    ) {
      return new MemoryProviderError({
        code: "timeout",
        message: `The Memory provider timed out during ${operation}.`,
        retryable: true,
      });
    }
    const status = error instanceof HindsightError ? error.statusCode : undefined;
    if (status === 401 || status === 403) {
      return new MemoryProviderError({
        code: "authentication",
        message: "The Memory provider rejected Relay's service identity.",
        retryable: false,
        marksMemoryDegraded: true,
      });
    }
    if (status === 404) {
      return new MemoryProviderError({
        code: "not_found",
        message: "The requested Memory provider resource was not found.",
        retryable: false,
      });
    }
    if (status === 409) {
      return new MemoryProviderError({
        code: "conflict",
        message: "The Memory provider rejected a conflicting operation.",
        retryable: false,
      });
    }
    if (status === 400 || status === 422) {
      return new MemoryProviderError({
        code: "invalid_request",
        message: "The Memory provider rejected an invalid Relay request.",
        retryable: false,
      });
    }
    if (status === 408 || status === 429 || status !== undefined && status >= 500) {
      return new MemoryProviderError({
        code: "unavailable",
        message: `The Memory provider is temporarily unavailable during ${operation}.`,
        retryable: true,
      });
    }
    return new MemoryProviderError({
      code: "internal",
      message: `The Memory provider could not complete ${operation}.`,
      retryable: false,
      marksMemoryDegraded: true,
    });
  }
}
