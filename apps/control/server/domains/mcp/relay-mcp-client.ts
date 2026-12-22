import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { FetchLike } from "@modelcontextprotocol/sdk/shared/transport.js";
import { createParser } from "eventsource-parser";
import type { McpServerDefinition, McpToolDefinition } from "@tali/contracts";
import {
  BUILT_IN_CONTROL_PLANE_MCP_ID,
  CONTROL_PLANE_MCP_AUTH_REF_PREFIX,
  controlPlaneMcpBearerToken,
} from "../catalog/control-plane-mcp-auth";
import type { SecretStore } from "../../infra/secrets/secret-store";

const MCP_REQUEST_TIMEOUT_MS = 30_000;
const MCP_CALL_TOOL_TIMEOUT_MS = 60_000;

export async function resolveMcpUpstreamHeaders(
  server: McpServerDefinition,
  secrets: Pick<SecretStore, "get">,
  projectId: string,
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const isBuiltInControlPlane =
    server.id === BUILT_IN_CONTROL_PLANE_MCP_ID &&
    Boolean(server.authReference?.startsWith(CONTROL_PLANE_MCP_AUTH_REF_PREFIX));

  const credential = isBuiltInControlPlane
    ? controlPlaneMcpBearerToken(projectId)
    : server.authReference
      ? await secrets.get(server.authReference)
      : undefined;

  if (credential) {
    switch (server.authType) {
      case "bearer_token":
        headers.Authorization = `Bearer ${credential}`;
        break;
      case "api_key":
        headers["x-api-key"] = credential;
        headers.Authorization = `Bearer ${credential}`;
        break;
      case "basic":
        headers.Authorization = credential.startsWith("Basic ")
          ? credential
          : `Basic ${Buffer.from(credential).toString("base64")}`;
        break;
      case "authorization":
        headers.Authorization = credential;
        break;
      default:
        break;
    }
  }

  for (const entry of server.staticHeaders ?? []) {
    headers[entry.name] = await secrets.get(entry.valueReference);
  }

  return headers;
}

export function extractJsonRpcMessagesFromSse(sseBody: string): unknown[] {
  const messages: unknown[] = [];
  const parser = createParser({
    onEvent(event) {
      const payload = event.data.trim();
      if (!payload || payload === "[DONE]") return;
      try {
        messages.push(JSON.parse(payload));
      } catch {
        // Ignore non-JSON SSE keepalive/event payloads
      }
    },
  });
  parser.feed(sseBody);
  parser.feed("\n\n");
  return messages;
}

function filterToolsArray(
  tools: unknown,
  allowedToolNames: ReadonlySet<string>,
): unknown {
  if (!Array.isArray(tools)) return tools;
  return tools.filter(
    (tool) =>
      Boolean(tool && typeof tool === "object") &&
      typeof (tool as { name?: unknown }).name === "string" &&
      allowedToolNames.has((tool as { name: string }).name),
  );
}

export function filterToolsListJsonPayload(
  payload: unknown,
  allowedToolNames: ReadonlySet<string>,
): unknown {
  if (Array.isArray(payload)) {
    return payload.map((item) => filterToolsListJsonPayload(item, allowedToolNames));
  }
  if (!payload || typeof payload !== "object") return payload;
  const record = payload as Record<string, unknown>;
  if (
    record.result &&
    typeof record.result === "object" &&
    !Array.isArray(record.result) &&
    "tools" in (record.result as Record<string, unknown>)
  ) {
    const result = record.result as Record<string, unknown>;
    return {
      ...record,
      result: {
        ...result,
        tools: filterToolsArray(result.tools, allowedToolNames),
      },
    };
  }
  return payload;
}

export function filterToolsListSseBody(
  sseBody: string,
  allowedToolNames: ReadonlySet<string>,
): string {
  const blocks: string[] = [];
  const parser = createParser({
    onEvent(event) {
      const lines: string[] = [];
      if (event.id !== undefined) lines.push(`id: ${event.id}`);
      if (event.event !== undefined) lines.push(`event: ${event.event}`);
      let data = event.data;
      try {
        const parsed = JSON.parse(event.data.trim()) as unknown;
        data = JSON.stringify(filterToolsListJsonPayload(parsed, allowedToolNames));
      } catch {
        // Leave non-JSON SSE data untouched
      }
      lines.push(`data: ${data}`);
      blocks.push(lines.join("\n"));
    },
  });
  parser.feed(sseBody);
  parser.feed("\n\n");
  return blocks.length ? `${blocks.join("\n\n")}\n\n` : sseBody;
}

function normalizeDiscoveredTool(
  raw: unknown,
  discoveredAt: string,
): McpToolDefinition | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!name) return undefined;
  const inputSchema =
    record.inputSchema &&
    typeof record.inputSchema === "object" &&
    !Array.isArray(record.inputSchema)
      ? (record.inputSchema as Record<string, unknown>)
      : { type: "object", properties: {} };
  const outputSchema =
    record.outputSchema &&
    typeof record.outputSchema === "object" &&
    !Array.isArray(record.outputSchema)
      ? (record.outputSchema as Record<string, unknown>)
      : undefined;
  const description =
    typeof record.description === "string"
      ? record.description.slice(0, 4_000)
      : undefined;
  const title =
    typeof record.title === "string" && record.title.trim()
      ? record.title.trim().slice(0, 200)
      : undefined;
  return {
    name: name.slice(0, 200),
    ...(title ? { title } : {}),
    ...(description !== undefined ? { description } : {}),
    inputSchema,
    ...(outputSchema ? { outputSchema } : {}),
    discoveredAt,
  };
}

async function withUpstreamMcpClient<T>(
  server: McpServerDefinition,
  secrets: Pick<SecretStore, "get">,
  projectId: string,
  fetchImpl: typeof fetch,
  missingEndpointMessage: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  if (!server.endpoint) {
    throw new Error(missingEndpointMessage);
  }
  const authHeaders = await resolveMcpUpstreamHeaders(server, secrets, projectId);
  const transport = new StreamableHTTPClientTransport(new URL(server.endpoint), {
    requestInit: { headers: authHeaders },
    fetch: fetchImpl as FetchLike,
  });
  const client = new Client({ name: "tali-relay", version: "1.0.0" });
  await client.connect(transport, { timeout: MCP_REQUEST_TIMEOUT_MS });
  try {
    return await fn(client);
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function discoverUpstreamMcpTools(
  server: McpServerDefinition,
  secrets: Pick<SecretStore, "get">,
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<McpToolDefinition[]> {
  return withUpstreamMcpClient(
    server,
    secrets,
    projectId,
    fetchImpl,
    `MCP Server "${server.name}" does not have an HTTP endpoint configured for direct discovery.`,
    async (client) => {
      const discoveredAt = new Date().toISOString();
      const tools: McpToolDefinition[] = [];
      let cursor: string | undefined;

      for (let page = 0; page < 20; page += 1) {
        const result = await client.listTools(
          cursor ? { cursor } : undefined,
          { timeout: MCP_REQUEST_TIMEOUT_MS },
        );
        for (const rawTool of result.tools ?? []) {
          const normalized = normalizeDiscoveredTool(rawTool, discoveredAt);
          if (normalized) tools.push(normalized);
        }
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }

      return tools;
    },
  );
}

export async function callUpstreamMcpTool(
  server: McpServerDefinition,
  secrets: Pick<SecretStore, "get">,
  projectId: string,
  toolName: string,
  args: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  return withUpstreamMcpClient(
    server,
    secrets,
    projectId,
    fetchImpl,
    `MCP Server "${server.name}" has no HTTP endpoint configured.`,
    (client) =>
      client.callTool(
        { name: toolName, arguments: args },
        undefined,
        { timeout: MCP_CALL_TOOL_TIMEOUT_MS },
      ),
  );
}
