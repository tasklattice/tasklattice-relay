import type {
  AccessPolicy,
  AccessPolicyDecision,
  AccessPolicyServerRule,
  Instance as Agent,
  McpServerDefinition,
} from "@tali/contracts";
import { AccessPolicyStore } from "../access-policies/access-policy-store";
import {
  filterToolsListJsonPayload,
  filterToolsListSseBody,
  resolveMcpUpstreamHeaders,
} from "../mcp/relay-mcp-client";
import { ProjectStore } from "../projects/project-store";
import { createSecretStore, type SecretStore } from "../secrets/secret-store";

export interface RuntimeBoundMcpServer {
  id: string;
  key: string;
  name: string;
  alias: string;
  description: string;
  transport: string;
  allowedToolCount: number;
}

function resolvedDecision(
  rule: AccessPolicyServerRule,
  toolName: string,
): Exclude<AccessPolicyDecision, "INHERIT"> {
  const decision = rule.tools.find((t) => t.toolName === toolName)?.decision;
  return !decision || decision === "INHERIT" ? rule.defaultDecision : decision;
}

/**
 * Evaluates whether a specific tool on an MCP Server is allowed for an Agent
 * based on its active Access Policies and the server's allowedTools ceiling.
 */
export function isToolAllowedByPolicies(
  agent: Pick<Agent, "accessPolicyIds">,
  server: McpServerDefinition,
  policies: AccessPolicy[],
  toolName: string,
): boolean {
  if (server.allowedTools.length > 0 && !server.allowedTools.includes(toolName)) {
    return false;
  }
  const activePolicies = policies.filter(
    (policy) =>
      policy.status === "ACTIVE" && agent.accessPolicyIds.includes(policy.id),
  );
  const rules = activePolicies.flatMap((policy) =>
    policy.serverRules.filter((rule) => rule.mcpServerId === server.id),
  );
  if (!rules.length) return false;
  const decisions = rules.map((rule) => resolvedDecision(rule, toolName));
  return !decisions.includes("DENY") && decisions.includes("ALLOW");
}

export function allowedToolNamesForServer(
  agent: Pick<Agent, "accessPolicyIds">,
  server: McpServerDefinition,
  policies: AccessPolicy[],
  candidateToolNames?: readonly string[],
): Set<string> {
  const names = candidateToolNames ?? server.tools.map((t) => t.name);
  const allowed = new Set<string>();
  for (const name of names) {
    if (isToolAllowedByPolicies(agent, server, policies, name)) {
      allowed.add(name);
    }
  }
  return allowed;
}

function sanitizeServerKey(raw: string): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "mcp-server";
}

function jsonRpcErrorResponse(
  id: unknown,
  code: number,
  message: string,
  status = 200,
): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code, message },
    }),
    {
      status,
      headers: { "content-type": "application/json" },
    },
  );
}

export class ProjectMcpGatewayService {
  private readonly store: ProjectStore;
  private readonly policies: AccessPolicyStore;
  private readonly secrets: SecretStore;
  private readonly fetchImpl: typeof fetch;

  constructor(
    readonly projectId: string,
    dependencies: {
      store?: ProjectStore;
      policies?: AccessPolicyStore;
      secrets?: SecretStore;
      fetchImpl?: typeof fetch;
    } = {},
  ) {
    this.store = dependencies.store ?? new ProjectStore(projectId);
    this.policies = dependencies.policies ?? new AccessPolicyStore(projectId);
    this.secrets = dependencies.secrets ?? createSecretStore();
    this.fetchImpl = dependencies.fetchImpl ?? fetch;
  }

  async listBoundServers(instanceId: string): Promise<RuntimeBoundMcpServer[]> {
    const agent = await this.store.get(instanceId);
    if (!agent) throw new Error("Agent Instance not found.");
    const boundIds = new Set(agent.mcpServerIds ?? []);
    if (!boundIds.size) return [];

    const [servers, policies] = await Promise.all([
      this.store.listMcpServerDefinitions(),
      this.policies.list(),
    ]);

    const usedKeys = new Set<string>();
    const results: RuntimeBoundMcpServer[] = [];
    for (const server of servers) {
      if (!boundIds.has(server.id)) continue;
      if (!server.endpoint) continue;
      const baseKey = sanitizeServerKey(server.alias || server.name || server.id);
      let key = baseKey;
      let suffix = 2;
      while (usedKeys.has(key)) {
        key = `${baseKey}-${suffix}`;
        suffix += 1;
      }
      usedKeys.add(key);
      const allowed = allowedToolNamesForServer(agent, server, policies);
      results.push({
        id: server.id,
        key,
        name: server.name,
        alias: server.alias,
        description: server.description,
        transport: server.transport,
        allowedToolCount: allowed.size,
      });
    }
    return results;
  }

  async proxyRequest(
    instanceId: string,
    serverId: string,
    request: Request,
  ): Promise<Response> {
    const agent = await this.store.get(instanceId);
    if (!agent) {
      return jsonRpcErrorResponse(null, -32001, "Agent Instance not found.", 404);
    }
    if (!(agent.mcpServerIds ?? []).includes(serverId)) {
      return jsonRpcErrorResponse(
        null,
        -32003,
        `MCP Server "${serverId}" is not bound to this Agent.`,
        403,
      );
    }

    const [server, policies] = await Promise.all([
      this.store.getMcpServerDefinition(serverId),
      this.policies.list(),
    ]);
    if (!server || !server.endpoint) {
      return jsonRpcErrorResponse(
        null,
        -32001,
        `MCP Server "${serverId}" was not found or has no HTTP endpoint.`,
        404,
      );
    }

    const upstreamHeaders = await resolveMcpUpstreamHeaders(
      server,
      this.secrets,
      this.projectId,
    );
    const forwardHeaders = new Headers(upstreamHeaders);
    const accept = request.headers.get("accept");
    forwardHeaders.set("accept", accept || "application/json, text/event-stream");
    const sessionId = request.headers.get("mcp-session-id");
    if (sessionId) forwardHeaders.set("mcp-session-id", sessionId);
    const protocolVersion = request.headers.get("mcp-protocol-version");
    if (protocolVersion) forwardHeaders.set("mcp-protocol-version", protocolVersion);

    const method = request.method.toUpperCase();
    let rawBody: string | undefined;
    let isToolsListRequest = false;

    if (method === "POST") {
      forwardHeaders.set(
        "content-type",
        request.headers.get("content-type") || "application/json",
      );
      rawBody = await request.text();
      if (rawBody.trim()) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          return jsonRpcErrorResponse(null, -32700, "Invalid JSON-RPC payload.", 400);
        }
        const messages = Array.isArray(parsed) ? parsed : [parsed];
        for (const msg of messages) {
          if (!msg || typeof msg !== "object") continue;
          const rpc = msg as {
            id?: unknown;
            method?: unknown;
            params?: { name?: unknown };
          };
          if (rpc.method === "tools/list") {
            isToolsListRequest = true;
          }
          if (rpc.method === "tools/call") {
            const toolName =
              typeof rpc.params?.name === "string" ? rpc.params.name : "";
            if (
              !toolName ||
              !isToolAllowedByPolicies(agent, server, policies, toolName)
            ) {
              return jsonRpcErrorResponse(
                rpc.id,
                -32003,
                `Tool "${toolName || "unknown"}" is denied by Agent Access Policy.`,
                200,
              );
            }
          }
        }
      }
    }

    const upstreamResponse = await this.fetchImpl(server.endpoint, {
      method,
      headers: forwardHeaders,
      ...(rawBody !== undefined ? { body: rawBody } : {}),
      signal: AbortSignal.timeout(120_000),
    });

    const responseHeaders = new Headers();
    const contentType = upstreamResponse.headers.get("content-type");
    if (contentType) responseHeaders.set("content-type", contentType);
    const upstreamSessionId = upstreamResponse.headers.get("mcp-session-id");
    if (upstreamSessionId) responseHeaders.set("mcp-session-id", upstreamSessionId);
    responseHeaders.set("cache-control", "no-store");

    if (!isToolsListRequest || !upstreamResponse.ok) {
      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        headers: responseHeaders,
      });
    }

    // Filter tools/list response dynamically against live Access Policies + ceiling.
    const responseText = await upstreamResponse.text();
    const evaluateAllowed = (toolNames: string[]) =>
      allowedToolNamesForServer(agent, server, policies, toolNames);

    if (contentType?.includes("text/event-stream")) {
      const candidateNames = collectToolNamesFromSse(responseText);
      const allowed = evaluateAllowed(candidateNames);
      const filteredSse = filterToolsListSseBody(responseText, allowed);
      return new Response(filteredSse, {
        status: upstreamResponse.status,
        headers: responseHeaders,
      });
    }

    try {
      const parsed = JSON.parse(responseText) as unknown;
      const candidateNames = collectToolNamesFromJson(parsed);
      const allowed = evaluateAllowed(candidateNames);
      const filtered = filterToolsListJsonPayload(parsed, allowed);
      return new Response(JSON.stringify(filtered), {
        status: upstreamResponse.status,
        headers: responseHeaders,
      });
    } catch {
      return new Response(responseText, {
        status: upstreamResponse.status,
        headers: responseHeaders,
      });
    }
  }
}

function collectToolNamesFromJson(payload: unknown): string[] {
  const names: string[] = [];
  const items = Array.isArray(payload) ? payload : [payload];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const result = (item as { result?: { tools?: unknown[] } }).result;
    if (!result || !Array.isArray(result.tools)) continue;
    for (const tool of result.tools) {
      if (tool && typeof tool === "object" && typeof (tool as { name?: unknown }).name === "string") {
        names.push((tool as { name: string }).name);
      }
    }
  }
  return names;
}

function collectToolNamesFromSse(sseBody: string): string[] {
  const names: string[] = [];
  for (const block of sseBody.split(/\r?\n\r?\n/)) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart());
    if (!dataLines.length) continue;
    try {
      const parsed = JSON.parse(dataLines.join("\n").trim()) as unknown;
      names.push(...collectToolNamesFromJson(parsed));
    } catch {
      // ignore
    }
  }
  return names;
}
