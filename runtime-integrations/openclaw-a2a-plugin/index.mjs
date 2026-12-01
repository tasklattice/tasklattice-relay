import { randomUUID } from "node:crypto";

const MAX_BYTES = 1024 * 1024;
const identifier = /^[a-zA-Z0-9_-]{1,160}$/;
const reference = /^openshell:resolve:env:(?:v[0-9]{1,20}|s[a-f0-9]{64})_TALI_PROJECT_RUNTIME_BRIDGE_TOKEN$/;

function requireId(value, field) {
  if (typeof value !== "string" || !identifier.test(value)) throw new Error(`Invalid A2A ${field}.`);
  return value;
}

function bridgeOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== "http:" || !url.hostname.endsWith(".svc.cluster.local")
    || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("A2A requires an internal Runtime Bridge Service root.");
  }
  return url.origin;
}

export function createTools(config, { environment = process.env, fetchImplementation = globalThis.fetch, onDispatch = () => {} } = {}) {
  const origin = bridgeOrigin(config.bridgeUrl);
  const instanceId = requireId(config.instanceId, "coordinator");
  const token = environment.TALI_PROJECT_RUNTIME_BRIDGE_TOKEN;
  if (!reference.test(token ?? "")) throw new Error("A2A requires an endpoint-bound Runtime Bridge reference.");

  async function request(path, payload, timeout = 10_000) {
    let response;
    let raw;
    try {
      const signal = AbortSignal.timeout(timeout);
      response = await fetchImplementation(origin + path, {
        method: payload === undefined ? "GET" : "POST", redirect: "error", signal,
        headers: { accept: "application/json", authorization: `Bearer ${token}`,
          "A2A-Version": "1.0", ...(payload === undefined ? {} : { "content-type": "application/json" }) },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      if (!response.headers.get("content-type")?.includes("json")) throw new Error("non-JSON response");
      if (Number(response.headers.get("content-length")) > MAX_BYTES) throw new Error("response too large");
      const reader = response.body?.getReader();
      if (!reader) throw new Error("empty response");
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BYTES) { await reader.cancel(); throw new Error("response too large"); }
        chunks.push(value);
      }
      raw = Buffer.concat(chunks).toString("utf8");
    } catch (error) {
      // Network errors can contain credentials or private URLs; only emit known diagnostics.
      const message = error instanceof Error && /^(HTTP \d{3}|non-JSON response|response too large|empty response)$/.test(error.message)
        ? error.message : "request failed or timed out";
      throw new Error(`Project A2A ${message}.`);
    }
    try { return JSON.parse(raw); } catch { throw new Error("Project A2A returned invalid JSON."); }
  }

  async function peers() {
    const document = await request(`/v1/agents?coordinatorInstanceId=${encodeURIComponent(instanceId)}`);
    if (!Array.isArray(document?.data)) throw new Error("Project A2A returned an invalid agent registry.");
    return document.data.map(peer => {
      requireId(peer?.id, "agent");
      if (typeof peer.name !== "string" || typeof peer.description !== "string" || !Array.isArray(peer.skills)) {
        throw new Error("Project A2A returned an invalid agent registry.");
      }
      return { id: peer.id, name: peer.name, description: peer.description, skills: peer.skills,
        timeoutSeconds: Math.min(120, Math.max(1, Number(peer.timeoutSeconds) || 120)) };
    });
  }

  async function peerPath(agent) {
    requireId(agent, "agent");
    // Refresh on every operation so removed/unready peers cannot survive in a cache.
    const peer = (await peers()).find(candidate => candidate.id === agent);
    if (!peer) throw new Error("Unknown or unavailable Project A2A agent; use a2a_list first.");
    return { peer, path: `/v1/a2a/coordinators/${encodeURIComponent(instanceId)}/agents/${encodeURIComponent(agent)}` };
  }

  async function rpc(agent, method, params) {
    const { peer, path } = await peerPath(agent);
    const id = randomUUID();
    onDispatch({ event: "started", agent, method, requestId: id });
    try {
      const document = await request(path, { jsonrpc: "2.0", id, method, params }, peer.timeoutSeconds * 1000);
      if (document?.jsonrpc !== "2.0" || document.id !== id || document.error || !("result" in document)) {
        throw new Error("Project A2A returned a failed or mismatched JSON-RPC response.");
      }
      onDispatch({ event: "completed", agent, method, requestId: id });
      return { agent, request_id: id, result: document.result };
    } catch (error) {
      onDispatch({ event: "failed", agent, method, requestId: id });
      throw error;
    }
  }

  const agent = { type: "string", description: "Project agent id returned by a2a_list." };
  const tool = (name, description, properties, required, execute) => ({
    name, label: name, description,
    parameters: { type: "object", properties, required, additionalProperties: false },
    async execute(_callId, args) {
      const result = await execute(args);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    },
  });
  return [
    tool("a2a_list", "List READY, callable A2A agents in this Relay Project. No credentials are returned.", {}, [],
      async () => ({ agents: await peers() })),
    tool("a2a_discover", "Read a Project agent's A2A Agent Card before delegating work.", { agent }, ["agent"],
      async args => { const { path } = await peerPath(args.agent); return { agent: args.agent, agent_card: await request(path + "/.well-known/agent-card.json") }; }),
    tool("a2a_call", "Delegate a bounded text task to a Project A2A agent. If the task is still working, use a2a_get_task to poll it.",
      { agent, message: { type: "string", minLength: 1, maxLength: 65536 }, context_id: { type: "string", maxLength: 128 } }, ["agent", "message"],
      async args => {
        if (typeof args.message !== "string" || !args.message.trim() || Buffer.byteLength(args.message) > 65536) throw new Error("Invalid A2A message.");
        if (args.context_id !== undefined && (typeof args.context_id !== "string" || !/^[a-zA-Z0-9._:-]{1,128}$/.test(args.context_id))) throw new Error("Invalid A2A context_id.");
        return rpc(args.agent, "SendMessage", { message: { messageId: randomUUID(), role: "ROLE_USER", parts: [{ text: args.message }],
          ...(args.context_id ? { contextId: args.context_id } : {}) } });
      }),
    tool("a2a_get_task", "Poll a previously dispatched Project A2A task by its returned remote task id.",
      { agent, task_id: { type: "string", minLength: 1, maxLength: 256 } }, ["agent", "task_id"],
      async args => {
        if (typeof args.task_id !== "string" || !args.task_id.trim() || args.task_id.length > 256) throw new Error("Invalid A2A task_id.");
        return rpc(args.agent, "GetTask", { id: args.task_id });
      }),
  ];
}

export default {
  id: "tali-a2a", name: "Relay Project A2A",
  register(api) {
    for (const tool of createTools(api.pluginConfig, {
      onDispatch: event => api.logger.info(`Project A2A ${JSON.stringify(event)}`),
    })) api.registerTool(tool);
  },
};
