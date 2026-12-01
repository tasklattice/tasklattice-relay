import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createTools } from "./index.mjs";

const origin = "http://bridge.project.svc.cluster.local:8080";
const config = { bridgeUrl: origin, instanceId: "instance-a" };
const token = "openshell:resolve:env:v2_TALI_PROJECT_RUNTIME_BRIDGE_TOKEN";
const environment = { TALI_PROJECT_RUNTIME_BRIDGE_TOKEN: token };
const peer = { id: "specialist-a", name: "Specialist", description: "Project specialist", skills: [], timeoutSeconds: 120 };
const json = value => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
const decoded = result => JSON.parse(result.content[0].text);

function fixture() {
  const calls = [], events = [];
  let available = true;
  const tools = createTools(config, { environment, onDispatch: event => events.push(event),
    async fetchImplementation(url, options) {
      calls.push({ url, ...options });
      if (url.includes("/v1/agents?")) return json({ data: available ? [{ ...peer, auth: { token: "do-not-return" }, url: "https://outside.example" }] : [] });
      if (url.endsWith("/agent-card.json")) return json({ name: peer.name, skills: [] });
      const payload = JSON.parse(options.body);
      return json({ jsonrpc: "2.0", id: payload.id, result: { task: { id: "remote-task", status: { state: "TASK_STATE_COMPLETED" },
        artifacts: [{ parts: [{ text: "DELEGATION_OK" }] }] } } });
    },
  });
  return { calls, events, tools: Object.fromEntries(tools.map(tool => [tool.name, tool])), unavailable: () => { available = false; } };
}

test("declares startup activation and every registered tool in the OpenClaw manifest", () => {
  const manifest = JSON.parse(readFileSync(new URL('./openclaw.plugin.json', import.meta.url), 'utf8'));
  assert.equal(manifest.activation.onStartup, true);
  assert.deepEqual(manifest.contracts.tools, Object.keys(fixture().tools));
});

test("discovers and calls only Instance-scoped Project peers with opaque credentials", async () => {
  const { tools, calls, events } = fixture();
  assert.deepEqual(decoded(await tools.a2a_list.execute("list", {})).agents, [peer]);
  assert.equal(decoded(await tools.a2a_discover.execute("card", { agent: peer.id })).agent_card.name, "Specialist");
  const result = decoded(await tools.a2a_call.execute("send", { agent: peer.id, message: "Review this task", context_id: "context-a" }));
  assert.equal(result.result.task.id, "remote-task");
  await tools.a2a_get_task.execute("poll", { agent: peer.id, task_id: "remote-task" });
  const sends = calls.filter(call => call.body).map(call => JSON.parse(call.body));
  assert.deepEqual(sends.map(call => call.method), ["SendMessage", "GetTask"]);
  assert.equal(sends[0].params.message.contextId, "context-a");
  assert.deepEqual(sends[1].params, { id: "remote-task" });
  assert(calls.every(call => call.url.startsWith(origin + "/v1/") && call.redirect === "error"
    && call.headers.authorization === `Bearer ${token}`));
  assert.deepEqual(events.map(event => event.event), ["started", "completed", "started", "completed"]);
  assert(!JSON.stringify(events).includes("Review this task"));
});

test("refreshes registry membership before every dispatch and refuses arbitrary destinations", async () => {
  const { tools, calls, unavailable } = fixture();
  await tools.a2a_list.execute("list", {});
  unavailable();
  await assert.rejects(tools.a2a_call.execute("send", { agent: peer.id, message: "task" }), /Unknown or unavailable/);
  await assert.rejects(tools.a2a_discover.execute("card", { agent: "https://outside.example" }), /Invalid A2A agent/);
  assert(!calls.some(call => call.body));
});

test("rejects external bridge origins, invalid identities and literal credentials", () => {
  for (const bridgeUrl of ["https://outside.example", origin + "/other", "http://user:secret@bridge.project.svc.cluster.local"])
    assert.throws(() => createTools({ ...config, bridgeUrl }, { environment }));
  assert.throws(() => createTools({ ...config, instanceId: "../other" }, { environment }), /Invalid A2A coordinator/);
  assert.throws(() => createTools(config, { environment: { TALI_PROJECT_RUNTIME_BRIDGE_TOKEN: "literal-secret" } }), /endpoint-bound/);
});

test("bounds responses and hides transport errors and remote JSON-RPC error details", async () => {
  for (const response of [new Response("redirect", { status: 302 }), new Response("not json"),
    new Response("x".repeat(1024 * 1024 + 1), { headers: { "content-type": "application/json" } }), json({ data: null })]) {
    const tools = createTools(config, { environment, fetchImplementation: async () => response });
    await assert.rejects(tools[0].execute("list", {}));
  }
  const tools = createTools(config, { environment, fetchImplementation: async () => { throw new Error("literal-secret http://private-host"); } });
  await assert.rejects(tools[0].execute("list", {}), error => !/literal-secret|private-host/.test(error.message));
  const failed = createTools(config, { environment, fetchImplementation: async url => url.includes("/v1/agents?")
    ? json({ data: [peer] }) : json({ jsonrpc: "2.0", id: "wrong", error: { message: "literal-secret" } }) });
  await assert.rejects(failed[2].execute("call", { agent: peer.id, message: "task" }), error => !error.message.includes("literal-secret"));
});
