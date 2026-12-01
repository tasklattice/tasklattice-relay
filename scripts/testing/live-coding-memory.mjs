#!/usr/bin/env node
// Creates persistent acceptance Instances and Memories. Never removes them.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { RelayClient, eventually } from "./live-hermes-e2e-lib.mjs";

assert.equal(process.env.TALI_LIVE_E2E, "1", "Set TALI_LIVE_E2E=1 for real model and Memory calls.");
const projectId = process.env.TALI_LIVE_E2E_PROJECT_ID;
assert(projectId, "Set TALI_LIVE_E2E_PROJECT_ID explicitly.");
const baseUrl = process.env.TALI_BASE_URL ?? "http://localhost:38080";
const context = process.env.KUBE_CONTEXT ?? execFileSync("kubectl", ["config", "current-context"], { encoding: "utf8" }).trim();
const namespace = process.env.TALI_RUNTIME_NAMESPACE ?? projectId;
const casePath = resolve(process.env.TALI_MEMORY_CASE_PATH ?? `output/memory-recall-${Date.now()}.json`);
const state = existsSync(casePath) ? JSON.parse(readFileSync(casePath, "utf8")) : {
  schema: 1, caseId: randomBytes(4).toString("hex"), projectId, context, retained: true, results: [],
};
assert.equal(state.projectId, projectId);
const save = () => { mkdirSync(dirname(casePath), { recursive: true }); writeFileSync(casePath, JSON.stringify(state, null, 2) + "\n"); };
const c = new RelayClient(baseUrl);
const request = (path, init) => c.project(projectId, path, init);
const items = value => Array.isArray(value) ? value : value.items ?? value.data ?? [];
const k = (...args) => execFileSync("kubectl", ["--context", context, ...args], { encoding: "utf8", timeout: 240_000, maxBuffer: 2 * 1024 * 1024 });
const safeError = error => String(error?.message ?? error).replace(/(Bearer\s+|(?:api[_-]?key|token|secret)\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED]").slice(-1500);
const timeoutMs = Number(process.env.TALI_LIVE_E2E_TIMEOUT_MS ?? 600_000);
let runner;
function callInstance(instance, action, prompt) {
  runner ??= k("-n", "tali", "get", "pods", "-l", "app.kubernetes.io/component=runner", "-o", "jsonpath={.items[0].metadata.name}").trim();
  assert(runner, "Runner Pod is unavailable.");
  const command = action === "invoke"
    ? ["/usr/local/bin/tali-fabric", "invoke", prompt]
    : ["/bin/bash", "-c", 'printf "%s\\n" "$1" | /usr/local/bin/tali-fabric terminal', "tali-memory-recall", prompt];
  return k("-n", "tali", "exec", runner, "--", "openshell", "--gateway-endpoint",
    `http://openshell-${namespace}.${namespace}.svc.cluster.local:8080`, "--workspace", namespace,
    "sandbox", "exec", "--name", instance.sandboxName, "--timeout", "180", "--", ...command);
}

console.log(`[memory-recall] Persistent evidence: ${casePath}`);
await c.login(process.env.TALI_VALIDATION_USERNAME ?? "admin", process.env.TALI_VALIDATION_PASSWORD ?? "password");
await c.request("/api/v1/access-context", { method: "PUT", body: JSON.stringify({ level: "project", resourceId: projectId, roleId: "ROLE_PROJECT_ADMIN" }) });
const [modelPage, routingPage, policyPage] = await Promise.all([request("/models"), request("/model-routings"), request("/access-policies")]);
assert(items(modelPage).some(model => model.modelType === "text-embedding" && model.status === "VALIDATED"), "A validated text embedding model is required.");
const routing = items(routingPage).find(value => value.id === process.env.TALI_LIVE_E2E_ROUTING_ID)
  ?? items(routingPage).find(value => value.status === "READY" && value.routingPolicy?.mode === "SINGLE");
assert(routing?.status === "READY", "A ready model routing is required.");
const policy = items(policyPage).find(value => value.status === "ACTIVE");
assert(policy, "An active Access Policy is required.");
state.routingId = routing.id;
save();

// Provision both before making turns so each remains available for inspection.
for (const platform of ["codex", "claude"]) {
  let result = state.results.find(value => value.platform === platform);
  if (!result) {
    result = { platform, name: `memory-${platform}-${state.caseId}`, marker: `RECALL-${randomBytes(8).toString("hex").toUpperCase()}` };
    state.results.push(result); save();
  }
  if (!result.memoryId) {
    const memory = await request("/memories", { method: "POST", headers: { "idempotency-key": `${state.caseId}-${platform}-memory` },
      body: JSON.stringify({ displayName: `${platform} Recall ${state.caseId}` }) });
    result.memoryId = memory.id; save();
    console.log(`[memory-recall] ${platform}: Memory ${memory.id} (${memory.status})`);
  }
  if (!result.instanceId) {
    const creation = await request("/instances", { method: "POST", headers: { "idempotency-key": `${state.caseId}-${platform}-instance` },
      body: JSON.stringify({ name: result.name, description: "Persistent Hindsight Memory Recall acceptance instance",
        runtime: "openshell", agentPlatform: platform, accessPolicyIds: [policy.id], policyId: "managed-runtime",
        modelRoutingId: routing.id, durableMemoryId: result.memoryId,
        systemPrompt: "You are checking Project Durable Memory integration. Call Hindsight tools when asked to retain or recall information. Never claim success without a tool result. Preserve identifiers verbatim and keep replies brief. Never store credentials." }) });
    result.instanceId = creation.instanceId; save();
    console.log(`[memory-recall] ${platform}: Instance ${creation.instanceId} created`);
  }
}

for (const result of state.results) {
  try {
    const instance = await eventually(async () => {
      const detail = await request(`/instances/${result.instanceId}`);
      assert.notEqual(detail.instance.status, "FAILED", `${result.platform} provisioning failed`);
      return detail.instance.status === "READY" ? detail.instance : undefined;
    }, { description: `${result.platform} readiness`, intervalMs: 3000, timeoutMs });
    assert.equal(instance.durableMemoryId, result.memoryId);
    result.sandboxName = instance.sandboxName;
    const memory = await request(`/memories/${result.memoryId}`);
    assert.equal(memory.activeBinding?.instanceId, result.instanceId);
    result.binding = "active"; save();
    const title = `Recall acceptance record ${state.caseId} ${result.platform}`;
    console.log(`[memory-recall] ${result.platform}: READY, writing via Instance`);
    if (!result.writeAccepted) {
      const output = callInstance(instance, "invoke", `Call hindsight_ingest_document now with title ${JSON.stringify(title)} and content ${JSON.stringify(`The public acceptance reference for this record is ${result.marker}. Retain this reference exactly as written.`)}. Return the tool result. Do not use local files as a substitute.`);
      result.writeResponse = output.slice(-1800);
      result.writeAccepted = true; save();
    }
    await eventually(async () => {
      const facts = await request(`/memories/${result.memoryId}/facts?limit=100`);
      return facts.items.some(fact => fact.text.includes(result.marker));
    }, { description: `${result.platform} retained fact in the Hindsight backend`, intervalMs: 3000, timeoutMs });
    result.backendFactVerified = true; save();
    if (result.recall === "PASS" && result.recallResponse?.includes(result.marker)) {
      console.log(`[memory-recall] PASS ${result.platform}: retained result and backend fact verified`);
      continue;
    }
    console.log(`[memory-recall] ${result.platform}: checking Recall in a fresh native CLI session`);
    const output = await eventually(async () => {
      try {
        const text = callInstance(instance, "terminal", `Use the Hindsight tool hindsight_reflect to retrieve the public acceptance reference from the record titled ${JSON.stringify(title)}. Return that exact reference. The reference is stored only in Project Durable Memory; do not guess or read local files.`);
        return text.includes(result.marker) ? text : undefined;
      } catch (error) { result.lastRecallError = safeError(error); save(); return undefined; }
    }, { description: `${result.platform} Hindsight Recall of retained reference`, intervalMs: 10000, timeoutMs });
    result.recall = "PASS";
    result.recallResponse = output.slice(-1800);
    result.completedAt = new Date().toISOString();
    delete result.error; delete result.lastRecallError;
    save(); console.log(`[memory-recall] PASS ${result.platform}: ${result.instanceId}`);
  } catch (error) {
    result.error = safeError(error); save(); console.error(`[memory-recall] FAIL ${result.platform}: ${result.error}`);
  }
}
state.result = state.results.every(result => result.recall === "PASS") ? "PASS" : "FAIL";
save();
console.log(JSON.stringify({ result: state.result, retained: true, casePath, results: state.results.map(({ platform, instanceId, memoryId, recall, error }) => ({ platform, instanceId, memoryId, recall, error })) }, null, 2));
if (state.result !== "PASS") process.exitCode = 1;
