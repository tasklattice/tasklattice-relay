import type {
  AccessPolicy,
  AccessPolicyVersion,
  AgentGardenEntry,
  AgentGardenSnapshot,
  AgentInstanceDetail,
  AgentInstanceLogSessionResponse,
  AgentProfile,
  AgentSkillsDiscoveryIndex,
  A2aAgentInstance,
  AssignDepartmentInferenceResourceInput,
  CostQueryParams,
  CreateAccessPolicyInput,
  CreateAgentProfileInput,
  CreateInstanceInput,
  CreateInstanceLogSessionInput,
  CreateMcpServerDefinitionInput,
  CreateModelDeploymentInput,
  CreateModelRoutingInput,
  CreateProviderConnectionInput,
  CreateSandboxPolicyInput,
  CreateSkillDefinitionInput,
  CreateVectorDatabaseDefinitionInput,
  CreateVectorFolderInput,
  DepartmentInferenceAvailability,
  DepartmentInferenceResourceAssignmentView,
  DiscoverMcpRegistryInput,
  ImportSkillsFromRegistryInput,
  InferenceGateway,
  Instance as Agent,
  InstanceCreationAccepted,
  InstanceDeletionAcceptedView,
  InstanceInteractionAccess,
  InstanceLifecycleOperation,
  InstanceRuntimeLogView,
  McpRegistryListResponse,
  McpRegistryServer,
  McpRegistryServerResponse,
  McpServerDefinition,
  MemoryActivityPage,
  MemoryBindingPage,
  MemoryBindingView,
  MemoryConversation,
  MemoryConversationDeleteResult,
  MemoryConversationRedactResult,
  MemoryCreateInput,
  MemoryDeleteResult,
  MemoryExperience,
  MemoryExperienceUpdateInput,
  MemoryExportGrantView,
  MemoryFact,
  MemoryFactUpdateInput,
  MemoryInsight,
  MemoryItem,
  MemoryItemStatus,
  MemoryOutboxPage,
  MemoryOverviewView,
  MemoryPage,
  MemoryReextractResult,
  MemoryResourceDetailView,
  MemoryResourceView,
  MemoryRuntimeType,
  MemorySettingsView,
  MemoryStatus,
  ModelCostActivityResponse,
  ModelCostBreakdownResponse,
  ModelCostDataQualityResponse,
  ModelCostGranularity,
  ModelCostInsightsResponse,
  ModelCostRankingResponse,
  ModelCostSortDirection,
  ModelCostSummaryResponse,
  ModelCostTrendGranularity,
  ModelCostTrendResponse,
  ModelDeployment,
  ModelRemovalImpact,
  ModelRouting,
  ModelRoutingAuditEvent,
  ModelRoutingConsumer,
  OnboardAgentInput,
  PlatformAuditLogListResponse,
  PlatformAuditLogQuery,
  ProjectAgentRuntimeInstance,
  ProjectOverviewRange,
  ProjectOverviewResponse,
  ProviderAccount,
  ProviderConnectionCreationResult,
  ProviderConnectionDraft,
  ProviderDiscoveryResult,
  ResourceCatalog,
  ResourceKind,
  RuntimeInventoryResponse,
  RuntimeStatus,
  SandboxAuditEvent,
  SandboxPolicy,
  SandboxPolicyCatalog,
  SelfHostedMcpLogs,
  SelfHostedMcpRuntimeStatus,
  SkillDefinition,
  TerminalSessionResponse,
  TerminalTarget,
  TraceDetail,
  TraceListResponse,
  UpdateAccessPolicyInput,
  UpdateAgentProfileInput,
  UpdateMcpServerDefinitionInput,
  UpdateModelRoutingInput,
  UpdateSkillDefinitionInput,
  UpdateVectorDatabaseDefinitionInput,
  UpdateVectorDocumentInput,
  UpdateVectorFolderInput,
  UploadSkillBundleInput,
  UpsertVectorChunksInput,
  VectorDatabaseDefinition,
  VectorDatabaseOverview,
  VectorDatabaseSearchInput,
  VectorDatabaseSearchResult,
  VectorDeletionImpact,
  VectorDocument,
  VectorDocumentChunks,
  VectorDocumentDetail,
  VectorFolder,
  VectorIngestionJob,
} from "@tali/contracts";
import { projectIdFromPathname } from "./project-storage";
import type {
  AgentTestRun,
  AgentVersion,
  ExpertAgentAvailableResource,
  ExpertAgentContractDraft,
  ExpertAgentContractDraftResult,
  ExpertAgentDefinitionInput,
  ExpertAgentDetail,
  ExpertAgentDraftTryResult,
  ExpertAgentListItem,
  ExpertAgentResourceRevision,
  ExpertAgentTryResult,
} from "@/features/expert-agents/expert-agent-types";

interface ResourceDeletionAccepted {
  kind: "resource-operation";
  operationId: string;
  statusUrl: string;
  background: true;
  accepted: true;
  id: string;
  status: "DESTROYING";
}

type ResourceDeletionResult = ResourceDeletionAccepted
  | { id: string; status: "DESTROYING"; accepted: true }
  | { message: string };

interface MemoryMentalModelView {
  id: string;
  name: string;
  sourceQuery: string;
  content: string;
  tags: string[];
  isStale: boolean;
  lastRefreshedAt: string | null;
  createdAt: string | null;
}

interface MemoryEntitySummary {
  id: string;
  canonicalName: string;
  mentionCount: number;
  firstSeen: string | null;
  lastSeen: string | null;
}

interface MemoryEntityDetail extends MemoryEntitySummary {
  observations: Array<{ text: string; mentionedAt?: string | null }>;
}

interface MemoryDirectiveView {
  id: string;
  name: string;
  content: string;
  priority: number;
  isActive: boolean;
  tags: string[];
  createdAt: string | null;
}

interface MemoryProfileView {
  mission: string;
  background: string;
  disposition: { skepticism: number; literalism: number; empathy: number };
  directives: MemoryDirectiveView[];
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

type MemoryItemListParams = {
  cursor?: string;
  limit?: number;
  query?: string;
  status?: MemoryItemStatus;
};

interface AgentSvidView {
  available: boolean;
  type: "X.509-SVID";
  spiffeId?: string;
  hint?: string;
  serialNumber?: string;
  fingerprintSha256?: string;
  validAfter?: string;
  validUntil?: string;
  caValidUntil?: string;
  jwtSupported: boolean;
  jwtAudience?: string;
  jwtIssuer?: string;
  jwtValidUntil?: string;
  error?: string;
}

interface AgentWorkloadIdentityBase {
  collectedAt: string;
  enabled: boolean;
  trustDomain: string;
  instanceId: string;
  instanceName: string;
  runtimeKind: "openshell-sandbox" | "managed-a2a";
  status: "ISSUED" | "REGISTERED" | "PENDING" | "UNAVAILABLE";
  spiffeId: string | null;
  attestationRule: string | null;
  attestationSelector: string | null;
  ttl: string;
  podName?: string;
  podUid?: string;
  podPhase?: string;
  socketMounted: boolean;
  workloadApiSocket: string;
}

interface AgentCapabilitiesMutationResponse {
  instance: Agent;
  reloadScheduled?: boolean;
  reload?: { status: string; platform?: string; skills: string[]; restarted: boolean };
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ApiError";
  }
}

export function projectScopedPath(path: string, projectId: string | null): string {
  if (!projectId) return path;
  const url = new URL(path, "http://tali.local");
  const suffix = url.pathname
    .replace(/^\/api\/v1\/projects\/[^/]+\/?/, "")
    .replace(/^\/api\/v1\/?/, "");
  return `/api/v1/projects/${encodeURIComponent(projectId)}/${suffix}${url.search}${url.hash}`;
}

async function request<T>(path: string, init?: RequestInit, preserveProject = false): Promise<T> {
  const projectId = typeof window === "undefined" ? null : projectIdFromPathname(window.location.pathname);
  const response = await fetch(preserveProject ? path : projectScopedPath(path, projectId), {
    ...init,
    headers: {
      ...(typeof FormData !== "undefined" && init?.body instanceof FormData
        ? {}
        : { "content-type": "application/json" }),
      ...init?.headers,
    },
  });
  const payload = response.status === 204
    ? undefined
    : (await response.json()) as T | { detail?: unknown };
  if (response.status === 401 && typeof window !== "undefined") {
    window.location.assign("/login");
  }
  if (!response.ok) {
    throw new ApiError(
      payload && "detail" in (payload as object) && typeof (payload as { detail?: unknown }).detail === "string"
        ? (payload as { detail: string }).detail
        : `Request failed (${response.status})`,
      response.status,
    );
  }
  if (response.status === 202 && payload && typeof payload === "object"
    && "kind" in payload && payload.kind === "resource-operation"
    && !("background" in payload && payload.background === true)) {
    const accepted = payload as { statusUrl?: string };
    if (!accepted.statusUrl?.startsWith("/api/v1/projects/")) throw new Error("Missing resource operation status URL.");
    const deadline = Date.now() + 30 * 60 * 1000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const operation = await request<{ status: string; result: T; lastError: string | null }>(accepted.statusUrl, undefined, true);
      if (operation.status === "completed") return operation.result;
      if (["failed", "cancelled"].includes(operation.status)) throw new Error(operation.lastError ?? "Resource operation was cancelled.");
    }
    throw new Error("Resource setup is still running in the background. Refresh the Project to check its state.");
  }
  return payload as T;
}

async function requestBinary(
  path: string,
  fallbackFileName: string,
): Promise<{ blob: Blob; fileName: string }> {
  const projectId = typeof window === "undefined" ? null : projectIdFromPathname(window.location.pathname);
  const response = await fetch(projectScopedPath(path, projectId));
  if (response.status === 401 && typeof window !== "undefined") {
    window.location.assign("/login");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { detail?: unknown } | null;
    throw new ApiError(
      typeof payload?.detail === "string" ? payload.detail : `Download failed (${response.status})`,
      response.status,
    );
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const fileName = disposition.match(/filename="([^"]+)"/i)?.[1] ?? fallbackFileName;
  return { blob: await response.blob(), fileName };
}

function costSearch(params: CostQueryParams, extra: Record<string, string> = {}) {
  return new URLSearchParams({
    start_time: params.startTime,
    end_time: params.endTime,
    timezone: params.timezone,
    filters: JSON.stringify(params.filters),
    ...extra,
  });
}

function buildQueryString(
  params: Record<string, string | number | readonly string[] | null | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) search.append(name, item);
    } else if (value !== undefined && value !== null && value !== "") {
      search.set(name, String(value));
    }
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

const enc = encodeURIComponent;
const auditLogSearch = (params: PlatformAuditLogQuery): string =>
  buildQueryString(params as Record<string, string | number | null | undefined>);
const memorySearch = buildQueryString;
const getData = async <T>(path: string, preserveProject = false): Promise<T> =>
  (await request<{ data: T }>(path, undefined, preserveProject)).data;

const sendJson = <T>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  headers?: HeadersInit,
  preserveProject = false,
): Promise<T> =>
  request<T>(
    path,
    {
      method,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(headers ? { headers } : {}),
    },
    preserveProject,
  );

const postJson = <T>(path: string, body: unknown = {}, headers?: HeadersInit, preserveProject = false) =>
  sendJson<T>("POST", path, body, headers, preserveProject);
const putJson = <T>(path: string, body: unknown = {}, headers?: HeadersInit, preserveProject = false) =>
  sendJson<T>("PUT", path, body, headers, preserveProject);
const patchJson = <T>(path: string, body: unknown = {}, headers?: HeadersInit, preserveProject = false) =>
  sendJson<T>("PATCH", path, body, headers, preserveProject);
const deleteJson = <T>(path: string, body?: unknown, headers?: HeadersInit, preserveProject = false) =>
  sendJson<T>("DELETE", path, body, headers, preserveProject);

function browserIdempotencyKey(prefix: string): string {
  return `${prefix}:${crypto.randomUUID()}`;
}

function inferenceResourceApi(base: string) {
  return {
    listInferenceGateways: () => getData<InferenceGateway[]>(`${base}/inference-gateways`),
    listModelRoutings: () => getData<ModelRouting[]>(`${base}/model-routings`),
    getModelRouting: (id: string) => request<ModelRouting>(`${base}/model-routings/${enc(id)}`),
    createModelRouting: (input: CreateModelRoutingInput) =>
      postJson<ModelRouting>(`${base}/model-routings`, input),
    updateModelRouting: (id: string, input: UpdateModelRoutingInput) =>
      putJson<ModelRouting>(`${base}/model-routings/${enc(id)}`, input),
    refreshModelRouting: (id: string) =>
      postJson<ModelRouting>(`${base}/model-routings/${enc(id)}/refresh`),
    deleteModelRouting: (id: string) =>
      deleteJson<{ message: string }>(`${base}/model-routings/${enc(id)}`),
    listModelRoutingConsumers: (id: string) =>
      getData<ModelRoutingConsumer[]>(`${base}/model-routings/${enc(id)}/consumers`),
    listModelRoutingAudit: (id: string) =>
      getData<ModelRoutingAuditEvent[]>(`${base}/model-routings/${enc(id)}/audit`),
    listProviderAccounts: () => getData<ProviderAccount[]>(`${base}/providers`),
    discoverProviderModels: (input: ProviderConnectionDraft) =>
      postJson<ProviderDiscoveryResult>(`${base}/providers/discover`, input),
    discoverProviderAccountModels: (id: string) =>
      postJson<ProviderDiscoveryResult>(`${base}/providers/${enc(id)}/discover`),
    registerProviderAccount: (input: CreateProviderConnectionInput) =>
      postJson<ProviderConnectionCreationResult>(`${base}/providers`, input),
    revalidateProviderAccount: (id: string) =>
      postJson<ProviderAccount>(`${base}/providers/${enc(id)}/validate`),
    deleteProviderAccount: (id: string) =>
      deleteJson<{ message: string }>(`${base}/providers/${enc(id)}`),
    listModelDeployments: () => getData<ModelDeployment[]>(`${base}/models`),
    registerModelDeployment: (input: CreateModelDeploymentInput) =>
      postJson<ModelDeployment>(`${base}/models`, input),
    deleteModelDeployment: (id: string) =>
      deleteJson<{ message: string }>(`${base}/models/${enc(id)}`),
    getModelRemovalImpact: (id: string) =>
      request<ModelRemovalImpact>(`${base}/models/${enc(id)}/removal-impact`),
  };
}

export const api = {
  ...inferenceResourceApi("/api/v1"),
  listRuntimeInventory: () => request<RuntimeInventoryResponse>("/api/v1/runtime-inventory"),
  listExpertAgents: () => getData<ExpertAgentListItem[]>("/api/v1/agents"),
  getExpertAgent: (agentId: string) => request<ExpertAgentDetail>(`/api/v1/agents/${enc(agentId)}`),
  draftExpertAgentContract: (intention: string) =>
    postJson<ExpertAgentContractDraftResult>("/api/v1/agents/contract-drafts", { intention }),
  tryExpertAgentDraft: (input: { contract: ExpertAgentContractDraft; message: string }) =>
    postJson<ExpertAgentDraftTryResult>("/api/v1/agents/draft-tries", input),
  createExpertAgent: (input: {
    slug: string;
    executionMode: "AGENTIC" | "WORKFLOW";
    definition: ExpertAgentDefinitionInput;
  }) => postJson<{ id: string; revision: number }>("/api/v1/agents", input),
  updateExpertAgent: (agentId: string, input: ExpertAgentDefinitionInput) =>
    patchJson<{ id: string; revision: number; updatedAt: string }>(`/api/v1/agents/${enc(agentId)}`, input),
  deleteExpertAgent: (agentId: string) =>
    deleteJson<{ id: string; deleted: true }>(`/api/v1/agents/${enc(agentId)}`),
  testExpertAgent: (agentId: string) =>
    postJson<AgentTestRun>(`/api/v1/agents/${enc(agentId)}/test-runs`),
  tryExpertAgent: (agentId: string, message: string) =>
    postJson<ExpertAgentTryResult>(`/api/v1/agents/${enc(agentId)}/tries`, { message }),
  publishExpertAgent: (agentId: string, input: { expectedRevision: number; publicationNotes?: string | null }) =>
    postJson<AgentVersion>(`/api/v1/agents/${enc(agentId)}/publications`, input),
  getExpertAgentResourceRevisions: (agentId: string) =>
    getData<ExpertAgentResourceRevision[]>(`/api/v1/agents/${enc(agentId)}/resource-revisions`),
  listExpertAgentAvailableResources: (agentId: string) =>
    getData<ExpertAgentAvailableResource[]>(`/api/v1/agents/${enc(agentId)}/available-resources`),
  getProjectOverview: (range: ProjectOverviewRange, timezone: string) =>
    request<ProjectOverviewResponse>(`/api/v1/overview?${new URLSearchParams({ range, timezone })}`),
  listTraces: () => request<TraceListResponse>("/api/v1/traces"),
  getTrace: (traceId: string) => request<TraceDetail>(`/api/v1/traces/${enc(traceId)}`),
  listAuditLogs: (params: PlatformAuditLogQuery = {}) =>
    request<PlatformAuditLogListResponse>(`/api/v1/audit-logs${auditLogSearch(params)}`),
  listSandboxAuditLogs: (instanceId?: string) =>
    request<{
      data: Array<SandboxAuditEvent & {
        instanceId: string;
        instanceName: string;
        sandboxName: string;
        agentPlatform: Agent["agentPlatform"];
      }>;
      sandboxes: Array<{
        id: string;
        name: string;
        sandboxName: string;
        status: Agent["status"];
        agentPlatform: Agent["agentPlatform"];
        eventCount: number;
        error?: string;
      }>;
    }>(`/api/v1/audit-logs/sandbox${instanceId ? `?instanceId=${enc(instanceId)}` : ""}`),
  exportAuditLogs: (params: Omit<PlatformAuditLogQuery, "cursor" | "limit"> = {}) =>
    requestBinary(`/api/v1/audit-logs/export${auditLogSearch(params)}`, "audit-logs.csv"),
  listAccessPolicies: () => getData<AccessPolicy[]>("/api/v1/access-policies"),
  getAccessPolicy: (id: string) => request<AccessPolicy>(`/api/v1/access-policies/${enc(id)}`),
  createAccessPolicy: (input: CreateAccessPolicyInput) =>
    postJson<AccessPolicy>("/api/v1/access-policies", input),
  updateAccessPolicy: (id: string, input: UpdateAccessPolicyInput) =>
    putJson<AccessPolicy>(`/api/v1/access-policies/${enc(id)}`, input),
  deleteAccessPolicy: (id: string) => deleteJson<void>(`/api/v1/access-policies/${enc(id)}`),
  listAccessPolicyVersions: (id: string) =>
    getData<AccessPolicyVersion[]>(`/api/v1/access-policies/${enc(id)}/versions`),
  getResourceCatalog: () => request<ResourceCatalog>("/api/v1/catalog"),
  getAgentGarden: () => request<AgentGardenSnapshot>("/api/v1/agent-garden"),
  onboardGardenAgent: (input: OnboardAgentInput) =>
    postJson<AgentGardenEntry>("/api/v1/agent-garden/onboard", input),
  discoverGardenAgent: (id: string) =>
    postJson<AgentGardenEntry>(`/api/v1/agent-garden/agents/${enc(id)}/discover`),
  instantiateGardenAgent: (id: string, input?: { versionId?: string; name?: string }) =>
    postJson<A2aAgentInstance | ProjectAgentRuntimeInstance>(
      `/api/v1/agent-garden/agents/${enc(id)}/instances`,
      {
        ...(input?.versionId ? { versionId: input.versionId } : {}),
        ...(input?.name ? { name: input.name } : {}),
      },
    ),
  removeGardenInstance: (id: string) =>
    deleteJson<ResourceDeletionResult>(`/api/v1/agent-garden/instances/${enc(id)}`),
  removeGardenAgent: (id: string) =>
    deleteJson<ResourceDeletionResult>(`/api/v1/agent-garden/agents/${enc(id)}`),
  getSkillDiscoveryIndex: () =>
    request<AgentSkillsDiscoveryIndex>("/api/v1/skills/.well-known/agent-skills/index.json"),
  uploadSkillBundle: (input: UploadSkillBundleInput) =>
    postJson<SkillDefinition>("/api/v1/skills/upload", input),
  importSkillsFromRegistry: (input: ImportSkillsFromRegistryInput) =>
    postJson<{
      registryUrl: string;
      imported: SkillDefinition[];
      skipped: Array<{ name: string; reason: string }>;
    }>("/api/v1/skills/import", input),
  createSkill: (input: CreateSkillDefinitionInput) =>
    postJson<SkillDefinition>("/api/v1/catalog/skills", input),
  updateSkill: (id: string, input: UpdateSkillDefinitionInput) =>
    putJson<SkillDefinition>(`/api/v1/catalog/skills/${enc(id)}`, input),
  verifySkillArtifact: (id: string) =>
    postJson<SkillDefinition>(`/api/v1/catalog/skills/${enc(id)}/verify`),
  downloadSkillArtifact: (id: string, version?: string) =>
    requestBinary(
      version
        ? `/api/v1/skills/${enc(id)}/versions/${enc(version)}/artifact`
        : `/api/v1/catalog/skills/${enc(id)}/archive`,
      `${id}${version ? `-${version}` : ""}.tar.gz`,
    ),
  createMcpServer: (input: CreateMcpServerDefinitionInput) =>
    postJson<McpServerDefinition>("/api/v1/catalog/mcp-servers", input),
  updateMcpServer: (id: string, input: UpdateMcpServerDefinitionInput) =>
    putJson<McpServerDefinition>(`/api/v1/catalog/mcp-servers/${enc(id)}`, input),
  discoverMcpServer: (id: string) =>
    postJson<McpServerDefinition>(`/api/v1/catalog/mcp-servers/${enc(id)}/discover`),
  getSelfHostedMcpRuntime: (id: string) =>
    request<SelfHostedMcpRuntimeStatus>(`/api/v1/catalog/mcp-servers/${enc(id)}/runtime`),
  getSelfHostedMcpLogs: (id: string, opts?: { tailLines?: number; previous?: boolean }) =>
    request<SelfHostedMcpLogs>(
      `/api/v1/catalog/mcp-servers/${enc(id)}/logs${buildQueryString({
        tailLines: opts?.tailLines,
        previous: opts?.previous ? "true" : undefined,
      })}`,
    ),
  restartSelfHostedMcp: (id: string) =>
    postJson<McpServerDefinition>(`/api/v1/catalog/mcp-servers/${enc(id)}/restart`),
  redeploySelfHostedMcp: (id: string) =>
    postJson<McpServerDefinition>(`/api/v1/catalog/mcp-servers/${enc(id)}/redeploy`),
  listMcpRegistryServers: (search?: string) =>
    request<McpRegistryListResponse>(
      `/api/v1/mcp-registry/v0.1/servers${search?.trim() ? `?search=${enc(search.trim())}` : ""}`,
    ),
  discoverExternalMcpRegistry: (input: DiscoverMcpRegistryInput) =>
    postJson<McpRegistryListResponse>("/api/v1/mcp-registry/discover", input),
  publishMcpRegistryServer: (manifest: McpRegistryServer) =>
    postJson<McpRegistryServerResponse>("/api/v1/mcp-registry/v0.1/publish", manifest),
  listProfiles: () => getData<AgentProfile[]>("/api/v1/profiles"),
  createProfile: (input: CreateAgentProfileInput) => postJson<AgentProfile>("/api/v1/profiles", input),
  updateProfile: (profileId: string, input: UpdateAgentProfileInput) =>
    putJson<AgentProfile>(`/api/v1/profiles/${enc(profileId)}`, input),
  deleteProfile: (profileId: string) => deleteJson<{ message: string }>(`/api/v1/profiles/${enc(profileId)}`),
  createVectorDatabase: (input: CreateVectorDatabaseDefinitionInput) =>
    postJson<VectorDatabaseDefinition>("/api/v1/catalog/vector-databases", input),
  updateVectorDatabase: (id: string, input: UpdateVectorDatabaseDefinitionInput) =>
    putJson<VectorDatabaseDefinition>(`/api/v1/catalog/vector-databases/${enc(id)}`, input),
  getVectorDatabase: (id: string) =>
    request<VectorDatabaseOverview>(`/api/v1/catalog/vector-databases/${enc(id)}`),
  upsertVectorChunks: (id: string, input: UpsertVectorChunksInput) =>
    putJson<{ upserted: number }>(`/api/v1/catalog/vector-databases/${enc(id)}/chunks`, input),
  queueVectorDocument: (id: string, file: File, folderId: string | null) => {
    const body = new FormData();
    body.set("file", file);
    body.set("folderId", folderId ?? "");
    return request<{ document: VectorDocument; job: VectorIngestionJob }>(
      `/api/v1/catalog/vector-databases/${enc(id)}/documents`,
      { method: "POST", body },
    );
  },
  getVectorDocument: (id: string, documentId: string) =>
    request<VectorDocumentDetail>(`/api/v1/catalog/vector-databases/${enc(id)}/documents/${enc(documentId)}`),
  getVectorDocumentChunks: (id: string, documentId: string) =>
    request<VectorDocumentChunks>(`/api/v1/catalog/vector-databases/${enc(id)}/documents/${enc(documentId)}/chunks`),
  deleteVectorDocument: (id: string, documentId: string) =>
    deleteJson<{ message: string }>(`/api/v1/catalog/vector-databases/${enc(id)}/documents/${enc(documentId)}`),
  updateVectorDocument: (id: string, documentId: string, input: UpdateVectorDocumentInput) =>
    patchJson<VectorDocument>(`/api/v1/catalog/vector-databases/${enc(id)}/documents/${enc(documentId)}`, input),
  createVectorFolder: (id: string, input: CreateVectorFolderInput) =>
    postJson<VectorFolder>(`/api/v1/catalog/vector-databases/${enc(id)}/folders`, input),
  updateVectorFolder: (id: string, folderId: string, input: UpdateVectorFolderInput) =>
    patchJson<VectorFolder>(`/api/v1/catalog/vector-databases/${enc(id)}/folders/${enc(folderId)}`, input),
  deleteVectorFolder: (id: string, folderId: string) =>
    deleteJson<VectorDeletionImpact>(`/api/v1/catalog/vector-databases/${enc(id)}/folders/${enc(folderId)}`),
  searchVectorDatabase: (id: string, input: VectorDatabaseSearchInput) =>
    postJson<VectorDatabaseSearchResult>(`/api/v1/catalog/vector-databases/${enc(id)}/search`, input),
  deleteVectorChunk: (id: string, chunkId: string) =>
    deleteJson<{ message: string }>(`/api/v1/catalog/vector-databases/${enc(id)}/chunks/${enc(chunkId)}`),
  deleteResource: (kind: ResourceKind, id: string) =>
    deleteJson<{ message: string }>(`/api/v1/catalog/${kind}/${enc(id)}`),
  listInheritableModels: () =>
    request<Pick<DepartmentInferenceAvailability, "departmentId" | "departmentName" | "models">>(
      "/api/v1/models/inheritable",
    ),
  inheritDepartmentModel: (id: string) => postJson<ModelDeployment>(`/api/v1/models/${enc(id)}/inherit`),
  removeDepartmentModelInheritance: (id: string) =>
    deleteJson<{ message: string }>(`/api/v1/models/${enc(id)}/inherit`),
  listInheritableRoutings: () =>
    request<Pick<DepartmentInferenceAvailability, "departmentId" | "departmentName" | "routings">>(
      "/api/v1/model-routings/inheritable",
    ),
  inheritDepartmentRouting: (id: string) =>
    postJson<ModelRouting>(`/api/v1/model-routings/${enc(id)}/inherit`),
  removeDepartmentRoutingInheritance: (id: string) =>
    deleteJson<{ message: string }>(`/api/v1/model-routings/${enc(id)}/inherit`),
  getCostSummary: (params: CostQueryParams) =>
    request<ModelCostSummaryResponse>(`/api/v1/costs/summary?${costSearch(params)}`),
  getCostActivity: (params: CostQueryParams, granularity: ModelCostGranularity = "daily") =>
    request<ModelCostActivityResponse>(
      `/api/v1/costs/activity?${costSearch(params, { group_by: params.groupBy, granularity })}`,
    ),
  getCostInsights: (params: CostQueryParams) =>
    request<ModelCostInsightsResponse>(`/api/v1/costs/insights?${costSearch(params)}`),
  getCostRanking: (params: CostQueryParams, limit = 5) =>
    request<ModelCostRankingResponse>(
      `/api/v1/costs/ranking?${costSearch(params, { group_by: params.groupBy, limit: String(limit) })}`,
    ),
  getCostTrend: (params: CostQueryParams, granularity: ModelCostTrendGranularity = "day", topN = 5) =>
    request<ModelCostTrendResponse>(
      `/api/v1/costs/trend?${costSearch(params, { group_by: params.groupBy, granularity, top_n: String(topN) })}`,
    ),
  getCostBreakdown: (
    params: CostQueryParams,
    controls: {
      page?: number;
      pageSize?: number;
      sort?: string;
      direction?: ModelCostSortDirection;
      search?: string;
    } = {},
  ) =>
    request<ModelCostBreakdownResponse>(`/api/v1/costs/breakdown?${costSearch(params, {
      group_by: params.groupBy,
      page: String(controls.page ?? 1),
      page_size: String(controls.pageSize ?? 200),
      sort: controls.sort ?? "spend_usd",
      direction: controls.direction ?? "desc",
      search: controls.search ?? "",
    })}`),
  getCostDataQuality: (params: CostQueryParams) =>
    request<ModelCostDataQualityResponse>(`/api/v1/costs/data-quality?${costSearch(params)}`),
  listRuntimePolicies: async (): Promise<SandboxPolicyCatalog> => {
    const response = await request<{ defaultPolicyId: string; templatePolicyYaml: string; data: SandboxPolicy[] }>("/api/v1/runtime-policies");
    return {
      defaultPolicyId: response.defaultPolicyId,
      templatePolicyYaml: response.templatePolicyYaml,
      policies: response.data,
    };
  },
  createRuntimePolicy: (input: CreateSandboxPolicyInput) =>
    postJson<SandboxPolicy>("/api/v1/runtime-policies", input),
  updateRuntimePolicy: (id: string, input: CreateSandboxPolicyInput) =>
    putJson<SandboxPolicy>(`/api/v1/runtime-policies/${enc(id)}`, input),
  deleteRuntimePolicy: (id: string) =>
    deleteJson<{ message: string }>(`/api/v1/runtime-policies/${enc(id)}`),
  listMemories: (params: {
    cursor?: string;
    limit?: number;
    query?: string;
    statuses?: readonly MemoryStatus[];
  } = {}) =>
    request<MemoryPage<MemoryResourceView>>(
      `/api/v1/memories${memorySearch({
        cursor: params.cursor,
        limit: params.limit,
        query: params.query,
        status: params.statuses,
      })}`,
    ),
  createMemory: (input: MemoryCreateInput) =>
    postJson<MemoryResourceDetailView>("/api/v1/memories", input, {
      "idempotency-key": browserIdempotencyKey("create-memory"),
    }),
  getMemory: (memoryId: string) => request<MemoryResourceDetailView>(`/api/v1/memories/${enc(memoryId)}`),
  renameMemory: (memoryId: string, displayName: string) =>
    patchJson<MemoryResourceDetailView>(`/api/v1/memories/${enc(memoryId)}`, { displayName }),
  deleteMemory: (memoryId: string, confirmation: string) =>
    deleteJson<MemoryDeleteResult>(`/api/v1/memories/${enc(memoryId)}`, { confirmation }),
  getMemoryOverview: (memoryId: string) =>
    request<
      MemoryOverviewView & {
        mentalModels?: MemoryMentalModelView[];
        entities?: MemoryEntitySummary[];
        entitiesTotal?: number;
        profile?: MemoryProfileView | null;
      }
    >(`/api/v1/memories/${enc(memoryId)}/overview`),
  retainMemoryContent: (
    memoryId: string,
    input: { content: string; context?: string; tags?: string[]; timestamp?: string; async?: boolean },
  ) =>
    postJson<{ success: boolean; itemsCount: number; async: boolean; operationId?: string | null }>(
      `/api/v1/memories/${enc(memoryId)}/retain`,
      input,
    ),
  recallMemory: (
    memoryId: string,
    input: {
      query: string;
      maxItems?: number;
      budget?: "low" | "mid" | "high";
      types?: Array<"fact" | "experience" | "insight">;
    },
  ) =>
    postJson<{
      items: Array<{ item: MemoryFact | MemoryExperience | MemoryInsight; score: number }>;
      summary: unknown;
    }>(`/api/v1/memories/${enc(memoryId)}/recall`, input),
  reflectMemory: (
    memoryId: string,
    input: { query: string; budget?: "low" | "mid" | "high"; context?: string; maxTokens?: number },
  ) =>
    postJson<{
      text: string;
      basedOn: Array<{
        id: string;
        kind: "fact" | "experience" | "insight" | "mental_model" | "directive";
        text: string;
        context?: string | null;
        occurredAt?: string | null;
      }>;
      usage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number };
    }>(`/api/v1/memories/${enc(memoryId)}/reflect`, input),
  listMemoryMentalModels: (memoryId: string) =>
    request<{ items: MemoryMentalModelView[] }>(`/api/v1/memories/${enc(memoryId)}/mental-models`),
  createMemoryMentalModel: (
    memoryId: string,
    input: { name: string; sourceQuery: string; tags?: string[]; maxTokens?: number },
  ) =>
    postJson<{ id: string; operationId?: string | null }>(`/api/v1/memories/${enc(memoryId)}/mental-models`, input),
  refreshMemoryMentalModel: (memoryId: string, mentalModelId: string) =>
    request<{ operationId?: string | null; status?: string }>(
      `/api/v1/memories/${enc(memoryId)}/mental-models/${enc(mentalModelId)}/refresh`,
      { method: "POST" },
    ),
  deleteMemoryMentalModel: (memoryId: string, mentalModelId: string) =>
    deleteJson<{ deleted: boolean }>(`/api/v1/memories/${enc(memoryId)}/mental-models/${enc(mentalModelId)}`),
  consolidateMemory: (memoryId: string) =>
    request<{ operationId?: string | null; deduplicated?: boolean }>(
      `/api/v1/memories/${enc(memoryId)}/consolidate`,
      { method: "POST" },
    ),
  listMemoryEntities: (memoryId: string, params: { limit?: number; offset?: number } = {}) =>
    request<{ items: MemoryEntitySummary[]; total: number }>(
      `/api/v1/memories/${enc(memoryId)}/entities${memorySearch(params)}`,
    ),
  getMemoryEntity: (memoryId: string, entityId: string) =>
    request<MemoryEntityDetail>(`/api/v1/memories/${enc(memoryId)}/entities/${enc(entityId)}`),
  regenerateMemoryEntity: (memoryId: string, entityId: string) =>
    request<MemoryEntityDetail>(
      `/api/v1/memories/${enc(memoryId)}/entities/${enc(entityId)}/regenerate`,
      { method: "POST" },
    ),
  getMemoryProfile: (memoryId: string) =>
    request<MemoryProfileView>(`/api/v1/memories/${enc(memoryId)}/profile`),
  updateMemoryProfile: (
    memoryId: string,
    input: { mission?: string; disposition?: { skepticism: number; literalism: number; empathy: number } },
  ) => putJson<MemoryProfileView>(`/api/v1/memories/${enc(memoryId)}/profile`, input),
  createMemoryDirective: (
    memoryId: string,
    input: { name: string; content: string; priority?: number; isActive?: boolean; tags?: string[] },
  ) => postJson<MemoryDirectiveView>(`/api/v1/memories/${enc(memoryId)}/directives`, input),
  deleteMemoryDirective: (memoryId: string, directiveId: string) =>
    deleteJson<{ deleted: boolean }>(`/api/v1/memories/${enc(memoryId)}/directives/${enc(directiveId)}`),
  getMemorySettings: (memoryId: string) =>
    request<MemorySettingsView>(`/api/v1/memories/${enc(memoryId)}/settings`),
  listMemoryActivity: (memoryId: string) =>
    request<MemoryActivityPage>(`/api/v1/memories/${enc(memoryId)}/activity`),
  listMemoryBindings: (memoryId: string) =>
    request<MemoryBindingPage>(`/api/v1/memories/${enc(memoryId)}/bindings`),
  bindMemory: (memoryId: string, input: { instanceId: string; runtimeType: MemoryRuntimeType }) =>
    postJson<MemoryBindingView>(`/api/v1/memories/${enc(memoryId)}/bindings`, input, {
      "idempotency-key": browserIdempotencyKey("bind-memory"),
    }),
  unbindMemory: (memoryId: string, bindingId: string) =>
    deleteJson<MemoryResourceDetailView>(`/api/v1/memories/${enc(memoryId)}/bindings/${enc(bindingId)}`),
  listMemoryConversations: (
    memoryId: string,
    params: { cursor?: string; from?: string; limit?: number; query?: string; to?: string } = {},
  ) =>
    request<MemoryPage<MemoryConversation>>(
      `/api/v1/memories/${enc(memoryId)}/conversations${memorySearch(params)}`,
    ),
  getMemoryConversation: (memoryId: string, conversationId: string) =>
    request<MemoryConversation>(`/api/v1/memories/${enc(memoryId)}/conversations/${enc(conversationId)}`),
  deleteMemoryConversation: (memoryId: string, conversationId: string) =>
    deleteJson<MemoryConversationDeleteResult>(
      `/api/v1/memories/${enc(memoryId)}/conversations/${enc(conversationId)}`,
      { idempotencyKey: browserIdempotencyKey("delete-conversation") },
    ),
  reextractMemoryConversation: (memoryId: string, conversationId: string) =>
    postJson<MemoryReextractResult>(
      `/api/v1/memories/${enc(memoryId)}/conversations/${enc(conversationId)}/reextract`,
      { idempotencyKey: browserIdempotencyKey("reextract-conversation") },
    ),
  redactMemoryConversation: (
    memoryId: string,
    conversationId: string,
    messageIds: string[],
    replacement = "[Redacted]",
  ) =>
    postJson<MemoryConversationRedactResult>(
      `/api/v1/memories/${enc(memoryId)}/conversations/${enc(conversationId)}/redact`,
      { idempotencyKey: browserIdempotencyKey("redact-conversation"), messageIds, replacement },
    ),
  listMemoryFacts: (memoryId: string, params: MemoryItemListParams = {}) =>
    request<MemoryPage<MemoryFact>>(`/api/v1/memories/${enc(memoryId)}/facts${memorySearch(params)}`),
  updateMemoryFact: (memoryId: string, itemId: string, input: MemoryFactUpdateInput) =>
    patchJson<MemoryFact>(`/api/v1/memories/${enc(memoryId)}/facts/${enc(itemId)}`, input),
  listMemoryExperiences: (memoryId: string, params: MemoryItemListParams = {}) =>
    request<MemoryPage<MemoryExperience>>(
      `/api/v1/memories/${enc(memoryId)}/experiences${memorySearch(params)}`,
    ),
  updateMemoryExperience: (memoryId: string, itemId: string, input: MemoryExperienceUpdateInput) =>
    patchJson<MemoryExperience>(`/api/v1/memories/${enc(memoryId)}/experiences/${enc(itemId)}`, input),
  listMemoryInsights: (memoryId: string, params: MemoryItemListParams = {}) =>
    request<MemoryPage<MemoryInsight>>(`/api/v1/memories/${enc(memoryId)}/insights${memorySearch(params)}`),
  getMemoryItem: (memoryId: string, itemId: string) =>
    request<MemoryItem>(`/api/v1/memories/${enc(memoryId)}/items/${enc(itemId)}`),
  setMemoryItemStatus: (memoryId: string, itemId: string, action: "invalidate" | "restore") =>
    postJson<MemoryItem>(`/api/v1/memories/${enc(memoryId)}/items/${enc(itemId)}/${action}`),
  listMemoryOutbox: (memoryId: string, params: { cursor?: string; limit?: number; statuses?: readonly string[] } = {}) =>
    request<MemoryOutboxPage>(
      `/api/v1/memories/${enc(memoryId)}/outbox${memorySearch({
        cursor: params.cursor,
        limit: params.limit,
        status: params.statuses,
      })}`,
    ),
  replayMemoryOutbox: (memoryId: string, outboxId: string) =>
    postJson<void>(`/api/v1/memories/${enc(memoryId)}/outbox/${enc(outboxId)}/replay`),
  retryMemory: (memoryId: string) =>
    postJson<MemoryResourceDetailView>(`/api/v1/memories/${enc(memoryId)}/retry`),
  authorizeMemoryExport: (memoryId: string) =>
    postJson<MemoryExportGrantView>(`/api/v1/memories/${enc(memoryId)}/exports`, { format: "json" }),
  downloadMemoryExport: (downloadUrl: string, fallbackFileName: string) =>
    requestBinary(downloadUrl, fallbackFileName),
  listInstances: () => getData<Agent[]>("/api/v1/instances"),
  getInstance: (id: string) => request<AgentInstanceDetail>(`/api/v1/instances/${enc(id)}`),
  getInstanceInteraction: (id: string) =>
    request<InstanceInteractionAccess>(`/api/v1/instances/${enc(id)}/interaction`),
  getInstanceLogs: (id: string) =>
    request<InstanceRuntimeLogView>(`/api/v1/instances/${enc(id)}/logs`),
  getInstanceAudit: (id: string) => getData<SandboxAuditEvent[]>(`/api/v1/instances/${enc(id)}/audit`),
  getRuntimeStatus: () => request<RuntimeStatus>("/api/v1/runtime"),
  getTerminalTargets: (id: string) =>
    getData<TerminalTarget[]>(`/api/v1/instances/${enc(id)}/terminal-targets`),
  createInstance: (input: CreateInstanceInput) =>
    postJson<InstanceCreationAccepted>("/api/v1/instances", input),
  getInstanceLifecycleOperation: (instanceId: string, operationId: string) =>
    request<InstanceLifecycleOperation>(
      `/api/v1/instances/${enc(instanceId)}/operations/${enc(operationId)}`,
    ),
  deleteInstance: (id: string) => deleteJson<InstanceDeletionAcceptedView>(`/api/v1/instances/${enc(id)}`),
  updateAgentAccessPolicies: (id: string, accessPolicyIds: string[]) =>
    putJson<Agent>(`/api/v1/instances/${enc(id)}/access-policies`, { accessPolicyIds }),
  getAgentResources: (id: string) =>
    request<{
      collectedAt: string;
      runtime: {
        type: string;
        sandboxName: string;
        namespace: string;
        podPhase?: string;
        podIP?: string;
        nodeName?: string;
        restartCount?: number;
        startedAt?: string;
      };
      cpu: { usedMillicores: number | null; requestMillicores: number | null; limitMillicores: number | null; usagePercent: number | null };
      memory: { usedBytes: number | null; requestBytes: number | null; limitBytes: number | null; usagePercent: number | null };
      storage: {
        attached: boolean;
        isCodingAgent: boolean;
        claimName?: string;
        mountPath?: string;
        storageClass?: string;
        accessMode?: string;
        phase?: string;
        usedBytes: number | null;
        capacityBytes: number | null;
        usagePercent: number | null;
      };
    }>(`/api/v1/instances/${enc(id)}/resources`),
  getAgentIdentity: (id: string) =>
    request<AgentWorkloadIdentityBase & { svid: AgentSvidView | null }>(
      `/api/v1/instances/${enc(id)}/identity`,
    ),
  getProjectWorkloadIdentity: () =>
    request<{
      collectedAt: string;
      enabled: boolean;
      trustDomain: string;
      jwtIssuer?: string;
      trustBundlePem?: string | null;
      spireNamespace: string;
      csiDriverRegistered: boolean;
      podInjectorReady: boolean;
      components: Array<{ name: string; role: string; ready: boolean; readyCount: number; totalCount: number }>;
      attestationRules: Array<{
        name: string;
        className: string;
        hint?: string;
        ttl: string;
        template: string;
        selectorSummary: string;
        fallback: boolean;
        podsSelected: number;
        entriesToSet: number;
        entryFailures: number;
      }>;
      identities: Array<AgentWorkloadIdentityBase & { svid: null }>;
    }>("/api/v1/workload-identity"),
  updateAgentCapabilities: (
    id: string,
    input: {
      skillIds?: string[];
      mcpServerIds?: string[];
      knowledgeSourceIds?: string[];
      durableMemoryId?: string | null;
    },
  ) => putJson<AgentCapabilitiesMutationResponse>(`/api/v1/instances/${enc(id)}/capabilities`, input),
  updateAgentSkills: (id: string, skillIds: string[]) =>
    putJson<AgentCapabilitiesMutationResponse>(`/api/v1/instances/${enc(id)}/skills`, { skillIds }),
  reloadAgentSkills: (id: string) =>
    request<AgentCapabilitiesMutationResponse>(`/api/v1/instances/${enc(id)}/reload-skills`, {
      method: "POST",
    }),
  createTerminalSession: (id: string, targetId: string) =>
    postJson<TerminalSessionResponse>(`/api/v1/instances/${enc(id)}/terminal-sessions`, { targetId }),
  createInstanceLogSession: (id: string, input: CreateInstanceLogSessionInput) =>
    postJson<AgentInstanceLogSessionResponse>(`/api/v1/instances/${enc(id)}/log-sessions`, input),
};

export function departmentInferenceApi(departmentId: string) {
  const base = `/api/v1/departments/${enc(departmentId)}`;
  return {
    ...inferenceResourceApi(base),
    listModelAssignments: (id: string) =>
      request<DepartmentInferenceResourceAssignmentView>(`${base}/models/${enc(id)}/assignments`),
    assignModel: (id: string, input: AssignDepartmentInferenceResourceInput) =>
      postJson<DepartmentInferenceResourceAssignmentView>(`${base}/models/${enc(id)}/assignments`, input),
    removeModelAssignment: (id: string, projectId: string) =>
      deleteJson<{ message: string }>(`${base}/models/${enc(id)}/assignments/${enc(projectId)}`),
    listRoutingAssignments: (id: string) =>
      request<DepartmentInferenceResourceAssignmentView>(`${base}/model-routings/${enc(id)}/assignments`),
    assignRouting: (id: string, input: AssignDepartmentInferenceResourceInput) =>
      postJson<DepartmentInferenceResourceAssignmentView>(`${base}/model-routings/${enc(id)}/assignments`, input),
    removeRoutingAssignment: (id: string, projectId: string) =>
      deleteJson<{ message: string }>(`${base}/model-routings/${enc(id)}/assignments/${enc(projectId)}`),
  };
}
