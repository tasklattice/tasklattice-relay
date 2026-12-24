import {
  MCP_REGISTRY_SERVER_SCHEMA_URL,
  mcpRegistryListResponseSchema,
  mcpRegistryServerResponseSchema,
  type CreateMcpServerDefinitionInput,
  type DiscoverMcpRegistryInput,
  type McpRegistryListResponse,
  type McpRegistryPackage,
  type McpRegistryServer,
  type McpRegistryServerResponse,
  type McpServerDefinition,
} from "@tali/contracts";

export const RELAY_META_KEY = "io.tasklattice/relay";
export const OFFICIAL_REGISTRY_META_KEY = "io.modelcontextprotocol.registry/official";

export interface RelayMcpRegistryMeta {
  category?: string;
  logo?: string;
  defaultAuthType?: CreateMcpServerDefinitionInput["authType"];
  alias?: string;
  status?: McpServerDefinition["status"];
  toolCount?: number;
  projectId?: string;
  internalNetworkOnly?: boolean;
}

export function readRelayRegistryMeta(
  entry: McpRegistryServer | McpRegistryServerResponse,
): RelayMcpRegistryMeta {
  const response = mcpRegistryServerResponseSchema.safeParse(entry);
  const server = response.success ? response.data.server : entry;
  const raw = (server._meta as Record<string, unknown> | undefined)?.[RELAY_META_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  return raw as RelayMcpRegistryMeta;
}

export function resolveStdioCommandFromPackage(
  pkg: McpRegistryPackage,
): { command: string; args: string[] } | null {
  if (pkg.transport.type !== "stdio") return null;
  const runtimeHint = pkg.runtimeHint?.trim();
  const explicitArgs = (pkg.packageArguments ?? [])
    .flatMap((arg) => {
      if (arg.type === "named" && arg.name) {
        return arg.value !== undefined ? [arg.name, arg.value] : [arg.name];
      }
      return arg.value !== undefined ? [arg.value] : [];
    });

  if (runtimeHint === "uvx" || pkg.registryType === "pypi") {
    const args = explicitArgs.length > 0 ? explicitArgs : [pkg.identifier];
    return { command: runtimeHint || "uvx", args };
  }
  if (runtimeHint === "npx" || pkg.registryType === "npm") {
    const args = explicitArgs.length > 0 ? explicitArgs : ["-y", pkg.identifier];
    return { command: runtimeHint || "npx", args };
  }
  return null;
}

/**
 * Curated built-in MCP presets authored natively in the Official MCP Registry
 * v0.1 `server.json` format. Selecting one creates a Project-owned LiteLLM MCP
 * Server and Team permission binding.
 */
export const builtInMcpRegistryServers: McpRegistryServerResponse[] = [
  {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name: "com.cloudflare/docs-mcp",
      title: "Cloudflare Documentation",
      description: "Search Cloudflare product and platform documentation.",
      version: "1.0.0",
      repository: {
        url: "https://github.com/cloudflare/mcp-server-cloudflare",
        source: "github",
      },
      remotes: [
        {
          type: "streamable-http",
          url: "https://docs.mcp.cloudflare.com/mcp",
        },
      ],
      _meta: {
        [RELAY_META_KEY]: {
          category: "Technical",
          logo: "cloudflare",
          defaultAuthType: "none",
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        isLatest: true,
      },
    },
  },
  {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name: "com.context7/docs-mcp",
      title: "Context7 Documentation",
      description: "Resolve libraries and query up-to-date technical documentation.",
      version: "1.0.0",
      repository: {
        url: "https://github.com/upstash/context7",
        source: "github",
      },
      remotes: [
        {
          type: "streamable-http",
          url: "https://mcp.context7.com/mcp",
        },
      ],
      _meta: {
        [RELAY_META_KEY]: {
          category: "Technical",
          logo: "context7",
          defaultAuthType: "none",
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        isLatest: true,
      },
    },
  },
  {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name: "ai.devin/deepwiki",
      title: "DeepWiki Public Repositories",
      description: "Read and ask questions about GitHub repositories.",
      version: "1.0.0",
      websiteUrl: "https://docs.devin.ai/work-with-devin/deepwiki-mcp",
      remotes: [
        {
          type: "streamable-http",
          url: "https://mcp.deepwiki.com/mcp",
        },
      ],
      _meta: {
        [RELAY_META_KEY]: {
          category: "Technical",
          logo: "deepwiki",
          defaultAuthType: "none",
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        isLatest: true,
      },
    },
  },
  {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name: "io.github/github-mcp-server",
      title: "GitHub",
      description: "Work with repositories, issues, pull requests, code, and GitHub Actions.",
      version: "1.0.0",
      repository: {
        url: "https://github.com/github/github-mcp-server",
        source: "github",
      },
      remotes: [
        {
          type: "streamable-http",
          url: "https://api.githubcopilot.com/mcp/",
        },
      ],
      _meta: {
        [RELAY_META_KEY]: {
          category: "Technical",
          logo: "github",
          defaultAuthType: "oauth2",
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        isLatest: true,
      },
    },
  },
  {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name: "org.jupyter/jupyterhub-mcp",
      title: "JupyterHub MCP",
      description: "Connect directly to a JupyterHub user server exposing the Jupyter MCP Streamable HTTP endpoint.",
      version: "2.2.7",
      repository: {
        url: "https://github.com/datalayer/jupyter-mcp-server",
        source: "github",
      },
      remotes: [
        {
          type: "streamable-http",
          url: "https://jupyterhub.example.com/user/alice/mcp",
        },
      ],
      _meta: {
        [RELAY_META_KEY]: {
          category: "Technical",
          logo: "jupyter",
          alias: "jupyterhub",
          defaultAuthType: "bearer_token",
          internalNetworkOnly: true,
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        isLatest: true,
      },
    },
  },
  {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name: "com.atlassian/rovo-mcp-server",
      title: "Atlassian (Jira & Confluence)",
      description: "Search and update Jira work items, Confluence pages, and Compass resources.",
      version: "1.0.0",
      websiteUrl: "https://support.atlassian.com/atlassian-rovo-mcp-server/",
      remotes: [
        {
          type: "streamable-http",
          url: "https://mcp.atlassian.com/v1/mcp/authv2",
        },
      ],
      _meta: {
        [RELAY_META_KEY]: {
          category: "General",
          logo: "atlassian",
          defaultAuthType: "oauth2",
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        isLatest: true,
      },
    },
  },
  {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name: "io.modelcontextprotocol/postgresql",
      title: "PostgreSQL",
      description: "Inspect PostgreSQL schemas and run explicitly governed database queries.",
      version: "1.0.0",
      websiteUrl: "https://registry.modelcontextprotocol.io/",
      packages: [
        {
          registryType: "pypi",
          identifier: "postgresql-mcp",
          runtimeHint: "uvx",
          transport: { type: "stdio" },
          packageArguments: [{ type: "positional", value: "postgresql-mcp" }],
        },
      ],
      _meta: {
        [RELAY_META_KEY]: {
          category: "Technical",
          logo: "postgresql",
          defaultAuthType: "none",
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        isLatest: true,
      },
    },
  },
  {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name: "io.modelcontextprotocol/mysql",
      title: "MySQL",
      description: "Inspect MySQL schemas and execute queries through a Project-scoped connection.",
      version: "1.0.0",
      websiteUrl: "https://registry.modelcontextprotocol.io/",
      packages: [
        {
          registryType: "npm",
          identifier: "@benborla29/mcp-server-mysql",
          runtimeHint: "npx",
          transport: { type: "stdio" },
          packageArguments: [
            { type: "positional", value: "-y" },
            { type: "positional", value: "@benborla29/mcp-server-mysql" },
          ],
        },
      ],
      _meta: {
        [RELAY_META_KEY]: {
          category: "Technical",
          logo: "mysql",
          defaultAuthType: "none",
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        isLatest: true,
      },
    },
  },
  {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name: "io.redis/mcp-redis",
      title: "Redis",
      description: "Inspect and manage Redis data structures, streams, JSON, and search indexes.",
      version: "1.0.0",
      repository: {
        url: "https://github.com/redis/mcp-redis",
        source: "github",
      },
      packages: [
        {
          registryType: "pypi",
          identifier: "redis-mcp-server",
          runtimeHint: "uvx",
          transport: { type: "stdio" },
          packageArguments: [
            { type: "positional", value: "--from" },
            { type: "positional", value: "redis-mcp-server@latest" },
            { type: "positional", value: "redis-mcp-server" },
          ],
        },
      ],
      _meta: {
        [RELAY_META_KEY]: {
          category: "Technical",
          logo: "redis",
          defaultAuthType: "none",
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        isLatest: true,
      },
    },
  },
];

function slugifyServerSegment(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "mcp-server";
}

export function canonicalRegistryServerName(server: McpServerDefinition): string {
  if (server.templateId && /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(server.templateId)) {
    return server.templateId;
  }
  const segment = slugifyServerSegment(server.alias || server.name || server.id);
  return `io.tasklattice/${segment}`;
}

export function toMcpRegistryServerResponse(
  server: McpServerDefinition,
  projectId?: string,
): McpRegistryServerResponse {
  const name = canonicalRegistryServerName(server);
  const remotes: McpRegistryServer["remotes"] =
    (server.transport === "http" || server.transport === "sse") && server.endpoint
      ? [
          {
            type: server.transport === "http" ? "streamable-http" : "sse",
            url: server.endpoint,
            ...(server.authType !== "none"
              ? {
                  headers: [
                    {
                      name: "Authorization",
                      isRequired: true,
                      isSecret: true,
                    },
                  ],
                }
              : {}),
          },
        ]
      : undefined;

  const packages: McpRegistryServer["packages"] =
    server.transport === "stdio" && server.command
      ? [
          {
            registryType: server.command === "npx" ? "npm" : "pypi",
            identifier: server.args[server.args.length - 1] ?? server.alias ?? server.id,
            runtimeHint: server.command,
            transport: { type: "stdio" },
            packageArguments: server.args.map((value) => ({
              type: "positional" as const,
              value,
            })),
          },
        ]
      : undefined;

  const updatedAt = server.lastDiscoveredAt
    ?? server.lastDiscoveryAttemptAt
    ?? new Date(0).toISOString();

  return {
    server: {
      $schema: MCP_REGISTRY_SERVER_SCHEMA_URL,
      name,
      title: server.name,
      description: server.description || `${server.name} MCP Server`,
      version: "1.0.0",
      ...(server.sourceUrl ? { websiteUrl: server.sourceUrl } : {}),
      ...(remotes ? { remotes } : {}),
      ...(packages ? { packages } : {}),
      _meta: {
        [RELAY_META_KEY]: {
          category: server.category,
          alias: server.alias,
          status: server.status,
          toolCount: server.tools.length,
          defaultAuthType: server.authType,
          internalNetworkOnly: server.internalNetworkOnly,
          ...(projectId ? { projectId } : {}),
        } satisfies RelayMcpRegistryMeta,
      },
    },
    _meta: {
      [OFFICIAL_REGISTRY_META_KEY]: {
        status: "active",
        publishedAt: updatedAt,
        updatedAt,
        isLatest: true,
      },
    },
  };
}

export interface ListMcpRegistryQuery {
  search?: string;
  version?: string;
  updated_since?: string;
  limit?: number;
  cursor?: string;
}

export function listProjectMcpRegistryServers(
  servers: readonly McpServerDefinition[],
  query: ListMcpRegistryQuery = {},
  projectId?: string,
): McpRegistryListResponse {
  const search = query.search?.trim().toLowerCase();
  const versionFilter = query.version?.trim();
  const updatedSinceMs = query.updated_since
    ? Date.parse(query.updated_since)
    : Number.NaN;
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  const offset = query.cursor ? Math.max(0, Number.parseInt(query.cursor, 10) || 0) : 0;

  let entries = servers.map((server) => toMcpRegistryServerResponse(server, projectId));

  if (search) {
    entries = entries.filter(({ server }) =>
      `${server.name} ${server.title ?? ""} ${server.description}`.toLowerCase().includes(search),
    );
  }
  if (versionFilter && versionFilter !== "latest") {
    entries = entries.filter(({ server }) => server.version === versionFilter);
  }
  if (!Number.isNaN(updatedSinceMs)) {
    entries = entries.filter((entry) => {
      const official = (entry._meta?.[OFFICIAL_REGISTRY_META_KEY] as { updatedAt?: string } | undefined);
      const ts = official?.updatedAt ? Date.parse(official.updatedAt) : 0;
      return !Number.isNaN(ts) && ts >= updatedSinceMs;
    });
  }

  const page = entries.slice(offset, offset + limit);
  const nextCursor = offset + limit < entries.length ? String(offset + limit) : undefined;

  return {
    servers: page,
    metadata: {
      count: page.length,
      ...(nextCursor ? { nextCursor } : {}),
    },
  };
}

export function getProjectMcpRegistryServerVersion(
  servers: readonly McpServerDefinition[],
  serverName: string,
  version: string,
  projectId?: string,
): McpRegistryServerResponse | undefined {
  const normalizedName = serverName.trim().toLowerCase();
  const match = servers
    .map((server) => toMcpRegistryServerResponse(server, projectId))
    .find(({ server }) => server.name.toLowerCase() === normalizedName);
  if (!match) return undefined;
  if (version !== "latest" && match.server.version !== version) return undefined;
  return match;
}

export function registryServerToCreateInput(
  entry: McpRegistryServer,
): CreateMcpServerDefinitionInput {
  const relayMeta = readRelayRegistryMeta(entry);
  const remote = entry.remotes?.[0];
  const pkg = entry.packages?.[0];
  const aliasSource = entry.name.split("/").pop() ?? entry.name;
  const alias = (relayMeta.alias ?? aliasSource).replace(/[^a-zA-Z0-9_]/g, "_");
  const base = {
    templateId: entry.name,
    name: entry.title?.trim() || entry.name,
    alias,
    description: entry.description,
    category: relayMeta.category?.trim() || "Registry",
    authReference: "",
    sourceUrl: entry.repository?.url ?? entry.websiteUrl,
    args: [] as string[],
    environment: [] as CreateMcpServerDefinitionInput["environment"],
    accessGroups: [] as string[],
    allowedTools: [] as string[],
    readOnlyTools: [] as string[],
    extraHeaders: [] as string[],
    staticHeaders: [] as CreateMcpServerDefinitionInput["staticHeaders"],
    internalNetworkOnly: relayMeta.internalNetworkOnly ?? false,
  };

  if (remote) {
    const requiresAuthHeader = (remote.headers ?? []).some(
      (header) => header.isSecret || header.name.toLowerCase() === "authorization",
    );
    const authType = relayMeta.defaultAuthType
      ?? (requiresAuthHeader ? "bearer_token" : "none");
    return {
      ...base,
      transport: remote.type === "sse" ? "sse" : "http",
      endpoint: remote.url,
      authType,
      ...(authType === "oauth2" ? { oauth: { flow: "authorization_code" as const } } : {}),
    };
  }

  if (pkg) {
    const resolved = resolveStdioCommandFromPackage(pkg);
    if (!resolved) {
      throw new Error(
        `Unsupported MCP Registry package transport for ${entry.name}: ${pkg.transport.type}.`,
      );
    }
    return {
      ...base,
      transport: "stdio",
      command: resolved.command,
      args: resolved.args,
      authType: relayMeta.defaultAuthType ?? "none",
    };
  }

  throw new Error(
    `MCP Registry entry ${entry.name} declares neither remotes nor supported packages.`,
  );
}

export function resolveMcpRegistryServersUrl(
  rawRegistryUrl: string,
  options: { search?: string; limit?: number } = {},
): URL {
  const parsed = new URL(rawRegistryUrl.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("MCP Registry URL must use http or https.");
  }
  const trimmedPath = parsed.pathname.replace(/\/+$/, "");
  if (!trimmedPath.endsWith("/v0.1/servers")) {
    parsed.pathname = trimmedPath.endsWith("/v0.1")
      ? `${trimmedPath}/servers`
      : `${trimmedPath}/v0.1/servers`;
  }
  if (options.search?.trim()) {
    parsed.searchParams.set("search", options.search.trim());
  }
  if (options.limit) {
    parsed.searchParams.set("limit", String(options.limit));
  }
  return parsed;
}

export async function fetchExternalMcpRegistry(
  input: DiscoverMcpRegistryInput,
  fetchImpl: typeof fetch = fetch,
): Promise<McpRegistryListResponse> {
  const targetUrl = resolveMcpRegistryServersUrl(input.registryUrl, {
    ...(input.search ? { search: input.search } : {}),
    limit: input.limit,
  });
  const response = await fetchImpl(targetUrl.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(
      `MCP Registry returned HTTP ${response.status} from ${targetUrl.origin}${targetUrl.pathname}.`,
    );
  }
  const payload = await response.json();
  return mcpRegistryListResponseSchema.parse(payload);
}
