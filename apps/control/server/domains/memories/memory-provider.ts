import type {
  MemoryConversation,
  MemoryExperience,
  MemoryFact,
  MemoryInsight,
  MemoryItem,
  MemoryPage,
  MemorySummary,
} from "@tali/contracts";

export interface MemoryProviderCapabilities {
  typedMemory: boolean;
  evidence: boolean;
  curation: boolean;
  invalidation: boolean;
  export: boolean;
  asyncRetain: boolean;
  observations: boolean;
}

export interface ProviderMemoryRef {
  providerRef: string;
}

export interface MemoryProviderScope {
  projectId: string;
  memoryId: string;
  providerRef: string;
}

export interface CreateProviderMemoryInput {
  projectId: string;
  memoryId: string;
  displayName: string;
  idempotencyKey: string;
}

export interface AppendConversationInput extends MemoryProviderScope {
  conversation: MemoryConversation;
  idempotencyKey: string;
}

export interface AppendConversationResult {
  conversationId: string;
  operationId: string;
  acceptedAt: string;
}

export interface RecallInput extends MemoryProviderScope {
  query: string;
  maxItems: number;
  budget?: "low" | "mid" | "high";
  types?: Array<"fact" | "experience" | "insight">;
  signal?: AbortSignal;
}

export interface RetainContentInput extends MemoryProviderScope {
  content: string;
  context?: string;
  documentId?: string;
  timestamp?: string;
  tags?: string[];
  async?: boolean;
}

export interface RetainContentResult {
  success: boolean;
  itemsCount: number;
  async: boolean;
  operationId?: string | null;
}

export interface ReflectInput extends MemoryProviderScope {
  query: string;
  budget?: "low" | "mid" | "high";
  context?: string;
  maxTokens?: number;
}

export interface ReflectCitation {
  id: string;
  kind: "fact" | "experience" | "insight" | "mental_model" | "directive";
  text: string;
  context?: string | null;
  occurredAt?: string | null;
}

export interface ReflectResult {
  text: string;
  basedOn: ReflectCitation[];
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
}

export interface MemoryMentalModel {
  id: string;
  name: string;
  sourceQuery: string;
  content: string;
  tags: string[];
  isStale: boolean;
  lastRefreshedAt: string | null;
  createdAt: string | null;
}

export interface CreateMentalModelInput extends MemoryProviderScope {
  name: string;
  sourceQuery: string;
  tags?: string[];
  maxTokens?: number;
}

export interface MemoryEntitySummary {
  id: string;
  canonicalName: string;
  mentionCount: number;
  firstSeen: string | null;
  lastSeen: string | null;
}

export interface MemoryEntityDetail extends MemoryEntitySummary {
  observations: Array<{
    text: string;
    mentionedAt?: string | null;
  }>;
}

export interface MemoryBankDisposition {
  skepticism: number;
  literalism: number;
  empathy: number;
}

export interface MemoryDirective {
  id: string;
  name: string;
  content: string;
  priority: number;
  isActive: boolean;
  tags: string[];
  createdAt: string | null;
}

export interface MemoryBankCognitiveProfile {
  mission: string;
  background: string;
  disposition: MemoryBankDisposition;
  directives: MemoryDirective[];
  stats: {
    totalNodes: number;
    totalLinks: number;
    totalDocuments: number;
    totalObservations: number;
    pendingOperations: number;
    pendingConsolidation: number;
    lastConsolidatedAt: string | null;
    lastMemoryWriteAt: string | null;
  };
}

export interface UpdateBankProfileInput extends MemoryProviderScope {
  mission?: string;
  disposition?: MemoryBankDisposition;
}

export interface CreateDirectiveInput extends MemoryProviderScope {
  name: string;
  content: string;
  priority?: number;
  isActive?: boolean;
  tags?: string[];
}

export interface RecalledMemoryItem {
  item: MemoryItem;
  score: number;
}

export interface RecallResult {
  items: RecalledMemoryItem[];
  summary: MemorySummary | null;
}

export interface ListMemoryItemsInput extends MemoryProviderScope {
  cursor?: string | null;
  limit: number;
  query?: string;
  status?: "active" | "invalidated";
  sourceDocumentId?: string;
}

export interface GetMemoryItemInput extends MemoryProviderScope {
  itemId: string;
}

export interface GetMemoryConversationInput extends MemoryProviderScope {
  conversationId: string;
}

export interface UpdateMemoryItemInput extends MemoryProviderScope {
  item: MemoryItem;
  expectedVersion?: number;
}

export interface ChangeMemoryItemStatusInput extends MemoryProviderScope {
  itemId: string;
}

export interface DeleteConversationInput extends MemoryProviderScope {
  conversationId: string;
  idempotencyKey: string;
}

export interface DeleteProviderMemoryInput extends MemoryProviderScope {
  idempotencyKey: string;
}

export interface ProviderDeleteResult {
  deleted: boolean;
  verifiedAbsent: boolean;
}

export interface ExportProviderMemoryInput extends MemoryProviderScope {
  format: "json";
}

export interface ProviderExportResult {
  contentType: "application/json" | "application/zip";
  filename: string;
  content: string | Uint8Array;
}

export interface ProviderHealthInput {
  providerRef?: string;
}

export interface ProviderHealth {
  status: "healthy" | "degraded" | "unavailable";
  checkedAt: string;
}

export const memoryProviderErrorCodes = [
  "unavailable",
  "timeout",
  "not_found",
  "conflict",
  "invalid_request",
  "authentication",
  "internal",
] as const;

export type MemoryProviderErrorCode = (typeof memoryProviderErrorCodes)[number];

/**
 * Stable provider-boundary error. `message` must be safe for Relay logs and UI;
 * adapters keep upstream URLs, bodies, and credentials out of this object.
 */
export class MemoryProviderError extends Error {
  readonly code: MemoryProviderErrorCode;
  readonly retryable: boolean;
  readonly marksMemoryDegraded: boolean;

  constructor(input: {
    code: MemoryProviderErrorCode;
    message: string;
    retryable: boolean;
    marksMemoryDegraded?: boolean;
  }) {
    super(input.message);
    this.name = "MemoryProviderError";
    this.code = input.code;
    this.retryable = input.retryable;
    this.marksMemoryDegraded = input.marksMemoryDegraded ?? input.retryable;
  }
}

export interface MemoryProvider {
  readonly kind: string;
  readonly capabilities: MemoryProviderCapabilities;

  createMemory(input: CreateProviderMemoryInput): Promise<ProviderMemoryRef>;
  appendConversation(input: AppendConversationInput): Promise<AppendConversationResult>;
  recall(input: RecallInput): Promise<RecallResult>;

  listConversations(input: ListMemoryItemsInput): Promise<MemoryPage<MemoryConversation>>;
  getConversation(input: GetMemoryConversationInput): Promise<MemoryConversation>;
  listFacts(input: ListMemoryItemsInput): Promise<MemoryPage<MemoryFact>>;
  listExperiences(input: ListMemoryItemsInput): Promise<MemoryPage<MemoryExperience>>;
  listInsights(input: ListMemoryItemsInput): Promise<MemoryPage<MemoryInsight>>;
  getItem(input: GetMemoryItemInput): Promise<MemoryItem>;

  updateItem(input: UpdateMemoryItemInput): Promise<MemoryItem>;
  invalidateItem(input: ChangeMemoryItemStatusInput): Promise<void>;
  restoreItem(input: ChangeMemoryItemStatusInput): Promise<void>;
  deleteConversation(input: DeleteConversationInput): Promise<ProviderDeleteResult>;

  exportMemory(input: ExportProviderMemoryInput): Promise<ProviderExportResult>;
  deleteMemory(input: DeleteProviderMemoryInput): Promise<ProviderDeleteResult>;
  healthCheck(input: ProviderHealthInput): Promise<ProviderHealth>;

  retainContent?(input: RetainContentInput): Promise<RetainContentResult>;
  reflect?(input: ReflectInput): Promise<ReflectResult>;
  listMentalModels?(input: MemoryProviderScope): Promise<MemoryMentalModel[]>;
  createMentalModel?(input: CreateMentalModelInput): Promise<{ id: string; operationId?: string | null }>;
  refreshMentalModel?(input: MemoryProviderScope & { mentalModelId: string }): Promise<{ operationId?: string | null; status?: string }>;
  deleteMentalModel?(input: MemoryProviderScope & { mentalModelId: string }): Promise<void>;
  triggerConsolidation?(input: MemoryProviderScope): Promise<{ operationId?: string | null; deduplicated?: boolean }>;
  listEntities?(input: MemoryProviderScope & { limit?: number; offset?: number }): Promise<{ items: MemoryEntitySummary[]; total: number }>;
  getEntity?(input: MemoryProviderScope & { entityId: string }): Promise<MemoryEntityDetail>;
  regenerateEntity?(input: MemoryProviderScope & { entityId: string }): Promise<MemoryEntityDetail>;
  getCognitiveProfile?(input: MemoryProviderScope): Promise<MemoryBankCognitiveProfile>;
  updateCognitiveProfile?(input: UpdateBankProfileInput): Promise<MemoryBankCognitiveProfile>;
  createDirective?(input: CreateDirectiveInput): Promise<MemoryDirective>;
  deleteDirective?(input: MemoryProviderScope & { directiveId: string }): Promise<void>;
}
