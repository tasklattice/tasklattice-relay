import type {
  AccessPolicy,
  AssignDepartmentInferenceResourceInput,
  AccessPolicyVersion,
  Instance as Agent,
  AgentInstanceDetail,
  AgentInstanceLogSessionResponse,
  CreateInstanceLogSessionInput,
  InstanceInteractionAccess,
  InstanceRuntimeLogView,
  InstanceCreationAccepted,
  InstanceLifecycleOperation,
  AgentGardenEntry,
  AgentGardenSnapshot,
  AgentProfile,
  A2aAgentInstance,
  CreateAgentProfileInput,
  UpdateAgentProfileInput,
  ProjectAgentRuntimeInstance,
  CreateVectorDatabaseDefinitionInput,
  CreateVectorFolderInput,
  DepartmentInferenceAvailability,
  DepartmentInferenceResourceAssignmentView,
  CreateAccessPolicyInput,
  CreateInstanceInput,
  CostQueryParams,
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
  CreateMcpServerDefinitionInput,
  DiscoverMcpRegistryInput,
  McpRegistryListResponse,
  McpRegistryServer,
  McpRegistryServerResponse,
  CreateModelDeploymentInput,
  CreateProviderConnectionInput,
  CreateSandboxPolicyInput,
  AgentSkillsDiscoveryIndex,
  CreateSkillDefinitionInput,
  ImportSkillsFromRegistryInput,
  UploadSkillBundleInput,
  ResourceCatalog,
  ResourceKind,
  VectorDatabaseDefinition,
  VectorDatabaseOverview,
  VectorDatabaseSearchInput,
  VectorDatabaseSearchResult,
  VectorDocumentChunks,
  VectorDocumentDetail,
  VectorDocument,
  VectorFolder,
  VectorDeletionImpact,
  VectorIngestionJob,
  InferenceGateway,
  InstanceDeletionAcceptedView,
  ModelRouting,
  ModelRoutingAuditEvent,
  ModelRoutingConsumer,
  CreateModelRoutingInput,
  UpdateModelRoutingInput,
  McpServerDefinition,
  ModelDeployment,
  ModelRemovalImpact,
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
  OnboardAgentInput,
  ProviderAccount,
  ProviderConnectionCreationResult,
  ProviderConnectionDraft,
  ProviderDiscoveryResult,
  PlatformAuditLogListResponse,
  PlatformAuditLogQuery,
  ProjectOverviewRange,
  ProjectOverviewResponse,
  RuntimeStatus,
  RuntimeInventoryResponse,
  SandboxPolicy,
  SandboxPolicyCatalog,
  SandboxAuditEvent,
  TerminalSessionResponse,
  TerminalTarget,
  TraceDetail,
  TraceListResponse,
  SkillDefinition,
  UpdateVectorDatabaseDefinitionInput,
  UpdateVectorDocumentInput,
  UpdateVectorFolderInput,
  UpdateAccessPolicyInput,
  UpdateMcpServerDefinitionInput,
  UpdateSkillDefinitionInput,
  UpsertVectorChunksInput,
} from "@tali/contracts";
import { projectIdFromPathname } from "./project-storage";
import type {
  AgentTestRun,
  AgentVersion,
  ExpertAgentContractDraft,
  ExpertAgentContractDraftResult,
  ExpertAgentDraftTryResult,
  ExpertAgentDetail,
  ExpertAgentAvailableResource,
  ExpertAgentListItem,
  ExpertAgentResourceRevision,
  ExpertAgentTryResult,
  ExpertAgentDefinitionInput,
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
  const projectId =
    typeof window === "undefined"
      ? null
      : projectIdFromPathname(window.location.pathname);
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
  if (!response.ok)
    throw new ApiError(
      payload && "detail" in (payload as object) && typeof (payload as { detail?: unknown }).detail === "string"
        ? (payload as { detail: string }).detail
        : `Request failed (${response.status})`,
      response.status,
    );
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
  const projectId =
    typeof window === "undefined"
      ? null
      : projectIdFromPathname(window.location.pathname);
  const response = await fetch(projectScopedPath(path, projectId));
  if (response.status === 401 && typeof window !== "undefined") {
    window.location.assign("/login");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { detail?: unknown } | null;
    throw new ApiError(
      typeof payload?.detail === "string"
        ? payload.detail
        : `Download failed (${response.status})`,
      response.status,
    );
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const fileName =
    disposition.match(/filename="([^"]+)"/i)?.[1]
    ?? fallbackFileName;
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

const auditLogSearch = (params: PlatformAuditLogQuery): string =>
  buildQueryString(params as Record<string, string | number | null | undefined>);

const memorySearch = buildQueryString;

const getData = async <T>(path: string, preserveProject = false): Promise<T> =>
  (await request<{ data: T }>(path, undefined, preserveProject)).data;

const sendJson = <T>(
  method: "POST" | "PUT" | "PATCH",
  path: string,
  body?: unknown,
  headers?: HeadersInit,
  preserveProject = false,
): Promise<T> =>
  request<T>(
    path,
    {
      method,
      body: JSON.stringify(body ?? {}),
      ...(headers ? { headers } : {}),
    },
    preserveProject,
  );

const postJson = <T>(path: string, body?: unknown, headers?: HeadersInit, preserveProject = false) =>
  sendJson<T>("POST", path, body, headers, preserveProject);

const putJson = <T>(path: string, body?: unknown, headers?: HeadersInit, preserveProject = false) =>
  sendJson<T>("PUT", path, body, headers, preserveProject);

const patchJson = <T>(path: string, body?: unknown, headers?: HeadersInit, preserveProject = false) =>
  sendJson<T>("PATCH", path, body, headers, preserveProject);

const deleteJson = <T>(path: string, headers?: HeadersInit, preserveProject = false) =>
  request<T>(path, { method: "DELETE", ...(headers ? { headers } : {}) }, preserveProject);

function browserIdempotencyKey(prefix: string): string {
  return `${prefix}:${crypto.randomUUID()}`;
}

export const api = {
  listRuntimeInventory: () =>
    request<RuntimeInventoryResponse>("/api/v1/runtime-inventory"),
  listExpertAgents: () => getData<ExpertAgentListItem[]>("/api/v1/agents"),
  getExpertAgent: (agentId: string) =>
    request<ExpertAgentDetail>(`/api/v1/agents/${encodeURIComponent(agentId)}`),
  draftExpertAgentContract: (intention: string) =>
    postJson<ExpertAgentContractDraftResult>("/api/v1/agents/contract-drafts", { intention }),
  tryExpertAgentDraft: (input: {
    contract: ExpertAgentContractDraft;
    message: string;
  }) => postJson<ExpertAgentDraftTryResult>("/api/v1/agents/draft-tries", input),
  createExpertAgent: (input: {
    slug: string;
    executionMode: "AGENTIC" | "WORKFLOW";
    definition: ExpertAgentDefinitionInput;
  }) => postJson<{ id: string; revision: number }>("/api/v1/agents", input),
  updateExpertAgent: (agentId: string, input: ExpertAgentDefinitionInput) =>
    request<{ id: string; revision: number; updatedAt: string }>(
      `/api/v1/agents/${encodeURIComponent(agentId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
    ),
  deleteExpertAgent: (agentId: string) =>
    request<{ id: string; deleted: true }>(
      `/api/v1/agents/${encodeURIComponent(agentId)}`,
      { method: "DELETE" },
    ),
  testExpertAgent: (agentId: string) =>
    request<AgentTestRun>(
      `/api/v1/agents/${encodeURIComponent(agentId)}/test-runs`,
      { method: "POST", body: "{}" },
    ),
  tryExpertAgent: (agentId: string, message: string) =>
    request<ExpertAgentTryResult>(
      `/api/v1/agents/${encodeURIComponent(agentId)}/tries`,
      { method: "POST", body: JSON.stringify({ message }) },
    ),
  publishExpertAgent: (agentId: string, input: {
    expectedRevision: number;
    publicationNotes?: string | null;
  }) => postJson<AgentVersion>(`/api/v1/agents/${encodeURIComponent(agentId)}/publications`, input),
  getExpertAgentResourceRevisions: async (agentId: string) =>
    (await request<{ data: ExpertAgentResourceRevision[] }>(
      `/api/v1/agents/${encodeURIComponent(agentId)}/resource-revisions`,
    )).data,
  listExpertAgentAvailableResources: async (agentId: string) =>
    (await request<{ data: ExpertAgentAvailableResource[] }>(
      `/api/v1/agents/${encodeURIComponent(agentId)}/available-resources`,
    )).data,
  getProjectOverview: (range: ProjectOverviewRange, timezone: string) =>
    request<ProjectOverviewResponse>(
      `/api/v1/overview?${new URLSearchParams({ range, timezone })}`,
    ),
  listTraces: () => request<TraceListResponse>("/api/v1/traces"),
  getTrace: (traceId: string) =>
    request<TraceDetail>(`/api/v1/traces/${encodeURIComponent(traceId)}`),
  listAuditLogs: (params: PlatformAuditLogQuery = {}) =>
    request<PlatformAuditLogListResponse>(
      `/api/v1/audit-logs${auditLogSearch(params)}`,
    ),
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
    }>(
      `/api/v1/audit-logs/sandbox${instanceId ? `?instanceId=${encodeURIComponent(instanceId)}` : ""}`,
    ),
  exportAuditLogs: (
    params: Omit<PlatformAuditLogQuery, "cursor" | "limit"> = {},
  ) =>
    requestBinary(
      `/api/v1/audit-logs/export${auditLogSearch(params)}`,
      "audit-logs.csv",
    ),
  listAccessPolicies: () => getData<AccessPolicy[]>("/api/v1/access-policies"),
  getAccessPolicy: (id: string) =>
    request<AccessPolicy>(`/api/v1/access-policies/${encodeURIComponent(id)}`),
  createAccessPolicy: (input: CreateAccessPolicyInput) =>
    postJson<AccessPolicy>("/api/v1/access-policies", input),
  updateAccessPolicy: (id: string, input: UpdateAccessPolicyInput) =>
    putJson<AccessPolicy>(`/api/v1/access-policies/${encodeURIComponent(id)}`, input),
  deleteAccessPolicy: (id: string) =>
    deleteJson<void>(`/api/v1/access-policies/${encodeURIComponent(id)}`),
  listAccessPolicyVersions: async (id: string) =>
    (await request<{ data: AccessPolicyVersion[] }>(
      `/api/v1/access-policies/${encodeURIComponent(id)}/versions`,
    )).data,
  listInferenceGateways: () => getData<InferenceGateway[]>("/api/v1/inference-gateways"),
  listModelRoutings: () => getData<ModelRouting[]>("/api/v1/model-routings"),
  getModelRouting: (id: string) =>
    request<ModelRouting>(`/api/v1/model-routings/${encodeURIComponent(id)}`),
  createModelRouting: (input: CreateModelRoutingInput) =>
    postJson<ModelRouting>("/api/v1/model-routings", input),
  updateModelRouting: (id: string, input: UpdateModelRoutingInput) =>
    putJson<ModelRouting>(`/api/v1/model-routings/${encodeURIComponent(id)}`, input),
  refreshModelRouting: (id: string) =>
    postJson<ModelRouting>(`/api/v1/model-routings/${encodeURIComponent(id)}/refresh`),
  deleteModelRouting: (id: string) =>
    deleteJson<{ message: string }>(`/api/v1/model-routings/${encodeURIComponent(id)}`),
  listModelRoutingConsumers: async (id: string) =>
    (await request<{ data: ModelRoutingConsumer[] }>(`/api/v1/model-routings/${encodeURIComponent(id)}/consumers`)).data,
  listModelRoutingAudit: async (id: string) =>
    (await request<{ data: ModelRoutingAuditEvent[] }>(`/api/v1/model-routings/${encodeURIComponent(id)}/audit`)).data,
  getResourceCatalog: () => request<ResourceCatalog>("/api/v1/catalog"),
  getAgentGarden: () =>
    request<AgentGardenSnapshot>("/api/v1/agent-garden"),
  onboardGardenAgent: (input: OnboardAgentInput) =>
    postJson<AgentGardenEntry>("/api/v1/agent-garden/onboard", input),
  discoverGardenAgent: (id: string) =>
    request<AgentGardenEntry>(
      `/api/v1/agent-garden/agents/${encodeURIComponent(id)}/discover`,
      {
        method: "POST",
        body: "{}",
      },
    ),
  instantiateGardenAgent: (
    id: string,
    input?: { versionId?: string; name?: string },
  ) =>
    request<A2aAgentInstance | ProjectAgentRuntimeInstance>(
      `/api/v1/agent-garden/agents/${encodeURIComponent(id)}/instances`,
      {
        method: "POST",
        body: JSON.stringify({
          ...(input?.versionId ? { versionId: input.versionId } : {}),
          ...(input?.name ? { name: input.name } : {}),
        }),
      },
    ),
  removeGardenInstance: (id: string) =>
    request<ResourceDeletionResult>(
      `/api/v1/agent-garden/instances/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  removeGardenAgent: (id: string) =>
    request<ResourceDeletionResult>(
      `/api/v1/agent-garden/agents/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  getSkillDiscoveryIndex: () =>
    request<AgentSkillsDiscoveryIndex>("/api/v1/skills/.well-known/agent-skills/index.json"),
  uploadSkillBundle: (input: UploadSkillBundleInput) =>
    postJson<SkillDefinition>("/api/v1/skills/upload", input),
  importSkillsFromRegistry: (input: ImportSkillsFromRegistryInput) =>
    request<{
      registryUrl: string;
      imported: SkillDefinition[];
      skipped: Array<{ name: string; reason: string }>;
    }>("/api/v1/skills/import", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  createSkill: (input: CreateSkillDefinitionInput) =>
    postJson<SkillDefinition>("/api/v1/catalog/skills", input),
  updateSkill: (id: string, input: UpdateSkillDefinitionInput) =>
    putJson<SkillDefinition>(`/api/v1/catalog/skills/${encodeURIComponent(id)}`, input),
  verifySkillArtifact: (id: string) =>
    request<SkillDefinition>(
      `/api/v1/catalog/skills/${encodeURIComponent(id)}/verify`,
      {
        method: "POST",
        body: "{}",
      },
    ),
  downloadSkillArtifact: (id: string, version?: string) =>
    requestBinary(
      version
        ? `/api/v1/skills/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}/artifact`
        : `/api/v1/catalog/skills/${encodeURIComponent(id)}/archive`,
      `${id}${version ? `-${version}` : ""}.tar.gz`,
    ),
  createMcpServer: (input: CreateMcpServerDefinitionInput) =>
    postJson<McpServerDefinition>("/api/v1/catalog/mcp-servers", input),
  updateMcpServer: (id: string, input: UpdateMcpServerDefinitionInput) =>
    putJson<McpServerDefinition>(`/api/v1/catalog/mcp-servers/${encodeURIComponent(id)}`, input),
  discoverMcpServer: (id: string) =>
    postJson<McpServerDefinition>(`/api/v1/catalog/mcp-servers/${encodeURIComponent(id)}/discover`),
  listMcpRegistryServers: (search?: string) => {
    const query = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : "";
    return request<McpRegistryListResponse>(`/api/v1/mcp-registry/v0.1/servers${query}`);
  },
  discoverExternalMcpRegistry: (input: DiscoverMcpRegistryInput) =>
    postJson<McpRegistryListResponse>("/api/v1/mcp-registry/discover", input),
  publishMcpRegistryServer: (manifest: McpRegistryServer) =>
    postJson<McpRegistryServerResponse>("/api/v1/mcp-registry/v0.1/publish", manifest),
  listProfiles: () => getData<AgentProfile[]>("/api/v1/profiles"),
  createProfile: (input: CreateAgentProfileInput) =>
    postJson<AgentProfile>("/api/v1/profiles", input),
  updateProfile: (profileId: string, input: UpdateAgentProfileInput) =>
    putJson<AgentProfile>(`/api/v1/profiles/${encodeURIComponent(profileId)}`, input),
  deleteProfile: (profileId: string) =>
    deleteJson<{ message: string }>(`/api/v1/profiles/${encodeURIComponent(profileId)}`),
  createVectorDatabase: (input: CreateVectorDatabaseDefinitionInput) =>
    postJson<VectorDatabaseDefinition>("/api/v1/catalog/vector-databases", input),
  updateVectorDatabase: (id: string, input: UpdateVectorDatabaseDefinitionInput) =>
    putJson<VectorDatabaseDefinition>(`/api/v1/catalog/vector-databases/${encodeURIComponent(id)}`, input),
  getVectorDatabase: (id: string) =>
    request<VectorDatabaseOverview>(`/api/v1/catalog/vector-databases/${encodeURIComponent(id)}`),
  upsertVectorChunks: (id: string, input: UpsertVectorChunksInput) =>
    request<{ upserted: number }>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/chunks`,
      { method: "PUT", body: JSON.stringify(input) },
    ),
  queueVectorDocument: (id: string, file: File, folderId: string | null) => {
    const body = new FormData();
    body.set("file", file);
    body.set("folderId", folderId ?? "");
    return request<{ document: VectorDocument; job: VectorIngestionJob }>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/documents`,
      { method: "POST", body },
    );
  },
  getVectorDocument: (id: string, documentId: string) =>
    request<VectorDocumentDetail>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}`,
    ),
  getVectorDocumentChunks: (id: string, documentId: string) =>
    request<VectorDocumentChunks>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}/chunks`,
    ),
  deleteVectorDocument: (id: string, documentId: string) =>
    request<{ message: string }>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}`,
      { method: "DELETE" },
    ),
  updateVectorDocument: (id: string, documentId: string, input: UpdateVectorDocumentInput) =>
    request<VectorDocument>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
    ),
  createVectorFolder: (id: string, input: CreateVectorFolderInput) =>
    request<VectorFolder>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/folders`,
      { method: "POST", body: JSON.stringify(input) },
    ),
  updateVectorFolder: (id: string, folderId: string, input: UpdateVectorFolderInput) =>
    request<VectorFolder>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/folders/${encodeURIComponent(folderId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
    ),
  deleteVectorFolder: (id: string, folderId: string) =>
    request<VectorDeletionImpact>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/folders/${encodeURIComponent(folderId)}`,
      { method: "DELETE" },
    ),
  searchVectorDatabase: (id: string, input: VectorDatabaseSearchInput) =>
    request<VectorDatabaseSearchResult>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/search`,
      { method: "POST", body: JSON.stringify(input) },
    ),
  deleteVectorChunk: (id: string, chunkId: string) =>
    request<{ message: string }>(
      `/api/v1/catalog/vector-databases/${encodeURIComponent(id)}/chunks/${encodeURIComponent(chunkId)}`,
      { method: "DELETE" },
    ),
  deleteResource: (kind: ResourceKind, id: string) =>
    deleteJson<{ message: string }>(`/api/v1/catalog/${kind}/${encodeURIComponent(id)}`),
  listProviderAccounts: () => getData<ProviderAccount[]>("/api/v1/providers"),
  discoverProviderModels: (input: ProviderConnectionDraft) =>
    postJson<ProviderDiscoveryResult>("/api/v1/providers/discover", input),
  discoverProviderAccountModels: (id: string) =>
    request<ProviderDiscoveryResult>(
      `/api/v1/providers/${encodeURIComponent(id)}/discover`,
      {
        method: "POST",
        body: "{}",
      },
    ),
  registerProviderAccount: (input: CreateProviderConnectionInput) =>
    postJson<ProviderConnectionCreationResult>("/api/v1/providers", input),
  revalidateProviderAccount: (id: string) =>
    postJson<ProviderAccount>(`/api/v1/providers/${id}/validate`),
  deleteProviderAccount: (id: string) =>
    deleteJson<{ message: string }>(`/api/v1/providers/${id}`),
  listModelDeployments: () => getData<ModelDeployment[]>("/api/v1/models"),
  registerModelDeployment: (input: CreateModelDeploymentInput) =>
    postJson<ModelDeployment>("/api/v1/models", input),
  deleteModelDeployment: (id: string) =>
    deleteJson<{ message: string }>(`/api/v1/models/${encodeURIComponent(id)}`),
  getModelRemovalImpact: (id: string) =>
    request<ModelRemovalImpact>(
      `/api/v1/models/${encodeURIComponent(id)}/removal-impact`,
    ),
  listInheritableModels: () =>
    request<Pick<DepartmentInferenceAvailability, "departmentId" | "departmentName" | "models">>(
      "/api/v1/models/inheritable",
    ),
  inheritDepartmentModel: (id: string) =>
    postJson<ModelDeployment>(`/api/v1/models/${encodeURIComponent(id)}/inherit`),
  removeDepartmentModelInheritance: (id: string) =>
    deleteJson<{ message: string }>(`/api/v1/models/${encodeURIComponent(id)}/inherit`),
  listInheritableRoutings: () =>
    request<Pick<DepartmentInferenceAvailability, "departmentId" | "departmentName" | "routings">>(
      "/api/v1/model-routings/inheritable",
    ),
  inheritDepartmentRouting: (id: string) =>
    postJson<ModelRouting>(`/api/v1/model-routings/${encodeURIComponent(id)}/inherit`),
  removeDepartmentRoutingInheritance: (id: string) =>
    deleteJson<{ message: string }>(`/api/v1/model-routings/${encodeURIComponent(id)}/inherit`),
  getCostSummary: (params: CostQueryParams) =>
    request<ModelCostSummaryResponse>(`/api/v1/costs/summary?${costSearch(params)}`),
  getCostActivity: (params: CostQueryParams, granularity: ModelCostGranularity = "daily") =>
    request<ModelCostActivityResponse>(`/api/v1/costs/activity?${costSearch(params, {
      group_by: params.groupBy,
      granularity,
    })}`),
  getCostInsights: (params: CostQueryParams) =>
    request<ModelCostInsightsResponse>(`/api/v1/costs/insights?${costSearch(params)}`),
  getCostRanking: (params: CostQueryParams, limit = 5) =>
    request<ModelCostRankingResponse>(`/api/v1/costs/ranking?${costSearch(params, {
      group_by: params.groupBy,
      limit: String(limit),
    })}`),
  getCostTrend: (
    params: CostQueryParams,
    granularity: ModelCostTrendGranularity = "day",
    topN = 5,
  ) =>
    request<ModelCostTrendResponse>(`/api/v1/costs/trend?${costSearch(params, {
      group_by: params.groupBy,
      granularity,
      top_n: String(topN),
    })}`),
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
    putJson<SandboxPolicy>(`/api/v1/runtime-policies/${encodeURIComponent(id)}`, input),
  deleteRuntimePolicy: (id: string) =>
    deleteJson<{ message: string }>(`/api/v1/runtime-policies/${encodeURIComponent(id)}`),
  listMemories: (params: {
    cursor?: string;
    limit?: number;
    query?: string;
    statuses?: readonly MemoryStatus[];
  } = {}) => request<MemoryPage<MemoryResourceView>>(
    `/api/v1/memories${memorySearch({
      cursor: params.cursor,
      limit: params.limit,
      query: params.query,
      status: params.statuses,
    })}`,
  ),
  createMemory: (input: MemoryCreateInput) =>
    request<MemoryResourceDetailView>("/api/v1/memories", {
      method: "POST",
      headers: { "idempotency-key": browserIdempotencyKey("create-memory") },
      body: JSON.stringify(input),
    }),
  getMemory: (memoryId: string) =>
    request<MemoryResourceDetailView>(`/api/v1/memories/${encodeURIComponent(memoryId)}`),
  renameMemory: (memoryId: string, displayName: string) =>
    patchJson<MemoryResourceDetailView>(`/api/v1/memories/${encodeURIComponent(memoryId)}`, { displayName }),
  deleteMemory: (memoryId: string, confirmation: string) =>
    request<MemoryDeleteResult>(`/api/v1/memories/${encodeURIComponent(memoryId)}`, {
      method: "DELETE",
      body: JSON.stringify({ confirmation }),
    }),
  getMemoryOverview: (memoryId: string) =>
    request<
      MemoryOverviewView & {
        mentalModels?: Array<{
          id: string;
          name: string;
          sourceQuery: string;
          content: string;
          tags: string[];
          isStale: boolean;
          lastRefreshedAt: string | null;
          createdAt: string | null;
        }>;
        entities?: Array<{
          id: string;
          canonicalName: string;
          mentionCount: number;
          firstSeen: string | null;
          lastSeen: string | null;
        }>;
        entitiesTotal?: number;
        profile?: {
          mission: string;
          background: string;
          disposition: { skepticism: number; literalism: number; empathy: number };
          directives: Array<{
            id: string;
            name: string;
            content: string;
            priority: number;
            isActive: boolean;
            tags: string[];
            createdAt: string | null;
          }>;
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
        } | null;
      }
    >(`/api/v1/memories/${encodeURIComponent(memoryId)}/overview`),
  retainMemoryContent: (
    memoryId: string,
    input: {
      content: string;
      context?: string;
      tags?: string[];
      timestamp?: string;
      async?: boolean;
    },
  ) =>
    postJson<{
      success: boolean;
      itemsCount: number;
      async: boolean;
      operationId?: string | null;
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/retain`, input),
  recallMemory: (
    memoryId: string,
    input: {
      query: string;
      maxItems?: number;
      budget?: "low" | "mid" | "high";
      types?: Array<"fact" | "experience" | "insight">;
    },
  ) =>
    request<{
      items: Array<{
        item: MemoryFact | MemoryExperience | MemoryInsight;
        score: number;
      }>;
      summary: unknown;
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/recall`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  reflectMemory: (
    memoryId: string,
    input: {
      query: string;
      budget?: "low" | "mid" | "high";
      context?: string;
      maxTokens?: number;
    },
  ) =>
    request<{
      text: string;
      basedOn: Array<{
        id: string;
        kind: "fact" | "experience" | "insight" | "mental_model" | "directive";
        text: string;
        context?: string | null;
        occurredAt?: string | null;
      }>;
      usage?: {
        inputTokens?: number;
        outputTokens?: number;
        totalTokens?: number;
      };
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/reflect`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  listMemoryMentalModels: (memoryId: string) =>
    request<{
      items: Array<{
        id: string;
        name: string;
        sourceQuery: string;
        content: string;
        tags: string[];
        isStale: boolean;
        lastRefreshedAt: string | null;
        createdAt: string | null;
      }>;
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/mental-models`),
  createMemoryMentalModel: (
    memoryId: string,
    input: { name: string; sourceQuery: string; tags?: string[]; maxTokens?: number },
  ) =>
    request<{ id: string; operationId?: string | null }>(
      `/api/v1/memories/${encodeURIComponent(memoryId)}/mental-models`,
      { method: "POST", body: JSON.stringify(input) },
    ),
  refreshMemoryMentalModel: (memoryId: string, mentalModelId: string) =>
    request<{ operationId?: string | null; status?: string }>(
      `/api/v1/memories/${encodeURIComponent(memoryId)}/mental-models/${encodeURIComponent(mentalModelId)}/refresh`,
      { method: "POST" },
    ),
  deleteMemoryMentalModel: (memoryId: string, mentalModelId: string) =>
    request<{ deleted: boolean }>(
      `/api/v1/memories/${encodeURIComponent(memoryId)}/mental-models/${encodeURIComponent(mentalModelId)}`,
      { method: "DELETE" },
    ),
  consolidateMemory: (memoryId: string) =>
    request<{ operationId?: string | null; deduplicated?: boolean }>(
      `/api/v1/memories/${encodeURIComponent(memoryId)}/consolidate`,
      { method: "POST" },
    ),
  listMemoryEntities: (memoryId: string, params: { limit?: number; offset?: number } = {}) =>
    request<{
      items: Array<{
        id: string;
        canonicalName: string;
        mentionCount: number;
        firstSeen: string | null;
        lastSeen: string | null;
      }>;
      total: number;
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/entities${memorySearch(params)}`),
  getMemoryEntity: (memoryId: string, entityId: string) =>
    request<{
      id: string;
      canonicalName: string;
      mentionCount: number;
      firstSeen: string | null;
      lastSeen: string | null;
      observations: Array<{ text: string; mentionedAt?: string | null }>;
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/entities/${encodeURIComponent(entityId)}`),
  regenerateMemoryEntity: (memoryId: string, entityId: string) =>
    request<{
      id: string;
      canonicalName: string;
      mentionCount: number;
      firstSeen: string | null;
      lastSeen: string | null;
      observations: Array<{ text: string; mentionedAt?: string | null }>;
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/entities/${encodeURIComponent(entityId)}/regenerate`, {
      method: "POST",
    }),
  getMemoryProfile: (memoryId: string) =>
    request<{
      mission: string;
      background: string;
      disposition: { skepticism: number; literalism: number; empathy: number };
      directives: Array<{
        id: string;
        name: string;
        content: string;
        priority: number;
        isActive: boolean;
        tags: string[];
        createdAt: string | null;
      }>;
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
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/profile`),
  updateMemoryProfile: (
    memoryId: string,
    input: {
      mission?: string;
      disposition?: { skepticism: number; literalism: number; empathy: number };
    },
  ) =>
    request<{
      mission: string;
      background: string;
      disposition: { skepticism: number; literalism: number; empathy: number };
      directives: Array<{
        id: string;
        name: string;
        content: string;
        priority: number;
        isActive: boolean;
        tags: string[];
        createdAt: string | null;
      }>;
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
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/profile`, {
      method: "PUT",
      body: JSON.stringify(input),
    }),
  createMemoryDirective: (
    memoryId: string,
    input: { name: string; content: string; priority?: number; isActive?: boolean; tags?: string[] },
  ) =>
    postJson<{
      id: string;
      name: string;
      content: string;
      priority: number;
      isActive: boolean;
      tags: string[];
      createdAt: string | null;
    }>(`/api/v1/memories/${encodeURIComponent(memoryId)}/directives`, input),
  deleteMemoryDirective: (memoryId: string, directiveId: string) =>
    request<{ deleted: boolean }>(
      `/api/v1/memories/${encodeURIComponent(memoryId)}/directives/${encodeURIComponent(directiveId)}`,
      { method: "DELETE" },
    ),
  getMemorySettings: (memoryId: string) =>
    request<MemorySettingsView>(`/api/v1/memories/${encodeURIComponent(memoryId)}/settings`),
  listMemoryActivity: (memoryId: string) =>
    request<MemoryActivityPage>(`/api/v1/memories/${encodeURIComponent(memoryId)}/activity`),
  listMemoryBindings: (memoryId: string) =>
    request<MemoryBindingPage>(`/api/v1/memories/${encodeURIComponent(memoryId)}/bindings`),
  bindMemory: (memoryId: string, input: { instanceId: string; runtimeType: MemoryRuntimeType }) =>
    request<MemoryBindingView>(`/api/v1/memories/${encodeURIComponent(memoryId)}/bindings`, {
      method: "POST",
      headers: { "idempotency-key": browserIdempotencyKey("bind-memory") },
      body: JSON.stringify(input),
    }),
  unbindMemory: (memoryId: string, bindingId: string) =>
    deleteJson<MemoryResourceDetailView>(`/api/v1/memories/${encodeURIComponent(memoryId)}/bindings/${encodeURIComponent(bindingId)}`),
  listMemoryConversations: (memoryId: string, params: {
    cursor?: string;
    from?: string;
    limit?: number;
    query?: string;
    to?: string;
  } = {}) => request<MemoryPage<MemoryConversation>>(
    `/api/v1/memories/${encodeURIComponent(memoryId)}/conversations${memorySearch(params)}`,
  ),
  getMemoryConversation: (memoryId: string, conversationId: string) =>
    request<MemoryConversation>(`/api/v1/memories/${encodeURIComponent(memoryId)}/conversations/${encodeURIComponent(conversationId)}`),
  deleteMemoryConversation: (memoryId: string, conversationId: string) =>
    request<MemoryConversationDeleteResult>(`/api/v1/memories/${encodeURIComponent(memoryId)}/conversations/${encodeURIComponent(conversationId)}`, {
      method: "DELETE",
      body: JSON.stringify({ idempotencyKey: browserIdempotencyKey("delete-conversation") }),
    }),
  reextractMemoryConversation: (memoryId: string, conversationId: string) =>
    postJson<MemoryReextractResult>(`/api/v1/memories/${encodeURIComponent(memoryId)}/conversations/${encodeURIComponent(conversationId)}/reextract`, { idempotencyKey: browserIdempotencyKey("reextract-conversation"),
    }),
  redactMemoryConversation: (
    memoryId: string,
    conversationId: string,
    messageIds: string[],
    replacement = "[Redacted]",
  ) => request<MemoryConversationRedactResult>(
    `/api/v1/memories/${encodeURIComponent(memoryId)}/conversations/${encodeURIComponent(conversationId)}/redact`,
    {
      method: "POST",
      body: JSON.stringify({
        idempotencyKey: browserIdempotencyKey("redact-conversation"),
        messageIds,
        replacement,
      }),
    },
  ),
  listMemoryFacts: (memoryId: string, params: {
    cursor?: string;
    limit?: number;
    query?: string;
    status?: MemoryItemStatus;
  } = {}) => request<MemoryPage<MemoryFact>>(
    `/api/v1/memories/${encodeURIComponent(memoryId)}/facts${memorySearch(params)}`,
  ),
  updateMemoryFact: (memoryId: string, itemId: string, input: MemoryFactUpdateInput) =>
    patchJson<MemoryFact>(`/api/v1/memories/${encodeURIComponent(memoryId)}/facts/${encodeURIComponent(itemId)}`, input),
  listMemoryExperiences: (memoryId: string, params: {
    cursor?: string;
    limit?: number;
    query?: string;
    status?: MemoryItemStatus;
  } = {}) => request<MemoryPage<MemoryExperience>>(
    `/api/v1/memories/${encodeURIComponent(memoryId)}/experiences${memorySearch(params)}`,
  ),
  updateMemoryExperience: (memoryId: string, itemId: string, input: MemoryExperienceUpdateInput) =>
    patchJson<MemoryExperience>(`/api/v1/memories/${encodeURIComponent(memoryId)}/experiences/${encodeURIComponent(itemId)}`, input),
  listMemoryInsights: (memoryId: string, params: {
    cursor?: string;
    limit?: number;
    query?: string;
    status?: MemoryItemStatus;
  } = {}) => request<MemoryPage<MemoryInsight>>(
    `/api/v1/memories/${encodeURIComponent(memoryId)}/insights${memorySearch(params)}`,
  ),
  getMemoryItem: (memoryId: string, itemId: string) =>
    request<MemoryItem>(`/api/v1/memories/${encodeURIComponent(memoryId)}/items/${encodeURIComponent(itemId)}`),
  setMemoryItemStatus: (memoryId: string, itemId: string, action: "invalidate" | "restore") =>
    postJson<MemoryItem>(`/api/v1/memories/${encodeURIComponent(memoryId)}/items/${encodeURIComponent(itemId)}/${action}`),
  listMemoryOutbox: (memoryId: string, params: { cursor?: string; limit?: number; statuses?: readonly string[] } = {}) =>
    request<MemoryOutboxPage>(`/api/v1/memories/${encodeURIComponent(memoryId)}/outbox${memorySearch({
      cursor: params.cursor,
      limit: params.limit,
      status: params.statuses,
    })}`),
  replayMemoryOutbox: (memoryId: string, outboxId: string) =>
    postJson<void>(`/api/v1/memories/${encodeURIComponent(memoryId)}/outbox/${encodeURIComponent(outboxId)}/replay`),
  retryMemory: (memoryId: string) =>
    postJson<MemoryResourceDetailView>(`/api/v1/memories/${encodeURIComponent(memoryId)}/retry`),
  authorizeMemoryExport: (memoryId: string) =>
    postJson<MemoryExportGrantView>(`/api/v1/memories/${encodeURIComponent(memoryId)}/exports`, { format: "json" }),
  downloadMemoryExport: (downloadUrl: string, fallbackFileName: string) =>
    requestBinary(downloadUrl, fallbackFileName),
  listInstances: () => getData<Agent[]>("/api/v1/instances"),
  getInstance: (id: string) =>
    request<AgentInstanceDetail>(`/api/v1/instances/${id}`),
  getInstanceInteraction: (id: string) =>
    request<InstanceInteractionAccess>(
      `/api/v1/instances/${encodeURIComponent(id)}/interaction`,
    ),
  getInstanceLogs: (id: string) =>
    request<InstanceRuntimeLogView>(
      `/api/v1/instances/${encodeURIComponent(id)}/logs`,
    ),
  getInstanceAudit: async (id: string) =>
    (
      await request<{ data: SandboxAuditEvent[] }>(
        `/api/v1/instances/${id}/audit`,
      )
    ).data,
  getRuntimeStatus: () => request<RuntimeStatus>("/api/v1/runtime"),
  getTerminalTargets: async (id: string) =>
    (
      await request<{ data: TerminalTarget[] }>(
        `/api/v1/instances/${id}/terminal-targets`,
      )
    ).data,
  createInstance: (input: CreateInstanceInput) =>
    postJson<InstanceCreationAccepted>("/api/v1/instances", input),
  getInstanceLifecycleOperation: (instanceId: string, operationId: string) =>
    request<InstanceLifecycleOperation>(
      `/api/v1/instances/${encodeURIComponent(instanceId)}/operations/${encodeURIComponent(operationId)}`,
    ),
  deleteInstance: (id: string) =>
    deleteJson<InstanceDeletionAcceptedView>(`/api/v1/instances/${id}`),
  updateAgentAccessPolicies: (id: string, accessPolicyIds: string[]) =>
    putJson<Agent>(`/api/v1/instances/${encodeURIComponent(id)}/access-policies`, { accessPolicyIds }),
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
      cpu: {
        usedMillicores: number | null;
        requestMillicores: number | null;
        limitMillicores: number | null;
        usagePercent: number | null;
      };
      memory: {
        usedBytes: number | null;
        requestBytes: number | null;
        limitBytes: number | null;
        usagePercent: number | null;
      };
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
    }>(`/api/v1/instances/${encodeURIComponent(id)}/resources`),
  getAgentIdentity: (id: string) =>
    request<{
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
      svid: {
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
      } | null;
    }>(`/api/v1/instances/${encodeURIComponent(id)}/identity`),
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
      components: Array<{
        name: string;
        role: string;
        ready: boolean;
        readyCount: number;
        totalCount: number;
      }>;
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
      identities: Array<{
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
        svid: null;
      }>;
    }>("/api/v1/workload-identity"),
  updateAgentCapabilities: (
    id: string,
    input: {
      skillIds?: string[];
      mcpServerIds?: string[];
      knowledgeSourceIds?: string[];
      durableMemoryId?: string | null;
    },
  ) =>
    putJson<{
      instance: Agent;
      reloadScheduled?: boolean;
      reload?: { status: string; platform?: string; skills: string[]; restarted: boolean };
    }>(`/api/v1/instances/${encodeURIComponent(id)}/capabilities`, input),
  updateAgentSkills: (id: string, skillIds: string[]) =>
    putJson<{
      instance: Agent;
      reload?: { status: string; platform?: string; skills: string[]; restarted: boolean };
    }>(`/api/v1/instances/${encodeURIComponent(id)}/skills`, { skillIds }),
  reloadAgentSkills: (id: string) =>
    request<{
      instance: Agent;
      reloadScheduled?: boolean;
      reload?: { status: string; platform?: string; skills: string[]; restarted: boolean };
    }>(`/api/v1/instances/${encodeURIComponent(id)}/reload-skills`, {
      method: "POST",
    }),
  createTerminalSession: (id: string, targetId: string) =>
    request<TerminalSessionResponse>(
      `/api/v1/instances/${id}/terminal-sessions`,
      { method: "POST", body: JSON.stringify({ targetId }) },
    ),
  createInstanceLogSession: (
    id: string,
    input: CreateInstanceLogSessionInput,
  ) =>
    request<AgentInstanceLogSessionResponse>(
      `/api/v1/instances/${encodeURIComponent(id)}/log-sessions`,
      { method: "POST", body: JSON.stringify(input) },
    ),
};

export function departmentInferenceApi(departmentId: string) {
  const base = `/api/v1/departments/${encodeURIComponent(departmentId)}`;
  return {
    listInferenceGateways: () => getData<InferenceGateway[]>(`${base}/inference-gateways`),
    listModelRoutings: () => getData<ModelRouting[]>(`${base}/model-routings`),
    getModelRouting: (id: string) =>
      request<ModelRouting>(`${base}/model-routings/${encodeURIComponent(id)}`),
    createModelRouting: (input: CreateModelRoutingInput) =>
      postJson<ModelRouting>(`${base}/model-routings`, input),
    updateModelRouting: (id: string, input: UpdateModelRoutingInput) =>
      putJson<ModelRouting>(`${base}/model-routings/${encodeURIComponent(id)}`, input),
    refreshModelRouting: (id: string) =>
      postJson<ModelRouting>(`${base}/model-routings/${encodeURIComponent(id)}/refresh`),
    deleteModelRouting: (id: string) =>
      deleteJson<{ message: string }>(`${base}/model-routings/${encodeURIComponent(id)}`),
    listModelRoutingConsumers: async (id: string) =>
      (await request<{ data: ModelRoutingConsumer[] }>(`${base}/model-routings/${encodeURIComponent(id)}/consumers`)).data,
    listModelRoutingAudit: async (id: string) =>
      (await request<{ data: ModelRoutingAuditEvent[] }>(`${base}/model-routings/${encodeURIComponent(id)}/audit`)).data,
    listProviderAccounts: () => getData<ProviderAccount[]>(`${base}/providers`),
    discoverProviderModels: (input: ProviderConnectionDraft) =>
      postJson<ProviderDiscoveryResult>(`${base}/providers/discover`, input),
    discoverProviderAccountModels: (id: string) =>
      postJson<ProviderDiscoveryResult>(`${base}/providers/${encodeURIComponent(id)}/discover`),
    registerProviderAccount: (input: CreateProviderConnectionInput) =>
      postJson<ProviderConnectionCreationResult>(`${base}/providers`, input),
    revalidateProviderAccount: (id: string) =>
      postJson<ProviderAccount>(`${base}/providers/${encodeURIComponent(id)}/validate`),
    deleteProviderAccount: (id: string) =>
      deleteJson<{ message: string }>(`${base}/providers/${encodeURIComponent(id)}`),
    listModelDeployments: () => getData<ModelDeployment[]>(`${base}/models`),
    registerModelDeployment: (input: CreateModelDeploymentInput) =>
      postJson<ModelDeployment>(`${base}/models`, input),
    deleteModelDeployment: (id: string) =>
      deleteJson<{ message: string }>(`${base}/models/${encodeURIComponent(id)}`),
    getModelRemovalImpact: (id: string) =>
      request<ModelRemovalImpact>(
        `${base}/models/${encodeURIComponent(id)}/removal-impact`,
      ),
    listModelAssignments: (id: string) =>
      request<DepartmentInferenceResourceAssignmentView>(
        `${base}/models/${encodeURIComponent(id)}/assignments`,
      ),
    assignModel: (id: string, input: AssignDepartmentInferenceResourceInput) =>
      request<DepartmentInferenceResourceAssignmentView>(
        `${base}/models/${encodeURIComponent(id)}/assignments`,
        { method: "POST", body: JSON.stringify(input) },
      ),
    removeModelAssignment: (id: string, projectId: string) =>
      request<{ message: string }>(
        `${base}/models/${encodeURIComponent(id)}/assignments/${encodeURIComponent(projectId)}`,
        { method: "DELETE" },
      ),
    listRoutingAssignments: (id: string) =>
      request<DepartmentInferenceResourceAssignmentView>(
        `${base}/model-routings/${encodeURIComponent(id)}/assignments`,
      ),
    assignRouting: (id: string, input: AssignDepartmentInferenceResourceInput) =>
      request<DepartmentInferenceResourceAssignmentView>(
        `${base}/model-routings/${encodeURIComponent(id)}/assignments`,
        { method: "POST", body: JSON.stringify(input) },
      ),
    removeRoutingAssignment: (id: string, projectId: string) =>
      request<{ message: string }>(
        `${base}/model-routings/${encodeURIComponent(id)}/assignments/${encodeURIComponent(projectId)}`,
        { method: "DELETE" },
      ),
  };
}
