import { developmentResourceCatalog } from "./development-resource-catalog";
import {
  agentSkillsDiscoveryIndexSchema,
  agentSkillsDiscoverySchemaUrl,
  hindsightCodingSkillId,
  importSkillsFromRegistrySchema,
  skillCompatibilityTargets,
  uploadSkillBundleSchema,
} from "@tali/contracts";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  hasValidatedEmbeddingModel,
  type AgentSkillDiscoveryEntry,
  type AgentSkillsDiscoveryIndex,
  type CreateVectorFolderInput,
  type AgentProfile,
  type CreateAgentProfileInput,
  type CreateKnowledgeSourceDefinitionInput,
  type CreateMcpServerDefinitionInput,
  type CreateSkillDefinitionInput,
  type UpdateAgentProfileInput,
  type ImportSkillsFromRegistryInput,
  type ResourceCatalog,
  type ResourceKind,
  type KnowledgeSourceDefinition,
  type UpsertVectorChunksInput,
  type McpServerDefinition,
  type SkillCompatibilityTarget,
  type SkillDefinition,
  type UpdateKnowledgeSourceDefinitionInput,
  type UpdateMcpServerDefinitionInput,
  type UpdateSkillDefinitionInput,
  type UploadSkillBundleInput,
  type VectorDatabaseOverview,
  type VectorDeletionImpact,
  type VectorDocument,
  type VectorDocumentChunks,
  type VectorDocumentDetail,
  type VectorFolder,
  type VectorIngestionJob,
  type VectorDatabaseSearchInput,
  type VectorDatabaseSearchResult,
  type UpdateVectorDocumentInput,
  type UpdateVectorFolderInput,
} from "@tali/contracts";
import {
  extractSkillMarkdownFromArchive,
  packageUploadedSkill,
  resolveWellKnownIndexUrl,
  sha256Digest,
  SkillBundleValidationError,
  SKILL_BUNDLE_LIMITS,
  type PackagedSkillBundle,
} from "./skill-bundle";
import { controlJobQueue, type ControlJobPublisher } from "../../infra/jobs/control-job-queue";
import {
  managedMcpResourceName,
  selfHostedMcpServiceEndpoint,
} from "../../infra/kubernetes/managed-mcp-runtime-client";
import {
  LiteLLMClient,
  type LiteLLMAdminClient,
  type LiteLLMMcpServerInput,
  type LiteLLMVectorStoreInput,
} from "../providers/litellm-client";
import { ProjectStore } from "../projects/project-store";
import { ProjectQuotaService } from "../quotas/project-quota-service";
import { createSecretStore, type SecretStore } from "../../infra/secrets/secret-store";
import {
  builtInMcpRegistryServers,
  resolveStdioCommandFromPackage,
} from "./mcp-registry";
import { KnowledgeVectorDatabase } from "./knowledge-vector-database";
import {
  vectorStoreBridgeApiBase,
  vectorStoreBridgeApiKey,
} from "./vector-store-bridge-auth";
import { discoverUpstreamMcpTools } from "../mcp/relay-mcp-client";
import {
  VectorDocumentService,
  type UploadedVectorDocument,
} from "./vector-document-service";
import type { VectorStoreSearchResponse } from "./vector-store-protocol";

function liteLLMServerId(projectId: string, resourceId: string): string {
  const projectHash = createHash("sha256").update(projectId).digest("hex").slice(0, 10);
  return `tali_${projectHash}_${resourceId.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 80)}`;
}

function liteLLMVectorStoreProvider(
  provider: KnowledgeSourceDefinition["provider"],
): LiteLLMVectorStoreInput["provider"] {
  if (provider === "elasticsearch" || provider === "postgresql") {
    return "pg_vector";
  }
  return provider;
}

export class VectorDatabaseEmbeddingRequiredError extends Error {
  readonly code = "embedding_model_required";
  readonly status = 409;

  constructor() {
    super(
      "Vector Databases require a validated text embedding model. Register or inherit an embedding model in Project Settings before creating one.",
    );
    this.name = "VectorDatabaseEmbeddingRequiredError";
  }
}

export class ResourceCatalogService {
  readonly vectorDatabase: KnowledgeVectorDatabase;
  readonly vectorDocuments: VectorDocumentService;
  constructor(
    readonly store = new ProjectStore(),
    readonly quotas = new ProjectQuotaService(store),
    readonly litellm: LiteLLMAdminClient = new LiteLLMClient(),
    readonly secrets: SecretStore = createSecretStore(),
    vectorDatabase?: KnowledgeVectorDatabase,
    vectorDocuments?: VectorDocumentService,
    private readonly jobs?: Pick<ControlJobPublisher, "enqueueMcpLifecycle">,
  ) {
    this.vectorDatabase = vectorDatabase ?? new KnowledgeVectorDatabase(store, {
      createEmbeddings: (model, input, inputType) =>
        this.requireAdapter("createEmbeddings")(model, input, inputType),
    });
    this.vectorDocuments = vectorDocuments
      ?? new VectorDocumentService(store, this.vectorDatabase);
  }

  private static isVendorManagedEndpoint(endpoint: string | undefined): boolean {
    return !endpoint
      || endpoint.startsWith("tali+postgresql://skill-artifacts/")
      || endpoint.startsWith("https://skills.internal.example/");
  }

  private async ensureBuiltInVendorSkills(): Promise<SkillDefinition[]> {
    const stored = await this.store.listSkillDefinitions();
    const byId = new Map(stored.map((skill) => [skill.id, skill]));
    let mutated = false;

    for (const builtIn of developmentResourceCatalog.skills) {
      const existing = byId.get(builtIn.id);
      if (!existing) {
        const saved = await this.store.saveSkillDefinition(builtIn);
        byId.set(builtIn.id, saved);
        mutated = true;
        continue;
      }
      if (
        ResourceCatalogService.isVendorManagedEndpoint(existing.endpoint)
        && (existing.version !== builtIn.version
          || existing.endpoint?.startsWith("https://skills.internal.example/"))
      ) {
        const saved = await this.store.saveSkillDefinition(builtIn);
        byId.set(builtIn.id, saved);
        mutated = true;
      }
    }

    return mutated ? this.store.listSkillDefinitions() : stored;
  }

  async catalog(): Promise<ResourceCatalog> {
    const [skills, specializations] = await Promise.all([
      this.ensureBuiltInVendorSkills(),
      this.store.listAgentSpecializations(),
    ]);
    return {
      skills: [
        developmentResourceCatalog.skills.find((skill) => skill.id === hindsightCodingSkillId)!,
        ...skills.filter((skill) => skill.id !== hindsightCodingSkillId),
      ],
      mcpServers: await this.store.listMcpServerDefinitions(),
      mcpRegistryServers: builtInMcpRegistryServers,
      vectorDatabases: await this.store.listKnowledgeSourceDefinitions(),
      specializations,
    };
  }

  async listProfiles(): Promise<AgentProfile[]> {
    return this.store.listAgentSpecializations();
  }

  async createProfile(input: CreateAgentProfileInput): Promise<AgentProfile> {
    const slugBase = input.name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "profile";
    const id = `${slugBase}-${randomUUID().slice(0, 8)}`;
    return this.store.saveAgentSpecialization({
      id,
      ...input,
      defaultMemoryId: input.defaultMemoryId ?? null,
      updatedAt: new Date().toISOString(),
    });
  }

  async updateProfile(
    id: string,
    input: UpdateAgentProfileInput,
  ): Promise<AgentProfile | undefined> {
    const existing = (await this.store.listAgentSpecializations()).find(
      (profile) => profile.id === id,
    );
    if (!existing) return undefined;
    return this.store.saveAgentSpecialization({
      ...existing,
      ...input,
      id,
      defaultMemoryId: input.defaultMemoryId ?? null,
      updatedAt: new Date().toISOString(),
    });
  }

  async deleteProfile(id: string): Promise<boolean> {
    return this.store.deleteAgentSpecialization(id);
  }

  async createSkill(input: CreateSkillDefinitionInput): Promise<SkillDefinition> {
    return this.store.saveSkillDefinition({
      id: randomUUID(),
      ...input,
      updatedAt: new Date().toISOString(),
    });
  }

  async updateSkill(id: string, input: UpdateSkillDefinitionInput): Promise<SkillDefinition> {
    const current = await this.store.getSkillDefinition(id);
    if (!current) throw new Error("Skill was not found.");
    return this.store.saveSkillDefinition({
      ...current,
      ...input,
      id,
      updatedAt: new Date().toISOString(),
    });
  }

  async verifySkillArtifact(id: string, requestedVersion?: string): Promise<SkillDefinition> {
    let skill = id === hindsightCodingSkillId
      ? developmentResourceCatalog.skills.find((item) => item.id === id)
      : await this.store.getSkillDefinition(id);
    if (!skill && developmentResourceCatalog.skills.some((item) => item.id === id)) {
      await this.ensureBuiltInVendorSkills();
      skill = await this.store.getSkillDefinition(id);
    }
    if (!skill) throw new Error("Skill was not found.");
    const version = requestedVersion ?? skill.version;
    if (requestedVersion && requestedVersion !== skill.version) {
      throw new Error(`Skill version ${requestedVersion} was not found.`);
    }
    const artifact = await this.store.getSkillArtifact(skill.id, version);
    if (!artifact) throw new Error("Skill artifact was not found.");
    const digest =
      `sha256:${createHash("sha256").update(artifact.archive).digest("hex")}`;
    if (digest !== artifact.digest || digest !== skill.digest) {
      throw new Error("Skill artifact digest does not match the catalog.");
    }
    return skill;
  }

  async skillArtifact(id: string, version?: string) {
    const skill = await this.verifySkillArtifact(id, version);
    const artifact = await this.store.getSkillArtifact(skill.id, skill.version);
    if (!artifact) throw new Error("Skill artifact was not found.");
    return {
      archive: artifact.archive,
      contentType: artifact.contentType,
      digest: artifact.digest,
      fileName: `${skill.id}-${skill.version}.tar.gz`,
      version: skill.version,
      skill,
    };
  }

  async skillMarkdown(id: string, version?: string): Promise<{ markdown: string; digest: string; version: string }> {
    const artifact = await this.skillArtifact(id, version);
    return {
      markdown: await extractSkillMarkdownFromArchive(artifact.archive),
      digest: artifact.digest,
      version: artifact.version,
    };
  }

  async skillDiscoveryIndex(options: {
    basePath: string;
    skillIds?: string[];
  }): Promise<AgentSkillsDiscoveryIndex> {
    const catalog = await this.catalog();
    const filter = options.skillIds ? new Set(options.skillIds) : undefined;
    const candidates = filter
      ? catalog.skills.filter((skill) => filter.has(skill.id))
      : catalog.skills;
    const artifacts = await this.store.listSkillArtifacts(
      candidates.map((skill) => skill.id),
    );
    const artifactByKey = new Map(
      artifacts.map((artifact) => [`${artifact.skillId}@${artifact.version}`, artifact]),
    );
    const base = options.basePath.replace(/\/+$/, "");
    const skills: AgentSkillDiscoveryEntry[] = [];
    for (const skill of candidates) {
      const artifact = artifactByKey.get(`${skill.id}@${skill.version}`);
      if (!artifact || artifact.digest !== skill.digest) continue;
      if (!/^sha256:[a-f0-9]{64}$/.test(artifact.digest)) continue;
      skills.push({
        name: skill.id,
        type: "archive",
        version: skill.version,
        description: skill.description,
        url: `${base}/${encodeURIComponent(skill.id)}/versions/${encodeURIComponent(skill.version)}/artifact`,
        digest: artifact.digest as `sha256:${string}`,
        metadata: {
          title: skill.name,
          category: skill.category,
          trustLevel: skill.trustLevel,
          author: skill.author,
          compatibleAgents: skill.compatibleAgents,
          fileCount: artifact.fileCount,
          compressedSizeBytes: artifact.compressedSizeBytes,
        },
      });
    }
    return {
      $schema: agentSkillsDiscoverySchemaUrl,
      skills,
    };
  }

  private buildSkillDefinitionFromBundle(
    packaged: PackagedSkillBundle,
    options: {
      endpoint: string;
      trustLevel: SkillDefinition["trustLevel"];
      compatibleAgents?: SkillCompatibilityTarget[];
      category?: SkillDefinition["category"];
      author?: string;
      owner: string;
    },
  ): SkillDefinition {
    const description = packaged.frontmatter.description.length >= 10
      ? packaged.frontmatter.description
      : `${packaged.frontmatter.description} Agent Skill bundle.`;
    const displayName = packaged.skillId
      .split("-")
      .map((part) => (part ? part[0]!.toUpperCase() + part.slice(1) : ""))
      .join(" ");
    const normalizedName = displayName.length >= 3 ? displayName : `${displayName} Skill`;
    const bodyExcerpt = packaged.frontmatter.body
      .replace(/^#+\s*/gm, "")
      .trim()
      .slice(0, 3_800);
    const usageGuide = bodyExcerpt.length >= 10
      ? bodyExcerpt
      : `Installed into the Agent workspace as ${packaged.skillId}/SKILL.md (${packaged.version}).`;
    return {
      id: packaged.skillId,
      name: normalizedName.slice(0, 120),
      description: description.slice(0, 500),
      problemStatement: description.slice(0, 1_000),
      useCases: [`Use ${packaged.skillId} when ${description.slice(0, 180)}`],
      usageGuide,
      author: options.author ?? packaged.frontmatter.author ?? options.owner,
      category: options.category ?? packaged.frontmatter.category ?? "Developer Tools",
      trustLevel: options.trustLevel,
      compatibleAgents: options.compatibleAgents ?? [...skillCompatibilityTargets],
      version: packaged.version,
      endpoint: options.endpoint,
      digest: packaged.digest,
      owner: options.owner,
      permissions: 0,
      status: "PUBLISHED",
      updatedAt: new Date().toISOString(),
    };
  }

  private async persistPackagedSkill(
    packaged: PackagedSkillBundle,
    options: {
      endpoint: string;
      sourcePath: string;
      trustLevel: SkillDefinition["trustLevel"];
      compatibleAgents?: SkillCompatibilityTarget[];
      category?: SkillDefinition["category"];
      author?: string;
      owner: string;
    },
  ): Promise<SkillDefinition> {
    if (packaged.skillId === hindsightCodingSkillId) {
      throw new SkillBundleValidationError(
        `Built-in Skill ${hindsightCodingSkillId} cannot be overwritten.`,
      );
    }
    await this.store.saveSkillArtifact({
      skillId: packaged.skillId,
      version: packaged.version,
      digest: packaged.digest,
      archiveFormat: packaged.archiveFormat,
      contentType: packaged.contentType,
      archive: packaged.archive,
      compressedSizeBytes: packaged.compressedSizeBytes,
      unpackedSizeBytes: packaged.unpackedSizeBytes,
      fileCount: packaged.fileCount,
      manifest: {
        schemaVersion: 1,
        files: packaged.files,
        frontmatter: {
          name: packaged.frontmatter.name,
          description: packaged.frontmatter.description,
          version: packaged.version,
        },
      },
      sourcePath: options.sourcePath,
    });
    const definition = this.buildSkillDefinitionFromBundle(packaged, options);
    return this.store.saveSkillDefinition(definition);
  }

  async uploadSkillBundle(
    rawInput: UploadSkillBundleInput,
    options: { owner?: string; artifactBaseUrl?: string } = {},
  ): Promise<SkillDefinition> {
    const input = uploadSkillBundleSchema.parse(rawInput);
    const content = Buffer.from(input.contentBase64, "base64");
    if (!content.length) {
      throw new SkillBundleValidationError("Uploaded Skill file is empty.");
    }
    const packaged = await packageUploadedSkill({
      fileName: input.fileName,
      content,
      ...(input.version ? { versionOverride: input.version } : {}),
    });
    const base = (options.artifactBaseUrl ?? `https://relay.local/api/v1/projects/${encodeURIComponent(this.store.projectId)}/skills`).replace(/\/+$/, "");
    const endpoint = `${base}/${encodeURIComponent(packaged.skillId)}/versions/${encodeURIComponent(packaged.version)}/artifact`;
    return this.persistPackagedSkill(packaged, {
      endpoint,
      sourcePath: `upload:${input.fileName}`,
      trustLevel: input.trustLevel,
      ...(input.compatibleAgents ? { compatibleAgents: input.compatibleAgents } : {}),
      ...(input.category ? { category: input.category } : {}),
      ...(input.author ? { author: input.author } : {}),
      owner: options.owner ?? "Project Developer",
    });
  }

  async importSkillsFromRegistry(
    rawInput: ImportSkillsFromRegistryInput,
    options: {
      owner?: string;
      fetcher?: typeof fetch;
    } = {},
  ): Promise<{
    registryUrl: string;
    imported: SkillDefinition[];
    skipped: Array<{ name: string; reason: string }>;
  }> {
    const input = importSkillsFromRegistrySchema.parse(rawInput);
    const indexUrl = resolveWellKnownIndexUrl(input.registryUrl);
    const doFetch = options.fetcher ?? fetch;
    const indexResponse = await doFetch(indexUrl.toString(), {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!indexResponse.ok) {
      throw new SkillBundleValidationError(
        `Failed to fetch Skill Registry index (${indexResponse.status} ${indexResponse.statusText}).`,
      );
    }
    const parsedIndex = agentSkillsDiscoveryIndexSchema.parse(await indexResponse.json());
    const wanted = input.skillNames?.length ? new Set(input.skillNames) : undefined;
    const selected = wanted
      ? parsedIndex.skills.filter((entry) => wanted.has(entry.name))
      : parsedIndex.skills;
    if (!selected.length) {
      throw new SkillBundleValidationError("No matching skills were found in the registry index.");
    }

    const imported: SkillDefinition[] = [];
    const skipped: Array<{ name: string; reason: string }> = [];
    for (const entry of selected) {
      try {
        const artifactUrl = new URL(entry.url, indexUrl);
        if (artifactUrl.protocol !== "http:" && artifactUrl.protocol !== "https:") {
          throw new SkillBundleValidationError("Skill artifact URL must use http or https.");
        }
        const artifactResponse = await doFetch(artifactUrl.toString(), {
          signal: AbortSignal.timeout(30_000),
        });
        if (!artifactResponse.ok) {
          throw new SkillBundleValidationError(
            `Artifact download failed (HTTP ${artifactResponse.status}).`,
          );
        }
        const bytes = Buffer.from(await artifactResponse.arrayBuffer());
        if (bytes.byteLength > SKILL_BUNDLE_LIMITS.maxArchiveSizeBytes) {
          throw new SkillBundleValidationError("Downloaded Skill artifact exceeds 10 MiB limit.");
        }
        const actualDigest = sha256Digest(bytes);
        if (actualDigest !== entry.digest) {
          throw new SkillBundleValidationError(
            `Digest mismatch for ${entry.name}: expected ${entry.digest}, got ${actualDigest}.`,
          );
        }
        const packaged = await packageUploadedSkill({
          fileName: entry.type === "skill-md" ? "SKILL.md" : `${entry.name}.tar.gz`,
          content: bytes,
          ...(entry.version ? { versionOverride: entry.version } : {}),
        });
        if (packaged.skillId !== entry.name) {
          throw new SkillBundleValidationError(
            `SKILL.md name '${packaged.skillId}' does not match index entry '${entry.name}'.`,
          );
        }
        const saved = await this.persistPackagedSkill(packaged, {
          endpoint: artifactUrl.toString(),
          sourcePath: `registry:${indexUrl.toString()}`,
          trustLevel: input.trustLevel,
          ...(input.compatibleAgents ? { compatibleAgents: input.compatibleAgents } : {}),
          owner: options.owner ?? "Project Developer",
        });
        imported.push(saved);
      } catch (error) {
        skipped.push({
          name: entry.name,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return {
      registryUrl: indexUrl.toString(),
      imported,
      skipped,
    };
  }

  private async resolveProjectRuntimeNamespace(): Promise<string> {
    const target = await this.store.database().projectRuntimeTarget.findUnique({
      where: { projectId: this.store.projectId },
      select: { namespace: true },
    });
    return target?.namespace || this.store.projectId;
  }

  private async enqueueMcpLifecycle(payload: {
    serverId: string;
    action: "deploy" | "restart" | "delete";
    namespace?: string;
  }): Promise<void> {
    const enqueue = this.jobs?.enqueueMcpLifecycle
      ?? ((job) => controlJobQueue().enqueueMcpLifecycle(job));
    await enqueue({
      projectId: this.store.projectId,
      ...payload,
    });
  }

  private async persistSelfHostedSecretValues(
    serverId: string,
    existingRefs: Record<string, string>,
    incomingRefs: Record<string, string>,
    secretValues?: Record<string, string>,
  ): Promise<Record<string, string>> {
    const merged: Record<string, string> = { ...existingRefs, ...incomingRefs };
    if (!secretValues) return merged;
    for (const [envKey, rawValue] of Object.entries(secretValues)) {
      const trimmed = rawValue.trim();
      if (!trimmed) continue;
      merged[envKey] = await this.secrets.put(
        this.store.projectId,
        `mcp-${serverId.slice(0, 8)}-${envKey.toLowerCase()}`,
        trimmed,
      );
    }
    return merged;
  }

  async createMcpServer(input: CreateMcpServerDefinitionInput): Promise<McpServerDefinition> {
    this.assertSafeRegistration(input);
    await this.quotas.assertCanCreate("mcp");
    const id = randomUUID();
    if (input.hostingMode === "self_hosted" && input.selfHosted) {
      const namespace = await this.resolveProjectRuntimeNamespace();
      const resourceName = managedMcpResourceName(id);
      const endpoint = selfHostedMcpServiceEndpoint(
        namespace,
        resourceName,
        input.selfHosted.port,
        input.selfHosted.mcpPath,
      );
      let authReference = input.authReference;
      if (input.authType === "bearer_token" && !authReference) {
        authReference = await this.secrets.put(
          this.store.projectId,
          `mcp-inbound-${id.slice(0, 8)}`,
          randomBytes(32).toString("hex"),
        );
      }
      const { secretValues, ...selfHostedWithoutRawSecrets } = input.selfHosted;
      const secretRefs = await this.persistSelfHostedSecretValues(
        id,
        {},
        input.selfHosted.secretRefs,
        secretValues,
      );
      const server = await this.store.saveMcpServerDefinition({
        id,
        litellmServerId: liteLLMServerId(this.store.projectId, id),
        ...input,
        endpoint,
        authReference,
        internalNetworkOnly: true,
        selfHosted: {
          ...selfHostedWithoutRawSecrets,
          secretRefs,
          namespace,
          deploymentName: resourceName,
          serviceName: resourceName,
          phase: "PROVISIONING",
          readyReplicas: 0,
          lastError: null,
        },
        status: "UNCHECKED",
        tools: [],
        lastDiscoveryAttemptAt: null,
        lastDiscoveredAt: null,
        lastDiscoveryError: null,
      });
      await this.enqueueMcpLifecycle({ serverId: server.id, action: "deploy" });
      return server;
    }
    const server = await this.store.saveMcpServerDefinition({
      id,
      litellmServerId: liteLLMServerId(this.store.projectId, id),
      ...input,
      status: "UNCHECKED",
      tools: [],
      lastDiscoveryAttemptAt: null,
      lastDiscoveredAt: null,
      lastDiscoveryError: null,
    });
    return this.discoverMcpServer(server.id);
  }

  async updateMcpServer(id: string, input: UpdateMcpServerDefinitionInput): Promise<McpServerDefinition> {
    this.assertSafeRegistration(input);
    const current = await this.store.getMcpServerDefinition(id);
    if (!current) throw new Error("MCP server was not found.");
    if (input.hostingMode === "self_hosted" && input.selfHosted) {
      const namespace = current.selfHosted?.namespace || await this.resolveProjectRuntimeNamespace();
      const resourceName = managedMcpResourceName(id);
      const endpoint = selfHostedMcpServiceEndpoint(
        namespace,
        resourceName,
        input.selfHosted.port,
        input.selfHosted.mcpPath,
      );
      let authReference = input.authReference || current.authReference;
      if (input.authType === "bearer_token" && !authReference) {
        authReference = await this.secrets.put(
          this.store.projectId,
          `mcp-inbound-${id.slice(0, 8)}`,
          randomBytes(32).toString("hex"),
        );
      }
      const { secretValues, ...selfHostedWithoutRawSecrets } = input.selfHosted;
      const secretRefs = await this.persistSelfHostedSecretValues(
        id,
        current.selfHosted?.secretRefs ?? {},
        input.selfHosted.secretRefs,
        secretValues,
      );
      const updated = await this.store.saveMcpServerDefinition({
        ...current,
        ...input,
        id,
        endpoint,
        authReference,
        internalNetworkOnly: true,
        selfHosted: {
          ...selfHostedWithoutRawSecrets,
          secretRefs,
          namespace,
          deploymentName: resourceName,
          serviceName: resourceName,
          phase: "PROVISIONING",
          readyReplicas: current.selfHosted?.readyReplicas ?? 0,
          ...(current.selfHosted?.podName ? { podName: current.selfHosted.podName } : {}),
          lastDeployedAt: current.selfHosted?.lastDeployedAt ?? null,
          lastError: null,
        },
        status: "UNCHECKED",
        lastDiscoveryError: null,
      });
      await this.enqueueMcpLifecycle({ serverId: id, action: "deploy" });
      return updated;
    }
    await this.store.saveMcpServerDefinition({
      ...current,
      ...input,
      id,
      status: "UNCHECKED",
      lastDiscoveryError: null,
    });
    return this.discoverMcpServer(id);
  }

  async restartSelfHostedMcpServer(id: string): Promise<McpServerDefinition> {
    const current = await this.store.getMcpServerDefinition(id);
    if (!current) throw new Error("MCP server was not found.");
    if (current.hostingMode !== "self_hosted" || !current.selfHosted) {
      throw new Error("Only self-hosted MCP servers can be restarted.");
    }
    const updated = await this.store.saveMcpServerDefinition({
      ...current,
      selfHosted: {
        ...current.selfHosted,
        phase: "PROVISIONING",
        lastError: null,
      },
    });
    await this.enqueueMcpLifecycle({ serverId: id, action: "restart" });
    return updated;
  }

  async redeploySelfHostedMcpServer(id: string): Promise<McpServerDefinition> {
    const current = await this.store.getMcpServerDefinition(id);
    if (!current) throw new Error("MCP server was not found.");
    if (current.hostingMode !== "self_hosted" || !current.selfHosted) {
      throw new Error("Only self-hosted MCP servers can be redeployed.");
    }
    const updated = await this.store.saveMcpServerDefinition({
      ...current,
      selfHosted: {
        ...current.selfHosted,
        phase: "PROVISIONING",
        lastError: null,
      },
      status: "UNCHECKED",
      lastDiscoveryError: null,
    });
    await this.enqueueMcpLifecycle({ serverId: id, action: "deploy" });
    return updated;
  }

  async discoverMcpServer(id: string): Promise<McpServerDefinition> {
    const current = await this.store.getMcpServerDefinition(id);
    if (!current) throw new Error("MCP server was not found.");
    const attemptedAt = new Date().toISOString();
    try {
      const tools = await discoverUpstreamMcpTools(
        current,
        this.secrets,
        this.store.projectId,
      );
      return this.store.saveMcpDiscovery(id, {
        status: "HEALTHY",
        attemptedAt,
        discoveredAt: new Date().toISOString(),
        tools,
      });
    } catch (error) {
      return this.store.saveMcpDiscovery(id, {
        status: this.failureStatus(error),
        attemptedAt,
        error: safeError(error),
      });
    }
  }

  async reconcileMcpServer(id: string): Promise<McpServerDefinition> {
    return this.discoverMcpServer(id);
  }

  async createKnowledgeSource(input: CreateKnowledgeSourceDefinitionInput): Promise<KnowledgeSourceDefinition> {
    await this.assertEmbeddingModelAvailable();
    await this.quotas.assertCanCreate("knowledge-base");
    const resolvedInput = await this.resolveKnowledgeSourceEmbedding(input);
    const source = await this.store.saveKnowledgeSourceDefinition({
      id: randomUUID(),
      ...resolvedInput,
      status: "UNAVAILABLE",
      lastReconciliationError: null,
    });
    try {
      if (source.provider === "postgresql") {
        await this.vectorDatabase.provision(source);
      }
      await this.requireAdapter("registerVectorStore")(await this.liteLLMVectorStoreInput(source));
      await this.syncProjectObjectPermissions();
      return this.store.saveKnowledgeSourceDefinition({
        ...source,
        status: "REGISTERED",
        lastReconciliationError: null,
      });
    } catch (error) {
      return this.store.saveKnowledgeSourceDefinition({
        ...source,
        status: "UNAVAILABLE",
        lastReconciliationError: safeError(error),
      });
    }
  }

  async updateKnowledgeSource(id: string, input: UpdateKnowledgeSourceDefinitionInput): Promise<KnowledgeSourceDefinition> {
    await this.assertEmbeddingModelAvailable();
    const current = await this.store.getKnowledgeSourceDefinition(id);
    if (!current) throw new Error("Vector Database was not found.");
    if (current.vectorStoreId !== input.vectorStoreId) {
      throw new Error("The provider Vector Store ID is immutable. Create a new Vector Database instead.");
    }
    const resolvedInput = await this.resolveKnowledgeSourceEmbedding(input, current);
    const candidate: KnowledgeSourceDefinition = {
      ...current,
      ...resolvedInput,
      id,
      status: "UNAVAILABLE",
      lastReconciliationError: null,
    };
    if (candidate.provider === "postgresql") {
      await this.vectorDatabase.provision(candidate);
    }
    const next = await this.store.saveKnowledgeSourceDefinition(candidate);
    try {
      await this.requireAdapter("updateVectorStore")(await this.liteLLMVectorStoreInput(next));
      await this.syncProjectObjectPermissions();
      if (next.provider !== "postgresql") {
        await this.vectorDatabase.drop(next.id);
      }
      return this.store.saveKnowledgeSourceDefinition({
        ...next,
        status: "REGISTERED",
        lastReconciliationError: null,
      });
    } catch (error) {
      return this.store.saveKnowledgeSourceDefinition({
        ...next,
        status: "UNAVAILABLE",
        lastReconciliationError: safeError(error),
      });
    }
  }

  async delete(kind: ResourceKind, id: string): Promise<boolean> {
    if (await this.store.isResourceInUse(kind, id))
      throw new Error("This resource is assigned to a Role or Instance and cannot be deleted.");
    if (kind === "skills") return this.store.deleteSkillDefinition(id);
    if (kind === "mcp-servers") {
      const server = await this.store.getMcpServerDefinition(id);
      if (!server) return false;
      const deleted = await this.store.deleteMcpServerDefinition(id);
      if (deleted && server.hostingMode === "self_hosted") {
        await this.enqueueMcpLifecycle({
          serverId: id,
          action: "delete",
          ...(server.selfHosted?.namespace ? { namespace: server.selfHosted.namespace } : {}),
        });
      }
      return deleted;
    }
    const source = await this.store.getKnowledgeSourceDefinition(id);
    if (!source) return false;
    await this.requireAdapter("deleteVectorStore")(source.vectorStoreId)
      .catch((error) => {
        if (!isRemoteNotFound(error)) throw error;
      });
    if (source.provider === "postgresql") {
      await this.vectorDatabase.drop(source.id);
    }
    const deleted = await this.store.deleteKnowledgeSourceDefinition(id);
    await this.syncProjectObjectPermissions();
    return deleted;
  }

  async upsertVectorChunks(
    sourceId: string,
    input: UpsertVectorChunksInput,
  ): Promise<{ upserted: number }> {
    await this.assertEmbeddingModelAvailable();
    return this.vectorDatabase.upsertChunks(sourceId, input);
  }

  async deleteVectorChunk(
    sourceId: string,
    chunkId: string,
  ): Promise<boolean> {
    return this.vectorDatabase.deleteChunk(sourceId, chunkId);
  }

  async vectorDatabaseOverview(id: string): Promise<VectorDatabaseOverview> {
    return this.vectorDocuments.overview(id);
  }

  async vectorDocument(id: string, documentId: string): Promise<VectorDocumentDetail> {
    return this.vectorDocuments.document(id, documentId);
  }

  async vectorDocumentChunks(id: string, documentId: string): Promise<VectorDocumentChunks> {
    return this.vectorDocuments.documentChunks(id, documentId);
  }

  async queueVectorDocument(
    id: string,
    file: UploadedVectorDocument,
    uploadedBy: string,
    directoryPath = "/",
    folderId?: string | null,
  ): Promise<{ document: VectorDocument; job: VectorIngestionJob }> {
    await this.assertEmbeddingModelAvailable();
    return this.vectorDocuments.queue(
      id,
      file,
      uploadedBy,
      controlJobQueue(),
      folderId === undefined ? { directoryPath } : { folderId },
    );
  }

  async deleteVectorDocument(id: string, documentId: string): Promise<boolean> {
    return this.vectorDocuments.delete(id, documentId);
  }

  async createVectorFolder(
    id: string,
    input: CreateVectorFolderInput,
  ): Promise<VectorFolder> {
    return this.vectorDocuments.createFolder(id, input);
  }

  async updateVectorFolder(
    id: string,
    folderId: string,
    input: UpdateVectorFolderInput,
  ): Promise<VectorFolder> {
    return this.vectorDocuments.updateFolder(id, folderId, input);
  }

  async deleteVectorFolder(
    id: string,
    folderId: string,
  ): Promise<VectorDeletionImpact | undefined> {
    return this.vectorDocuments.deleteFolder(id, folderId);
  }

  async updateVectorDocument(
    id: string,
    documentId: string,
    input: UpdateVectorDocumentInput,
  ): Promise<VectorDocument> {
    return this.vectorDocuments.updateDocument(id, documentId, input);
  }

  async searchVectorDatabase(
    id: string,
    input: VectorDatabaseSearchInput,
  ): Promise<VectorDatabaseSearchResult> {
    await this.assertEmbeddingModelAvailable();
    const database = await this.store.getKnowledgeSourceDefinition(id);
    if (!database) throw new Error("Vector Database was not found.");
    const startedAt = Date.now();
    const filters: Array<Record<string, unknown>> = [];
    if (input.folderId !== undefined) {
      filters.push({ type: "eq", key: "folder_id", value: input.folderId ?? "root" });
    }
    if (input.metadataFilters?.length) {
      const metadataSchema = database.provider === "postgresql"
        ? await this.vectorDocuments.metadataFields(id)
        : [];
      const fields = new Map(metadataSchema.map((field) => [field.key, field]));
      for (const filter of input.metadataFilters) {
        const field = fields.get(filter.key);
        if (!field) {
          throw new Error(`Metadata field “${filter.key}” is not present in this Vector Database schema.`);
        }
        if (field.type !== filter.value.type) {
          throw new Error(`Metadata field “${filter.key}” requires a ${field.type} value.`);
        }
        filters.push({
          type: filter.operator,
          key: `tali_metadata_${filter.key}`,
          value: filter.value.value,
        });
      }
    }
    const request = {
      query: input.query,
      max_num_results: input.topK,
      ...(filters.length === 1
        ? { filters: filters[0] }
        : filters.length > 1
          ? { filters: { type: "and", filters } }
          : {}),
    };
    const response = database.provider === "postgresql"
      ? await this.vectorDatabase.search(database.vectorStoreId, request)
      : (await this.requireAdapter("searchVectorStore")(database.vectorStoreId, request)) as VectorStoreSearchResponse;
    if (!response || !Array.isArray(response.data)) {
      throw new Error("The Vector Database provider returned an invalid search response.");
    }
    return {
      query: input.query,
      durationMs: Date.now() - startedAt,
      results: response.data.map((item) => {
        const attributes = jsonRecord(item.attributes);
        const pageNumber = typeof attributes.page_number === "number"
          ? attributes.page_number
          : null;
        const chunkIndex = typeof attributes.chunk_index === "number"
          ? attributes.chunk_index
          : null;
        const sectionPath = Array.isArray(attributes.section_path)
          ? attributes.section_path.filter((value): value is string => typeof value === "string")
          : [];
        return {
          id: item.file_id,
          chunkId: item.file_id,
          documentId: typeof attributes.document_id === "string"
            ? attributes.document_id
            : null,
          content: item.content.map((part) => part.text).join("\n"),
          filename: item.filename,
          directoryPath: typeof attributes.file_path === "string"
            ? parentDirectory(attributes.file_path)
            : "/",
          score: item.score,
          pageNumber,
          chunkIndex,
          sectionPath,
          attributes,
        };
      }),
    };
  }

  private async syncProjectObjectPermissions(): Promise<void> {
    const teamId = await this.quotas.ensureProjectTeam();
    const vectorStores = await this.store
      .listKnowledgeSourceDefinitions()
      .then((sources) => sources.map((source) => source.vectorStoreId));
    await this.requireAdapter("updateProjectObjectPermissions")(teamId, {
      mcpServers: [],
      vectorStores,
    });
  }

  private async assertEmbeddingModelAvailable(): Promise<void> {
    if (!hasValidatedEmbeddingModel(await this.store.listModelDeployments())) {
      throw new VectorDatabaseEmbeddingRequiredError();
    }
  }

  private async resolveKnowledgeSourceEmbedding<
    T extends CreateKnowledgeSourceDefinitionInput,
  >(
    input: T,
    current?: KnowledgeSourceDefinition,
  ): Promise<T> {
    if (input.provider !== "postgresql" || !input.embeddingModelDeploymentId) {
      return input;
    }
    const deployment = await this.store.getModelDeployment(
      input.embeddingModelDeploymentId,
    );
    if (!deployment) {
      throw new Error("The selected Project embedding model was not found.");
    }
    if (deployment.modelType !== "text-embedding") {
      throw new Error("The selected model is not a text embedding model.");
    }
    if (deployment.status !== "VALIDATED") {
      throw new Error("The selected embedding model must pass validation before it can back a Vector Database.");
    }
    const unchanged = current?.embeddingModelDeploymentId === deployment.id
      && current.embeddingModel === deployment.litellmModelName
      && Boolean(current.embeddingDimensions);
    let embeddingDimensions = unchanged
      ? current.embeddingDimensions
      : undefined;
    if (!embeddingDimensions) {
      const [probe] = await this.requireAdapter("createEmbeddings")(
        deployment.litellmModelName,
        ["TaskLattice embedding dimension probe."],
        "passage",
      );
      if (!probe || !probe.length || probe.length > 16_000 || !probe.every(Number.isFinite)) {
        throw new Error("The selected embedding model returned an invalid probe vector.");
      }
      embeddingDimensions = probe.length;
    }
    return {
      ...input,
      embeddingModel: deployment.litellmModelName,
      embeddingDimensions,
    };
  }

  private async liteLLMInput(server: McpServerDefinition): Promise<LiteLLMMcpServerInput> {
    const [credential, staticHeaders, environment] = await Promise.all([
      server.authReference
        ? this.secrets.get(server.authReference)
        : Promise.resolve(undefined),
      this.resolveReferences(server.staticHeaders.map((entry) => [entry.name, entry.valueReference])),
      this.resolveReferences(server.environment.map((entry) => [entry.name, entry.valueReference])),
    ]);
    return {
      serverId: server.litellmServerId,
      serverName: server.alias,
      alias: server.alias,
      description: server.description,
      transport: server.transport === "openapi" ? "http" : server.transport,
      authType: server.authType,
      ...(credential ? { credential } : {}),
      ...(server.endpoint ? { url: server.endpoint } : {}),
      ...(server.specPath ? { specPath: server.specPath } : {}),
      ...(server.sourceUrl ? { sourceUrl: server.sourceUrl } : {}),
      accessGroups: server.accessGroups,
      allowedTools: server.allowedTools,
      extraHeaders: server.extraHeaders,
      staticHeaders,
      ...(server.command ? { command: server.command } : {}),
      args: server.args,
      environment,
      ...(server.oauth?.authorizationUrl ? { authorizationUrl: server.oauth.authorizationUrl } : {}),
      ...(server.oauth?.tokenUrl ? { tokenUrl: server.oauth.tokenUrl } : {}),
      ...(server.oauth?.registrationUrl ? { registrationUrl: server.oauth.registrationUrl } : {}),
      ...(server.oauth?.flow ? { oauth2Flow: server.oauth.flow } : {}),
      availableOnPublicInternet: !server.internalNetworkOnly,
    };
  }

  private async resolveReferences(entries: Array<[string, string]>): Promise<Record<string, string>> {
    return Object.fromEntries(await Promise.all(entries.map(async ([name, reference]) => [
      name,
      await this.secrets.get(reference),
    ])));
  }

  private async liteLLMVectorStoreInput(source: KnowledgeSourceDefinition): Promise<LiteLLMVectorStoreInput> {
    const usesInternalBridge = source.provider === "elasticsearch"
      || source.provider === "postgresql";
    const credential = !usesInternalBridge && source.credentialReference
      ? await this.secrets.get(source.credentialReference)
      : undefined;
    return {
      vectorStoreId: source.vectorStoreId,
      provider: liteLLMVectorStoreProvider(source.provider),
      name: source.name,
      description: source.description,
      metadata: {
        managed_by: "tali",
        tali_project_id: this.store.projectId,
        tali_provider: source.provider,
        top_k: source.topK,
      },
      litellmParams: {
        ...(usesInternalBridge
          ? {
              api_base: await vectorStoreBridgeApiBase(
                this.store.projectId,
                this.store.database(),
              ),
              api_key: vectorStoreBridgeApiKey(),
            }
          : {
              ...(source.apiBase ? { api_base: source.apiBase } : {}),
              ...(source.embeddingModel ? { litellm_embedding_model: source.embeddingModel } : {}),
              ...this.vectorStoreCredentialParams(source.provider, credential),
            }),
      },
    };
  }

  private vectorStoreCredentialParams(
    provider: KnowledgeSourceDefinition["provider"],
    credential: string | undefined,
  ): Record<string, unknown> {
    if (!credential) return {};
    if (credential.trim().startsWith("{")) {
      const parsed = JSON.parse(credential) as unknown;
      if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
        throw new Error("Vector Store credential JSON must be an object.");
      }
      return parsed as Record<string, unknown>;
    }
    if (provider === "vertex_ai") return { vertex_credentials: credential };
    return { api_key: credential };
  }

  private assertSafeRegistration(input: CreateMcpServerDefinitionInput): void {
    if (input.authReference?.startsWith("internal://")) {
      throw new Error("Internal secret references cannot be used for custom MCP servers.");
    }
    if (input.transport !== "stdio") return;
    const matched = builtInMcpRegistryServers.find(
      ({ server }) => server.name === input.templateId,
    );
    const reviewedStdio = matched?.server.packages
      ?.map(resolveStdioCommandFromPackage)
      .find(Boolean);
    const usesReviewedCommand = Boolean(
      reviewedStdio
      && reviewedStdio.command === input.command
      && JSON.stringify(reviewedStdio.args) === JSON.stringify(input.args),
    );
    if (!usesReviewedCommand) {
      throw new Error("Custom stdio commands are not allowed. Select a reviewed MCP Registry package.");
    }
  }

  private requireAdapter<K extends keyof LiteLLMAdminClient>(
    name: K,
  ): NonNullable<LiteLLMAdminClient[K]> {
    const adapter = this.litellm[name];
    if (typeof adapter !== "function") {
      throw new Error(`LiteLLM adapter does not implement ${String(name)}.`);
    }
    return adapter.bind(this.litellm) as NonNullable<LiteLLMAdminClient[K]>;
  }

  private failureStatus(error: unknown): McpServerDefinition["status"] {
    return /(?:401|403|credential|permission|oauth|secret)/i.test(safeError(error))
      ? "PERMISSION_REQUIRED"
      : "UNAVAILABLE";
  }
}

function parentDirectory(path: string): string {
  const segments = path.split("/").filter(Boolean);
  if (segments.length <= 1) return "/";
  return `/${segments.slice(0, -1).join("/")}`;
}

function safeError(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 4_000) : String(error).slice(0, 4_000);
}

function isRemoteNotFound(error: unknown): boolean {
  return /(?:\b404\b|not found)/i.test(safeError(error));
}

function jsonRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}
