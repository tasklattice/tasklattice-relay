import { createHash } from "node:crypto";
import type { ModelDeployment } from "@tali/contracts";
import { describe, expect, it, vi } from "vitest";
import type { LiteLLMAdminClient } from "../providers/litellm-client";
import { ProjectQuotaService } from "../quotas/project-quota-service";
import { createTestStore } from "../../infra/test/store";
import type { SecretStore } from "../../infra/secrets/secret-store";
import { KnowledgeVectorDatabase } from "./knowledge-vector-database";
import { developmentResourceCatalog } from "./development-resource-catalog";
import { ResourceCatalogService } from "./resource-catalog-service";

function adapter(
  overrides: Partial<LiteLLMAdminClient> = {},
): LiteLLMAdminClient {
  return {
    baseUrl: "http://litellm.test",
    registerModel: vi.fn(),
    deleteModelById: vi.fn(async () => undefined),
    deleteModel: vi.fn(),
    probeModel: vi.fn(),
    createInstanceKey: vi.fn(),
    blockKey: vi.fn(),
    revokeKey: vi.fn(),
    listSpendLogs: vi.fn(async () => []),
    ensureProjectTeam: vi.fn(async () => "team-project"),
    updateProjectObjectPermissions: vi.fn(async () => undefined),
    registerMcpServer: vi.fn(async () => undefined),
    updateMcpServer: vi.fn(async () => undefined),
    deleteMcpServer: vi.fn(async () => undefined),
    discoverMcpTools: vi.fn(async () => [
      {
        name: "search_documents",
        description: "Search approved documents.",
        inputSchema: {
          type: "object",
          properties: { query: { type: "string" } },
        },
        annotations: { readOnlyHint: true },
        discoveredAt: "2026-07-25T00:00:00.000Z",
      },
    ]),
    registerVectorStore: vi.fn(async () => undefined),
    updateVectorStore: vi.fn(async () => undefined),
    deleteVectorStore: vi.fn(async () => undefined),
    ...overrides,
  };
}

function serviceWithAdapter(overrides: Partial<LiteLLMAdminClient> = {}) {
  const store = createTestStore();
  const litellm = adapter(overrides);
  return {
    store,
    litellm,
    service: new ResourceCatalogService(
      store,
      new ProjectQuotaService(store, litellm),
      litellm,
    ),
  };
}

function markEmbeddingReady(store: ReturnType<typeof createTestStore>): void {
  const now = new Date().toISOString();
  const embedding: ModelDeployment = {
    id: "embedding-model-a",
    providerAccountId: "provider-a",
    modelId: "text-embedding-3-small",
    displayName: "Text Embedding 3 Small",
    modelType: "text-embedding",
    capabilities: [],
    inputModalities: ["text"],
    outputModalities: ["embedding"],
    providerPresetId: "openai",
    providerName: "OpenAI",
    endpoint: "https://api.openai.com/v1",
    complianceDomain: "GLOBAL",
    endpointRegion: "global",
    crossBorderTransfer: false,
    litellmModelName: "tali/provider-a/text-embedding-3-small",
    status: "VALIDATED",
    checks: [],
    validationMessage: "Ready",
    validatedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  vi.spyOn(store, "listModelDeployments").mockResolvedValue([embedding]);
}

const connection = {
  name: "Document Search MCP",
  alias: "document_search",
  description: "Search the Project's approved document collection.",
  category: "Knowledge",
  endpoint: "https://mcp.example.test/mcp",
  transport: "http" as const,
  authType: "none" as const,
  authReference: "",
  args: [],
  environment: [],
  accessGroups: ["knowledge-read"],
  allowedTools: [],
  extraHeaders: [],
  staticHeaders: [],
  internalNetworkOnly: true,
};

describe("ResourceCatalogService", () => {
  it("loads PostgreSQL catalog defaults and curated MCP templates", async () => {
    const service = new ResourceCatalogService(createTestStore());
    const catalog = await service.catalog();

    expect(catalog.skills).toHaveLength(22);
    expect(catalog.skills.some((skill) => skill.id === "jupyter-notebook")).toBe(true);
    expect(catalog.skills[0]).not.toHaveProperty("bindings");
    expect(
      catalog.skills.filter((skill) =>
        skill.compatibleAgents.includes("codex"),
      ).length,
    ).toBeGreaterThan(0);
    expect(catalog.skills.map((skill) => skill.name)).toEqual(
      expect.arrayContaining([
        "Helm Chart Developer",
        "Kubernetes Expert",
        "OCP Expert",
        "Systematic Debugging",
        "Security Best Practices",
        "MCP Server Builder",
        "CI Failure Investigator",
        "Design Taste Frontend",
        "Simplified Technical English (ASD-STE100)",
      ]),
    );
    expect(catalog.skills.some((skill) => skill.id === "onboarding-guidance")).toBe(false);
    expect(catalog.mcpServers).toEqual([]);
    expect(catalog.vectorDatabases).toEqual([]);
    expect(
      catalog.specializations.find((item) => item.id === "hr"),
    ).toMatchObject({
      defaultSkillIds: [
        "employee-policy-search",
        "document-summarization",
      ],
      defaultMcpServerIds: [],
      defaultKnowledgeSourceIds: [],
    });
    const availableSkillIds = new Set(catalog.skills.map((item) => item.id));
    const availableMcpServerIds = new Set(
      catalog.mcpServers.map((item) => item.id),
    );
    const availableKnowledgeSourceIds = new Set(
      catalog.vectorDatabases.map((item) => item.id),
    );
    for (const role of catalog.specializations) {
      expect(role.defaultSkillIds.every((id) => availableSkillIds.has(id))).toBe(true);
      expect(
        role.defaultMcpServerIds.every((id) => availableMcpServerIds.has(id)),
      ).toBe(true);
      expect(
        role.defaultKnowledgeSourceIds.every((id) =>
          availableKnowledgeSourceIds.has(id),
        ),
      ).toBe(true);
    }
    expect(catalog.mcpRegistryServers.map(({ server }) => server.title)).toEqual(
      expect.arrayContaining([
        "Cloudflare Documentation",
        "Context7 Documentation",
        "DeepWiki Public Repositories",
        "GitHub",
        "Atlassian (Jira & Confluence)",
        "PostgreSQL",
        "MySQL",
        "Redis",
      ]),
    );
    const relayMetaOf = (entry: (typeof catalog.mcpRegistryServers)[number]) =>
      ((entry.server._meta as Record<string, unknown> | undefined)?.["io.tasklattice/relay"] ?? {}) as {
        category?: string;
        logo?: string;
        defaultAuthType?: string;
      };
    expect(
      catalog.mcpRegistryServers.some(
        (entry) =>
          relayMetaOf(entry).category === "Example"
          || relayMetaOf(entry).category === "Communication"
          || entry.server.name.includes("slack"),
      ),
    ).toBe(false);
    expect(
      catalog.mcpRegistryServers.filter(
        (entry) => relayMetaOf(entry).category === "Technical",
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          server: expect.objectContaining({
            name: "com.cloudflare/docs-mcp",
            remotes: [expect.objectContaining({ url: "https://docs.mcp.cloudflare.com/mcp" })],
          }),
        }),
        expect.objectContaining({
          server: expect.objectContaining({
            name: "com.context7/docs-mcp",
            remotes: [expect.objectContaining({ url: "https://mcp.context7.com/mcp" })],
          }),
        }),
        expect.objectContaining({
          server: expect.objectContaining({
            name: "ai.devin/deepwiki",
            remotes: [expect.objectContaining({ url: "https://mcp.deepwiki.com/mcp" })],
          }),
        }),
      ]),
    );
    expect(
      Object.fromEntries(
        catalog.mcpRegistryServers.map((entry) => [
          entry.server.name,
          relayMetaOf(entry).logo,
        ]),
      ),
    ).toMatchObject({
      "io.modelcontextprotocol/postgresql": "postgresql",
      "io.modelcontextprotocol/mysql": "mysql",
      "io.redis/mcp-redis": "redis",
    });
  });

  it("queues deploy, restart, redeploy, and delete for self-hosted MCP servers while stripping raw secrets", async () => {
    const store = createTestStore();
    const litellm = adapter();
    const secretMap = new Map<string, string>();
    const secrets: SecretStore = {
      referenceFor: (projectId, key) => `db://${projectId}/${key}`,
      put: async (projectId, key, value) => {
        const ref = `db://${projectId}/${key}`;
        secretMap.set(ref, value);
        return ref;
      },
      get: async (ref) => {
        const value = secretMap.get(ref);
        if (value === undefined) throw new Error(`Missing secret ${ref}`);
        return value;
      },
      delete: async (ref) => {
        secretMap.delete(ref);
      },
    };
    const queued: Array<{ projectId: string; serverId: string; action: string; namespace?: string }> = [];
    const service = new ResourceCatalogService(
      store,
      new ProjectQuotaService(store, litellm),
      litellm,
      secrets,
      undefined,
      undefined,
      {
        enqueueMcpLifecycle: async (payload) => {
          queued.push(payload);
          return "job-1";
        },
      },
    );

    const created = await service.createMcpServer({
      hostingMode: "self_hosted",
      name: "argocd-mcp",
      alias: "argocd",
      description: "Self-hosted Argo CD MCP server in the Project namespace.",
      category: "Technical",
      transport: "http",
      args: [],
      environment: [],
      authType: "bearer_token",
      authReference: "",
      accessGroups: [],
      allowedTools: [],
      readOnlyTools: [],
      extraHeaders: [],
      staticHeaders: [],
      internalNetworkOnly: true,
      selfHosted: {
        presetId: "argocd",
        image: "ghcr.io/argoproj-labs/mcp-for-argocd:v0.9.1",
        port: 3000,
        mcpPath: "/mcp",
        readOnly: true,
        config: { argocdBaseUrl: "https://argocd.internal" },
        secretRefs: {},
        secretValues: { ARGOCD_API_TOKEN: "super-secret-argo-token" },
        phase: "PROVISIONING",
        desiredReplicas: 1,
        readyReplicas: 0,
      },
    });

    expect(created.hostingMode).toBe("self_hosted");
    expect(created.endpoint).toMatch(
      new RegExp(`^http://tali-mcp-[a-f0-9]{12}\\.${store.projectId}\\.svc\\.cluster\\.local:3000/mcp$`),
    );
    expect(created.authReference).toBeTruthy();
    expect(created.selfHosted?.phase).toBe("PROVISIONING");
    expect(created.selfHosted?.secretRefs.ARGOCD_API_TOKEN).toBeTruthy();
    expect("secretValues" in (created.selfHosted ?? {})).toBe(false);
    expect(await secrets.get(created.selfHosted!.secretRefs.ARGOCD_API_TOKEN!)).toBe("super-secret-argo-token");
    expect(queued).toEqual([{ projectId: store.projectId, serverId: created.id, action: "deploy" }]);

    await service.restartSelfHostedMcpServer(created.id);
    await service.redeploySelfHostedMcpServer(created.id);
    await service.delete("mcp-servers", created.id);

    expect(queued.map((item) => item.action)).toEqual(["deploy", "restart", "deploy", "delete"]);
    expect(queued[3]?.namespace).toBe(store.projectId);
  });

  it("verifies and returns an immutable PostgreSQL Skill archive", async () => {
    const store = createTestStore();
    const service = new ResourceCatalogService(store);
    const skill = (await service.catalog()).skills.find(
      (candidate) => candidate.id === "document-summarization",
    )!;
    const archive = Buffer.from("test-vendor-skill-archive");
    const digest = `sha256:${createHash("sha256").update(archive).digest("hex")}`;
    vi.spyOn(store, "getSkillArtifact").mockResolvedValue({
      id: `${skill.id}@${skill.version}`,
      skillId: skill.id,
      version: skill.version,
      digest,
      archiveFormat: "tar+gzip",
      contentType: "application/gzip",
      archive: new Uint8Array(archive),
      compressedSizeBytes: archive.length,
      unpackedSizeBytes: archive.length,
      fileCount: 1,
      manifest: {},
      sourcePath: "artifacts/skills/vendor/test.tar.gz",
      createdAt: new Date(),
    });
    await service.updateSkill(skill.id, {
      ...skill,
      digest,
      endpoint: `tali+postgresql://skill-artifacts/${skill.id}/${skill.version}`,
    });

    await expect(service.verifySkillArtifact(skill.id)).resolves.toMatchObject({
      id: skill.id,
      digest,
    });
    await expect(service.skillArtifact(skill.id)).resolves.toMatchObject({
      contentType: "application/gzip",
      digest,
      fileName: `${skill.id}-${skill.version}.tar.gz`,
    });
  });

  it("persists project changes without overwriting them when defaults are seeded again", async () => {
    const store = createTestStore();
    const service = new ResourceCatalogService(store);
    const current = (await service.catalog()).skills.find(
      (skill) => skill.id === "helm-chart-developer",
    )!;

    await service.updateSkill(current.id, {
      ...current,
      name: "Helm Platform Developer",
    });
    const restarted = new ResourceCatalogService(store);

    expect(
      (await restarted.catalog()).skills.find(
        (skill) => skill.id === current.id,
      )?.name,
    ).toBe("Helm Platform Developer");
  });

  it("creates and removes project resources while protecting Role references", async () => {
    const service = new ResourceCatalogService(createTestStore());
    const created = await service.createSkill({
      name: "Release Notes Writer",
      description:
        "Draft structured release notes from approved change records.",
      problemStatement:
        "Release information is scattered across change records and is difficult to summarize consistently.",
      useCases: [
        "Prepare release notes for a deployment",
        "Summarize approved product changes",
      ],
      usageGuide:
        "Attach the Skill to a coding Agent and provide the approved change records as input.",
      author: "Developer Experience",
      category: "Developer Tools",
      trustLevel: "UNSAFE",
      compatibleAgents: ["hermes", "claude-code"],
      version: "1.0.0",
      endpoint: "https://skills.internal.example/release-notes.tar.zst",
      digest: "Pending source check",
      owner: "Current project",
      permissions: 0,
      status: "DRAFT",
    });

    expect(created).toMatchObject({
      trustLevel: "UNSAFE",
      compatibleAgents: ["hermes", "claude-code"],
      author: "Developer Experience",
    });
    expect(created.updatedAt).toEqual(expect.any(String));
    expect(await service.delete("skills", created.id)).toBe(true);
    await expect(service.delete("skills", "kubernetes-expert")).rejects.toThrow(
      "assigned to a Role or Instance",
    );
  });

  it("uploads a real SKILL.md, serves Well-Known Discovery index, and imports with digest verification", async () => {
    const store = createTestStore();
    const artifacts = new Map<string, {
      id: string;
      skillId: string;
      version: string;
      digest: string;
      archiveFormat: string;
      contentType: string;
      archive: Uint8Array;
      compressedSizeBytes: number;
      unpackedSizeBytes: number;
      fileCount: number;
      manifest: Record<string, unknown>;
      sourcePath: string;
      createdAt: Date;
    }>();
    vi.spyOn(store, "saveSkillArtifact").mockImplementation(async (input) => {
      const record = {
        id: `${input.skillId}@${input.version}`,
        ...input,
        archive: new Uint8Array(input.archive),
        createdAt: new Date(),
      };
      artifacts.set(`${input.skillId}@${input.version}`, record);
      return record as never;
    });
    vi.spyOn(store, "getSkillArtifact").mockImplementation(
      ((skillId: string, version: string) =>
        Promise.resolve(artifacts.get(`${skillId}@${version}`) ?? null)) as never,
    );
    vi.spyOn(store, "listSkillArtifacts").mockImplementation(async (skillIds) =>
      [...artifacts.values()].filter((item) => !skillIds || skillIds.includes(item.skillId)) as never,
    );

    const service = new ResourceCatalogService(store);
    const skillMd = `---\nname: cluster-health-check\ndescription: Inspect Kubernetes node and pod readiness across namespaces.\nversion: 1.0.0\n---\n\n# Cluster Health Check\n\nCheck pods and events.\n`;
    const uploaded = await service.uploadSkillBundle(
      {
        fileName: "SKILL.md",
        contentBase64: Buffer.from(skillMd, "utf8").toString("base64"),
        trustLevel: "TRUSTED_SOURCE",
      },
      {
        owner: "Platform Ops",
        artifactBaseUrl: "https://relay.example.com/api/v1/projects/proj-1/skills",
      },
    );

    expect(uploaded.id).toBe("cluster-health-check");
    expect(uploaded.digest).toMatch(/^sha256:[a-f0-9]{64}$/);

    const index = await service.skillDiscoveryIndex({
      basePath: "https://relay.example.com/api/v1/projects/proj-1/skills",
      skillIds: ["cluster-health-check"],
    });
    expect(index.$schema).toBe("https://schemas.agentskills.io/discovery/0.2.0/schema.json");
    expect(index.skills).toHaveLength(1);
    expect(index.skills[0]).toMatchObject({
      name: "cluster-health-check",
      type: "archive",
      version: "1.0.0",
      digest: uploaded.digest,
    });

    const remoteMd = `---\nname: log-triage\ndescription: Correlate application error logs with recent rollouts.\nversion: 2.0.0\n---\n\n# Log Triage\n`;
    const remoteBytes = Buffer.from(remoteMd, "utf8");
    const remoteDigest = `sha256:${createHash("sha256").update(remoteBytes).digest("hex")}`;
    const imported = await service.importSkillsFromRegistry(
      {
        registryUrl: "https://skills.remote.example",
        trustLevel: "TRUSTED_SOURCE",
      },
      {
        owner: "Platform Ops",
        fetcher: (async (url: string | URL) => {
          const href = String(url);
          if (href === "https://skills.remote.example/.well-known/agent-skills/index.json") {
            return new Response(
              JSON.stringify({
                $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
                skills: [
                  {
                    name: "log-triage",
                    type: "skill-md",
                    version: "2.0.0",
                    description: "Correlate application error logs with recent rollouts.",
                    url: "/.well-known/agent-skills/log-triage/SKILL.md",
                    digest: remoteDigest,
                  },
                  {
                    name: "tampered-skill",
                    type: "skill-md",
                    version: "1.0.0",
                    description: "Tampered digest entry.",
                    url: "/.well-known/agent-skills/tampered-skill/SKILL.md",
                    digest: `sha256:${"0".repeat(64)}`,
                  },
                ],
              }),
              { status: 200, headers: { "content-type": "application/json" } },
            );
          }
          return new Response(remoteBytes, { status: 200 });
        }) as typeof fetch,
      },
    );

    expect(imported.imported.map((item) => item.id)).toEqual(["log-triage"]);
    expect(imported.skipped).toHaveLength(1);
    expect(imported.skipped[0]?.name).toBe("tampered-skill");
    expect(imported.skipped[0]?.reason).toMatch(/Digest mismatch/i);
  });

  it("discovers tools directly from the upstream MCP server without LiteLLM", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { id?: number; method?: string };
      if (body.method === "initialize") {
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "mock-mcp", version: "1.0.0" } } }),
          { status: 200, headers: { "content-type": "application/json", "mcp-session-id": "sess-1" } },
        );
      }
      if (body.method === "tools/list") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { tools: [{ name: "search_documents", inputSchema: { type: "object", properties: {} } }] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(null, { status: 202 });
    });
    try {
      const { service, store, litellm } = serviceWithAdapter();
      const created = await service.createMcpServer(connection);

      expect(created.status).toBe("HEALTHY");
      expect(created.tools.map((tool) => tool.name)).toEqual([
        "search_documents",
      ]);
      expect(litellm.registerMcpServer).not.toHaveBeenCalled();
      expect(
        await store.database().mcpToolRecord.count({
          where: { projectId: store.projectId, mcpServerId: created.id },
        }),
      ).toBe(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("keeps the last successful tool snapshot when upstream MCP refresh fails", async () => {
    let discoverCalls = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { id?: number; method?: string };
      if (body.method === "initialize") {
        discoverCalls += 1;
        if (discoverCalls > 1) throw new Error("Upstream MCP endpoint unavailable");
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "mock-mcp", version: "1.0.0" } } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (body.method === "tools/list") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { tools: [{ name: "read_document", inputSchema: { type: "object", properties: {} } }] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(null, { status: 202 });
    });
    try {
      const { service } = serviceWithAdapter();
      const created = await service.createMcpServer(connection);
      const refreshed = await service.discoverMcpServer(created.id);

      expect(refreshed.status).toBe("UNAVAILABLE");
      expect(refreshed.lastDiscoveryError).toContain(
        "Upstream MCP endpoint unavailable",
      );
      expect(refreshed.tools.map((tool) => tool.name)).toEqual(["read_document"]);
      expect(refreshed.lastDiscoveredAt).toBe(created.lastDiscoveredAt);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("reconciles a Catalog MCP Server by refreshing direct upstream tool discovery", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { id?: number; method?: string };
      if (body.method === "initialize") {
        return new Response(
          JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "mock-mcp", version: "1.0.0" } } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (body.method === "tools/list") {
        return new Response(
          JSON.stringify({
            jsonrpc: "2.0",
            id: body.id,
            result: { tools: [{ name: "search_documents", inputSchema: { type: "object", properties: {} } }] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(null, { status: 202 });
    });
    try {
      const { service, litellm } = serviceWithAdapter();
      const created = await service.createMcpServer(connection);
      const reconciled = await service.reconcileMcpServer(created.id);

      expect(reconciled.status).toBe("HEALTHY");
      expect(litellm.updateMcpServer).not.toHaveBeenCalled();
      expect(litellm.registerMcpServer).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("rejects arbitrary stdio commands before they reach the LiteLLM host", async () => {
    const { service, litellm } = serviceWithAdapter();

    await expect(
      service.createMcpServer({
        ...connection,
        name: "Unreviewed local process",
        alias: "unreviewed_process",
        transport: "stdio",
        endpoint: undefined,
        command: "node",
        args: ["malicious.js"],
      }),
    ).rejects.toThrow("reviewed MCP Registry package");
    expect(litellm.registerMcpServer).not.toHaveBeenCalled();
  });

  it("registers a Vector Database as a LiteLLM Vector Store and adds it to the Project Team", async () => {
    const { service, store, litellm } = serviceWithAdapter();
    markEmbeddingReady(store);
    const created = await service.createKnowledgeSource({
      name: "Engineering Handbook",
      description: "Approved engineering standards and operational runbooks.",
      vectorStoreId: "vs_engineering_handbook",
      provider: "openai",
      topK: 8,
      credentialReference: "",
    });

    expect(created.status).toBe("REGISTERED");
    expect(litellm.registerVectorStore).toHaveBeenCalledWith(
      expect.objectContaining({
        vectorStoreId: "vs_engineering_handbook",
        provider: "openai",
        metadata: expect.objectContaining({
          tali_project_id: "individual",
          top_k: 8,
        }),
      }),
    );
    expect(litellm.updateProjectObjectPermissions).toHaveBeenLastCalledWith(
      "team-project",
      { mcpServers: [], vectorStores: ["vs_engineering_handbook"] },
    );
  });

  it("registers the native LiteLLM PGVector connector", async () => {
    const store = createTestStore();
    markEmbeddingReady(store);
    const litellm = adapter();
    const secrets: SecretStore = {
      referenceFor: (projectId, resourceId) => `memory://${projectId}/${resourceId}`,
      put: vi.fn(),
      get: vi.fn(async () => "pgvector-secret"),
      delete: vi.fn(),
    };
    const service = new ResourceCatalogService(
      store,
      new ProjectQuotaService(store, litellm),
      litellm,
      secrets,
    );

    const created = await service.createKnowledgeSource({
      name: "Product documentation",
      description: "Product documentation indexed in PostgreSQL with pgvector.",
      vectorStoreId: "vs_product_docs",
      provider: "pg_vector",
      apiBase: "https://pgvector.example.test",
      topK: 6,
      credentialReference: "k8s://tali/pgvector#API_KEY",
    });

    expect(created.status).toBe("REGISTERED");
    expect(litellm.registerVectorStore).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "pg_vector",
        litellmParams: {
          api_base: "https://pgvector.example.test",
          api_key: "pgvector-secret",
        },
      }),
    );
  });

  it("provisions a built-in PostgreSQL Knowledge Vector Database behind the Control bridge", async () => {
    const store = createTestStore();
    markEmbeddingReady(store);
    const litellm = adapter();
    const service = new ResourceCatalogService(
      store,
      new ProjectQuotaService(store, litellm),
      litellm,
    );

    const created = await service.createKnowledgeSource({
      name: "Engineering knowledge",
      description: "Engineering knowledge stored inside the shared PostgreSQL database.",
      vectorStoreId: "engineering-knowledge",
      provider: "postgresql",
      embeddingModel: "tali/openai/text-embedding-3-small",
      embeddingDimensions: 1536,
      topK: 8,
      credentialReference: "",
    });

    expect(created.status).toBe("REGISTERED");
    await expect(store.database().knowledgeVectorDatabase.findUnique({
      where: { projectId_id: { projectId: store.projectId, id: created.id } },
    })).resolves.toMatchObject({
      vectorStoreId: "engineering-knowledge",
      embeddingDimensions: 1536,
    });
    expect(litellm.registerVectorStore).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "pg_vector",
        metadata: expect.objectContaining({ tali_provider: "postgresql" }),
        litellmParams: expect.objectContaining({
          api_base: "http://localhost:5173/api/internal/vector-stores/individual",
          api_key: expect.any(String),
        }),
      }),
    );
  });

  it("resolves a validated Project embedding model and probes its vector dimensions", async () => {
    const store = createTestStore();
    const createEmbeddings = vi.fn(async () => [[0.1, 0.2, 0.3, 0.4]]);
    const litellm = adapter({ createEmbeddings });
    const now = new Date().toISOString();
    await store.saveProviderAccount({
      id: "nvidia-provider",
      name: "NVIDIA NIM",
      providerKind: "nvidia-nim",
      presetId: "nvidia-nim",
      endpoint: "https://integrate.api.nvidia.com/v1",
      config: { endpoint: "https://integrate.api.nvidia.com/v1" },
      complianceDomain: "GLOBAL",
      endpointRegion: "global",
      crossBorderTransfer: false,
      discoveredModels: ["nvidia/llama-nemotron-embed-1b-v2"],
      status: "VALIDATED",
      checks: [],
      credentialState: "STORED",
      validationMessage: "Ready",
      validatedAt: now,
      createdAt: now,
      updatedAt: now,
    }, JSON.stringify({
      version: 1,
      provider: "nvidia-nim",
      config: { endpoint: "https://integrate.api.nvidia.com/v1" },
      credentials: { apiKey: "nvapi-test" },
    }));
    const deploymentId = "11111111-1111-4111-8111-111111111111";
    await store.saveModelDeployment({
      id: deploymentId,
      providerAccountId: "nvidia-provider",
      modelId: "nvidia/llama-nemotron-embed-1b-v2",
      displayName: "Llama Nemotron Embed 1B v2",
      modelType: "text-embedding",
      capabilities: ["multilingual"],
      inputModalities: ["text"],
      outputModalities: ["embedding"],
      providerPresetId: "nvidia-nim",
      providerName: "NVIDIA NIM",
      endpoint: "https://integrate.api.nvidia.com/v1",
      complianceDomain: "GLOBAL",
      endpointRegion: "global",
      crossBorderTransfer: false,
      litellmModelName: "tali/nvidia/llama-nemotron-embed-1b-v2",
      status: "VALIDATED",
      checks: [],
      validationMessage: "Ready",
      validatedAt: now,
      createdAt: now,
      updatedAt: now,
    });
    const service = new ResourceCatalogService(
      store,
      new ProjectQuotaService(store, litellm),
      litellm,
    );

    const created = await service.createKnowledgeSource({
      name: "NVIDIA engineering knowledge",
      description: "Engineering knowledge embedded through an assigned NVIDIA model.",
      vectorStoreId: "nvidia-engineering-knowledge",
      provider: "postgresql",
      embeddingModelDeploymentId: deploymentId,
      topK: 8,
      credentialReference: "",
    });

    expect(created).toMatchObject({
      embeddingModelDeploymentId: deploymentId,
      embeddingModel: "tali/nvidia/llama-nemotron-embed-1b-v2",
      embeddingDimensions: 4,
      status: "REGISTERED",
    });
    expect(createEmbeddings).toHaveBeenCalledWith(
      "tali/nvidia/llama-nemotron-embed-1b-v2",
      ["TaskLattice embedding dimension probe."],
      "passage",
    );
  });

  it("registers Elasticsearch through the authenticated TaskLattice Relay bridge", async () => {
    const store = createTestStore();
    markEmbeddingReady(store);
    const litellm = adapter();
    const secrets: SecretStore = {
      referenceFor: (projectId, resourceId) => `memory://${projectId}/${resourceId}`,
      put: vi.fn(),
      get: vi.fn(async () => "elastic-api-key"),
      delete: vi.fn(),
    };
    const service = new ResourceCatalogService(
      store,
      new ProjectQuotaService(store, litellm),
      litellm,
      secrets,
    );

    const created = await service.createKnowledgeSource({
      name: "Search knowledge",
      description:
        "Operational knowledge indexed for Elasticsearch semantic search.",
      vectorStoreId: "knowledge-chunks",
      provider: "elasticsearch",
      apiBase: "https://elastic.example.test",
      semanticField: "content_semantic",
      contentField: "content",
      topK: 10,
      credentialReference: "k8s://tali/elasticsearch#API_KEY",
    });

    expect(created.status).toBe("REGISTERED");
    expect(litellm.registerVectorStore).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: "pg_vector",
        metadata: expect.objectContaining({
          tali_provider: "elasticsearch",
        }),
        litellmParams: expect.objectContaining({
          api_base:
            "http://localhost:5173/api/internal/vector-stores/individual",
          api_key: expect.any(String),
        }),
      }),
    );
    expect(secrets.get).not.toHaveBeenCalled();
  });

  it("rejects every Vector Database provider when the Project has no effective embedding model", async () => {
    const { service, litellm } = serviceWithAdapter();

    await expect(service.createKnowledgeSource({
      name: "Missing embedding",
      description: "This Project has no registered or inherited embedding model.",
      vectorStoreId: "missing-embedding",
      provider: "openai",
      topK: 8,
      credentialReference: "",
    })).rejects.toThrow("require a validated text embedding model");
    expect(litellm.registerVectorStore).not.toHaveBeenCalled();
  });

  it("blocks retrieval from an existing Vector Database without an effective embedding model", async () => {
    const { service } = serviceWithAdapter();

    await expect(service.searchVectorDatabase("existing-vectors", {
      query: "test",
      topK: 8,
    })).rejects.toThrow("require a validated text embedding model");
  });

  it("builds real scoped retrieval filters from the persisted metadata schema", async () => {
    const store = createTestStore();
    markEmbeddingReady(store);
    const litellm = adapter();
    const source = await store.saveKnowledgeSourceDefinition({
      id: "research-vectors",
      name: "Research vectors",
      description: "Research documents with typed metadata.",
      vectorStoreId: "research-vectors",
      provider: "postgresql",
      embeddingModel: "tali/openai/text-embedding-3-small",
      embeddingDimensions: 3,
      credentialReference: "",
      status: "REGISTERED",
      lastReconciliationError: null,
      topK: 8,
    });
    const vectors = new KnowledgeVectorDatabase(store, {
      createEmbeddings: vi.fn(async (_model, input) => input.map(() => [0.1, 0.2, 0.3])),
    });
    await vectors.provision(source);
    await store.database().vectorDocument.create({
      data: {
        projectId: store.projectId,
        databaseId: source.id,
        id: "paper-1",
        filename: "paper.pdf",
        directoryPath: "/Research",
        mediaType: "application/pdf",
        byteSize: 1_024,
        contentHash: "sha256:paper",
        status: "READY",
        customMetadata: {
          department: { type: "string", value: "research" },
        },
      },
    });
    const search = vi.spyOn(vectors, "search").mockResolvedValue({
      object: "vector_store.search_results.page",
      search_query: "coordination",
      data: [{
        score: 0.92,
        content: [{ type: "text", text: "Coordination costs can dominate." }],
        file_id: "chunk-3",
        filename: "paper.pdf",
        attributes: {
          document_id: "paper-1",
          file_path: "/Research/paper.pdf",
          page_number: 4,
          chunk_index: 2,
          tali_metadata_department: "research",
        },
      }],
    });
    const secrets: SecretStore = {
      referenceFor: (projectId, resourceId) => `memory://${projectId}/${resourceId}`,
      put: vi.fn(), get: vi.fn(), delete: vi.fn(),
    };
    const service = new ResourceCatalogService(
      store,
      new ProjectQuotaService(store, litellm),
      litellm,
      secrets,
      vectors,
    );

    await expect(service.searchVectorDatabase(source.id, {
      query: "coordination",
      topK: 6,
      folderId: null,
      metadataFilters: [{
        key: "department",
        operator: "eq",
        value: { type: "string", value: "research" },
      }],
    })).resolves.toMatchObject({
      results: [{ documentId: "paper-1", chunkId: "chunk-3", chunkIndex: 2 }],
    });
    expect(search).toHaveBeenCalledWith("research-vectors", {
      query: "coordination",
      max_num_results: 6,
      filters: {
        type: "and",
        filters: [
          { type: "eq", key: "folder_id", value: "root" },
          { type: "eq", key: "tali_metadata_department", value: "research" },
        ],
      },
    });
  });

  it("ships structured four-section system prompts for every built-in Persona", () => {
    expect(developmentResourceCatalog.specializations.length).toBeGreaterThanOrEqual(5);
    for (const persona of developmentResourceCatalog.specializations) {
      expect(persona.systemPrompt).toMatch(/^##\s*Role & Context/m);
      expect(persona.systemPrompt).toMatch(/^##\s*Responsibilities & Workflow/m);
      expect(persona.systemPrompt).toMatch(/^##\s*Guardrails/m);
      expect(persona.systemPrompt).toMatch(/^##\s*Output Format/m);
    }
  });

  it("syncs newly added and upgraded built-in vendor skills into existing Projects", async () => {
    const store = createTestStore();
    await store.deleteSkillDefinition("asd-ste100");
    await store.deleteSkillDefinition("design-taste-frontend");
    const incident = await store.getSkillDefinition("incident-triage");
    expect(incident).toBeDefined();
    await store.saveSkillDefinition({
      ...incident!,
      version: "2.2.0",
      endpoint: "tali+postgresql://skill-artifacts/incident-triage/2.2.0",
    });

    const service = new ResourceCatalogService(store);
    const catalog = await service.catalog();

    expect(catalog.skills.some((s) => s.id === "asd-ste100" && s.version === "0.4.0")).toBe(true);
    expect(catalog.skills.some((s) => s.id === "design-taste-frontend" && s.version === "2.0.0")).toBe(true);
    expect(catalog.skills.find((s) => s.id === "incident-triage")?.version).toBe("3.0.0");
  });
});
