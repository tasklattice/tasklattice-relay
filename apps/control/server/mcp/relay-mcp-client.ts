import type { McpServerDefinition, McpToolDefinition } from "@tali/contracts";
import {
  BUILT_IN_CONTROL_PLANE_MCP_ID,
  CONTROL_PLANE_MCP_AUTH_REF_PREFIX,
  controlPlaneMcpBearerToken,
} from "../catalog/control-plane-mcp-auth";
import type { SecretStore } from "../secrets/secret-store";

const MCP_PROTOCOL_VERSION = "2025-03-26";
const MCP_REQUEST_TIMEOUT_MS = 30_000;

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
    const value = await secrets.get(entry.valueReference);
    headers[entry.name] = value;
  }

  return headers;
}

export function extractJsonRpcMessagesFromSse(sseBody: string): unknown[] {
  const messages: unknown[] = [];
  const blocks = sseBody.split(/\r?\n\r?\n/);
  for (const block of blocks) {
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (!dataLines.length) continue;
    const payload = dataLines.join("\n").trim();
    if (!payload || payload === "[DONE]") continue;
    try {
      messages.push(JSON.parse(payload));
    } catch {
      // Ignore non-JSON SSE keepalive/event payloads
    }
  }
  return messages;
}

async function parseMcpRpcResponse(
  response: Response,
  expectedId?: string | number,
): Promise<Record<string, unknown>> {
  const contentType = response.headers.get("content-type") ?? "";
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(
      `Upstream MCP server returned HTTP ${response.status}: ${raw.slice(0, 400)}`,
    );
  }
  if (!raw.trim()) return {};

  const candidates: unknown[] = contentType.includes("text/event-stream")
    ? extractJsonRpcMessagesFromSse(raw)
    : (() => {
        const parsed = JSON.parse(raw) as unknown;
        return Array.isArray(parsed) ? parsed : [parsed];
      })();

  const matched =
    expectedId !== undefined
      ? candidates.find(
          (item): item is Record<string, unknown> =>
            Boolean(item && typeof item === "object") &&
            (item as Record<string, unknown>).id === expectedId,
        )
      : undefined;

  const message =
    matched ??
    (candidates.find(
      (item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object") &&
        ("result" in (item as Record<string, unknown>) ||
          "error" in (item as Record<string, unknown>)),
    ) ?? {});

  if (message.error && typeof message.error === "object") {
    const err = message.error as { code?: unknown; message?: unknown };
    throw new Error(
      `MCP RPC error (${String(err.code ?? "unknown")}): ${String(err.message ?? "Unknown error")}`,
    );
  }
  return message;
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
  return sseBody
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const lines = block.split(/\r?\n/);
      const dataLines: string[] = [];
      const otherLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        } else if (line.length > 0) {
          otherLines.push(line);
        }
      }
      if (!dataLines.length) return block;
      const rawData = dataLines.join("\n").trim();
      try {
        const parsed = JSON.parse(rawData) as unknown;
        const filtered = filterToolsListJsonPayload(parsed, allowedToolNames);
        return [...otherLines, `data: ${JSON.stringify(filtered)}`].join("\n");
      } catch {
        return block;
      }
    })
    .join("\n\n");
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

export async function discoverUpstreamMcpTools(
  server: McpServerDefinition,
  secrets: Pick<SecretStore, "get">,
  projectId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<McpToolDefinition[]> {
  if (!server.endpoint) {
    throw new Error(
      `MCP Server "${server.name}" does not have an HTTP endpoint configured for direct discovery.`,
    );
  }
  const authHeaders = await resolveMcpUpstreamHeaders(server, secrets, projectId);
  const baseHeaders: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...authHeaders,
  };

  // 1. Initialize MCP session
  const initResponse = await fetchImpl(server.endpoint, {
    method: "POST",
    headers: baseHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "tali-relay", version: "1.0.0" },
      },
    }),
    signal: AbortSignal.timeout(MCP_REQUEST_TIMEOUT_MS),
  });
  await parseMcpRpcResponse(initResponse, 1);

  const sessionId = initResponse.headers.get("mcp-session-id");
  const sessionHeaders: Record<string, string> = {
    ...baseHeaders,
    ...(sessionId ? { "mcp-session-id": sessionId } : {}),
  };

  // 2. Send notifications/initialized (best-effort; some stateless servers ignore it)
  await fetchImpl(server.endpoint, {
    method: "POST",
    headers: sessionHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);

  // 3. Paginated tools/list
  const discoveredAt = new Date().toISOString();
  const tools: McpToolDefinition[] = [];
  let cursor: string | undefined;
  let requestId = 2;

  for (let page = 0; page < 20; page += 1) {
    const listResponse = await fetchImpl(server.endpoint, {
      method: "POST",
      headers: sessionHeaders,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: requestId,
        method: "tools/list",
        params: cursor ? { cursor } : {},
      }),
      signal: AbortSignal.timeout(MCP_REQUEST_TIMEOUT_MS),
    });
    const message = await parseMcpRpcResponse(listResponse, requestId);
    requestId += 1;
    const result = (message.result ?? {}) as {
      tools?: unknown[];
      nextCursor?: string;
    };
    for (const rawTool of result.tools ?? []) {
      const normalized = normalizeDiscoveredTool(rawTool, discoveredAt);
      if (normalized) tools.push(normalized);
    }
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }

  return tools;
}

export async function callUpstreamMcpTool(
  server: McpServerDefinition,
  secrets: Pick<SecretStore, "get">,
  projectId: string,
  toolName: string,
  args: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
  if (!server.endpoint) {
    throw new Error(`MCP Server "${server.name}" has no HTTP endpoint configured.`);
  }
  const authHeaders = await resolveMcpUpstreamHeaders(server, secrets, projectId);
  const baseHeaders: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...authHeaders,
  };

  const initResponse = await fetchImpl(server.endpoint, {
    method: "POST",
    headers: baseHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "tali-relay", version: "1.0.0" },
      },
    }),
    signal: AbortSignal.timeout(MCP_REQUEST_TIMEOUT_MS),
  });
  await parseMcpRpcResponse(initResponse, 1);

  const sessionId = initResponse.headers.get("mcp-session-id");
  const sessionHeaders: Record<string, string> = {
    ...baseHeaders,
    ...(sessionId ? { "mcp-session-id": sessionId } : {}),
  };

  const callResponse = await fetchImpl(server.endpoint, {
    method: "POST",
    headers: sessionHeaders,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: toolName, arguments: args },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const message = await parseMcpRpcResponse(callResponse, 2);
  return message.result;
}
