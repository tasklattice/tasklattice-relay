import { mcpServerDefinitionSchema, type McpServerDefinition } from "@tali/contracts";
import { getControlConfig } from "../../infra/config/control-config";
import type { PrismaClient } from "../../infra/generated/prisma/client";
import { createSecretStore, type SecretStore } from "../../infra/secrets/secret-store";
import { ProjectStore } from "../projects/project-store";
import { discoverUpstreamMcpTools } from "./relay-mcp-client";

export interface BuiltinMcpReconcileResult {
  registered: number;
  discovered: number;
  serverIds: string[];
}

function resolveProjectEndpoint(template: string, projectId: string): string {
  return template.replaceAll("{projectId}", encodeURIComponent(projectId));
}

/**
 * Declaratively registers all configured standalone built-in MCP servers
 * (`builtin_mcp_servers` in `control.toml`) into a Project's MCP catalog and
 * runs best-effort standard MCP Streamable HTTP `tools/list` discovery.
 *
 * Every built-in MCP (Control Plane, K8s read-only, Argo CD, Argo Workflows)
 * uses the exact same external HTTP MCP contract as user-registered servers.
 */
export async function ensureBuiltinMcpServers(
  database: PrismaClient,
  projectId: string,
  options?: {
    secrets?: Pick<SecretStore, "get">;
    discover?: typeof discoverUpstreamMcpTools;
    skipDiscovery?: boolean;
  },
): Promise<BuiltinMcpReconcileResult> {
  const configured = getControlConfig().builtin_mcp_servers;
  if (!configured.length) {
    return { registered: 0, discovered: 0, serverIds: [] };
  }

  const store = new ProjectStore(projectId, database);
  const secrets = options?.secrets ?? createSecretStore();
  const discover = options?.discover ?? discoverUpstreamMcpTools;
  const existingServers = await store.listMcpServerDefinitions();
  const byId = new Map(existingServers.map((server) => [server.id, server]));

  let registered = 0;
  let discovered = 0;
  const serverIds: string[] = [];

  for (const spec of configured) {
    const endpoint = resolveProjectEndpoint(spec.endpoint, projectId);
    const existing = byId.get(spec.id);
    let current: McpServerDefinition;

    if (!existing) {
      current = mcpServerDefinitionSchema.parse({
        id: spec.id,
        litellmServerId: `${spec.id}-${projectId}`,
        name: spec.name,
        alias: spec.alias,
        description: spec.description,
        category: spec.category,
        transport: "http",
        endpoint,
        args: [],
        environment: [],
        authType: spec.auth_type,
        authReference: spec.auth_reference,
        accessGroups: [],
        allowedTools: [],
        readOnlyTools: [],
        extraHeaders: [],
        staticHeaders: [],
        internalNetworkOnly: spec.internal_network_only,
        status: "UNCHECKED",
        tools: [],
        lastDiscoveryAttemptAt: null,
        lastDiscoveredAt: null,
        lastDiscoveryError: null,
      });
      await store.saveMcpServerDefinition(current);
      registered += 1;
    } else if (
      existing.endpoint !== endpoint
      || existing.authType !== spec.auth_type
      || existing.authReference !== spec.auth_reference
    ) {
      current = await store.saveMcpServerDefinition({
        ...existing,
        endpoint,
        authType: spec.auth_type,
        authReference: spec.auth_reference,
        internalNetworkOnly: spec.internal_network_only,
      });
    } else {
      current = existing;
    }

    serverIds.push(current.id);

    if (!options?.skipDiscovery && (current.status !== "HEALTHY" || current.tools.length === 0)) {
      const attemptedAt = new Date().toISOString();
      try {
        const tools = await discover(current, secrets, projectId);
        await store.saveMcpDiscovery(current.id, {
          status: "HEALTHY",
          attemptedAt,
          discoveredAt: new Date().toISOString(),
          tools,
        });
        discovered += 1;
      } catch {
        // External standalone MCP pod may still be starting during boot; leave
        // registration intact so UI/reconcile can discover once reachable.
      }
    }
  }

  return { registered, discovered, serverIds };
}
