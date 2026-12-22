import type { AgentGardenEntry, DifyAppMode } from "@tali/contracts";
import { randomUUID } from "node:crypto";

export interface DifyProbeResult {
  ok: boolean;
  appName?: string;
  description?: string;
  inputKeys: string[];
  error?: string;
}

export interface DifyInvokeResult {
  text: string;
  outputs: Record<string, unknown>;
  workflowRunId: string | null;
  conversationId: string | null;
  elapsedMs: number;
}

export function normalizeDifyApiBase(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

export function difyBridgePaths(projectId: string, agentId: string) {
  const base = `/api/v1/projects/${encodeURIComponent(projectId)}/agent-garden/dify/${encodeURIComponent(agentId)}`;
  return {
    agentCardPath: `${base}/agent-card.json`,
    a2aPath: `${base}/a2a`,
  };
}

export function buildDifyAgentCard(input: {
  agent: Pick<AgentGardenEntry, "id" | "name" | "description" | "skills" | "configuration">;
  a2aEndpointUrl: string;
}) {
  const mode = (input.agent.configuration.difyAppMode === "chatflow" ? "chatflow" : "workflow") satisfies DifyAppMode;
  return {
    name: input.agent.name,
    description: input.agent.description,
    url: input.a2aEndpointUrl,
    version: "1.0.0",
    supportedInterfaces: [
      {
        url: input.a2aEndpointUrl,
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      },
    ],
    capabilities: {
      streaming: false,
      pushNotifications: false,
      extendedAgentCard: false,
    },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain", "application/json"],
    skills: input.agent.skills.length
      ? input.agent.skills.map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        tags: skill.tags,
      }))
      : [
        {
          id: `dify-${mode}`,
          name: input.agent.name,
          description: input.agent.description,
          tags: ["dify", mode],
        },
      ],
  };
}

export async function probeDifyApp(
  input: { baseUrl: string; apiKey: string },
  fetchImpl: typeof fetch = fetch,
): Promise<DifyProbeResult> {
  const apiBase = normalizeDifyApiBase(input.baseUrl);
  const headers = { Authorization: `Bearer ${input.apiKey}` };
  try {
    const infoRes = await fetchImpl(`${apiBase}/info`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8_000),
    });
    if (!infoRes.ok) {
      return {
        ok: false,
        inputKeys: [],
        error: `Dify /v1/info returned HTTP ${infoRes.status}. Check the Dify URL and App API Key.`,
      };
    }
    const info = (await infoRes.json().catch(() => ({}))) as {
      name?: unknown;
      description?: unknown;
    };

    const inputKeys: string[] = [];
    const paramsRes = await fetchImpl(`${apiBase}/parameters`, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null);
    if (paramsRes?.ok) {
      const params = (await paramsRes.json().catch(() => ({}))) as {
        user_input_form?: Array<Record<string, { variable?: unknown }>>;
      };
      for (const field of params.user_input_form ?? []) {
        for (const spec of Object.values(field)) {
          if (typeof spec?.variable === "string" && spec.variable.trim()) {
            inputKeys.push(spec.variable.trim());
          }
        }
      }
    }

    return {
      ok: true,
      ...(typeof info.name === "string" && info.name.trim() ? { appName: info.name.trim() } : {}),
      ...(typeof info.description === "string" && info.description.trim()
        ? { description: info.description.trim() }
        : {}),
      inputKeys,
    };
  } catch (error) {
    return {
      ok: false,
      inputKeys: [],
      error: error instanceof Error ? error.message : "Could not reach Dify API.",
    };
  }
}

export async function invokeDifyWorkflow(
  input: {
    baseUrl: string;
    apiKey: string;
    appMode: DifyAppMode;
    inputKey: string;
    outputKey?: string;
    message: string;
    userId: string;
    conversationId?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<DifyInvokeResult> {
  const apiBase = normalizeDifyApiBase(input.baseUrl);
  const startedAt = Date.now();

  if (input.appMode === "chatflow") {
    const response = await fetchImpl(`${apiBase}/chat-messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inputs: {},
        query: input.message,
        response_mode: "blocking",
        user: input.userId,
        ...(input.conversationId ? { conversation_id: input.conversationId } : {}),
      }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Dify chatflow returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 240)}` : ""}`);
    }
    const payload = (await response.json()) as {
      answer?: unknown;
      conversation_id?: unknown;
      message_id?: unknown;
    };
    const text = typeof payload.answer === "string" ? payload.answer : JSON.stringify(payload);
    return {
      text,
      outputs: { answer: text },
      workflowRunId: typeof payload.message_id === "string" ? payload.message_id : null,
      conversationId: typeof payload.conversation_id === "string" ? payload.conversation_id : null,
      elapsedMs: Date.now() - startedAt,
    };
  }

  const response = await fetchImpl(`${apiBase}/workflows/run`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      inputs: { [input.inputKey || "query"]: input.message },
      response_mode: "blocking",
      user: input.userId,
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Dify workflow returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 240)}` : ""}`);
  }
  const payload = (await response.json()) as {
    workflow_run_id?: unknown;
    data?: {
      status?: unknown;
      outputs?: Record<string, unknown>;
      error?: unknown;
    };
  };
  if (payload.data?.status === "failed") {
    throw new Error(
      typeof payload.data.error === "string" && payload.data.error
        ? `Dify workflow failed: ${payload.data.error}`
        : "Dify workflow execution failed.",
    );
  }
  const outputs = (payload.data?.outputs && typeof payload.data.outputs === "object")
    ? payload.data.outputs
    : {};
  let text = "";
  if (input.outputKey && outputs[input.outputKey] !== undefined) {
    const selected = outputs[input.outputKey];
    text = typeof selected === "string" ? selected : JSON.stringify(selected);
  } else {
    const firstString = Object.values(outputs).find((v): v is string => typeof v === "string" && v.trim().length > 0);
    text = firstString ?? JSON.stringify(outputs);
  }

  return {
    text,
    outputs,
    workflowRunId: typeof payload.workflow_run_id === "string" ? payload.workflow_run_id : null,
    conversationId: null,
    elapsedMs: Date.now() - startedAt,
  };
}

function extractA2aText(params: unknown): string {
  if (!params || typeof params !== "object") return "";
  const message = (params as { message?: { parts?: Array<{ text?: unknown; kind?: unknown }> } }).message;
  if (!message?.parts || !Array.isArray(message.parts)) return "";
  return message.parts
    .map((part) => (typeof part?.text === "string" ? part.text : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
}

/**
 * Translates an A2A JSON-RPC `SendMessage`, `message/send`, or `tasks/send` call
 * into a Dify Workflow or Chatflow invocation and returns a standard A2A result.
 */
export async function handleDifyA2aJsonRpc(
  input: {
    rpcBody: unknown;
    difyBaseUrl: string;
    apiKey: string;
    appMode: DifyAppMode;
    inputKey: string;
    outputKey?: string;
    userId: string;
  },
  fetchImpl: typeof fetch = fetch,
) {
  const rpc = (input.rpcBody && typeof input.rpcBody === "object")
    ? (input.rpcBody as { id?: string | number | null; method?: string; params?: unknown })
    : {};
  const id = rpc.id ?? null;
  const method = rpc.method ?? "";
  if (method !== "SendMessage" && method !== "message/send" && method !== "tasks/send") {
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unsupported A2A method: ${method || "unknown"}` },
    };
  }
  const text = extractA2aText(rpc.params);
  if (!text) {
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32602, message: "A2A message must contain at least one text part." },
    };
  }
  try {
    const result = await invokeDifyWorkflow(
      {
        baseUrl: input.difyBaseUrl,
        apiKey: input.apiKey,
        appMode: input.appMode,
        inputKey: input.inputKey,
        ...(input.outputKey ? { outputKey: input.outputKey } : {}),
        message: text,
        userId: input.userId,
      },
      fetchImpl,
    );
    const taskId = result.workflowRunId ?? randomUUID();
    return {
      jsonrpc: "2.0",
      id,
      result: {
        id: taskId,
        kind: "task",
        status: {
          state: "completed",
          timestamp: new Date().toISOString(),
          message: {
            kind: "message",
            messageId: randomUUID(),
            role: "agent",
            parts: [{ kind: "text", text: result.text }],
          },
        },
        artifacts: [
          {
            artifactId: randomUUID(),
            name: "dify-output",
            parts: [
              { kind: "text", text: result.text },
              { kind: "data", data: result.outputs },
            ],
          },
        ],
      },
    };
  } catch (error) {
    return {
      jsonrpc: "2.0",
      id,
      error: {
        code: -32000,
        message: error instanceof Error ? error.message : "Dify bridge invocation failed.",
      },
    };
  }
}
