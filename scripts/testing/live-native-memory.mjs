#!/usr/bin/env node
// Isolated Kubernetes acceptance for the real Relay Runner and all three Harness images.
// No embedding provider is installed. The local HTTP fixture rejects embeddings.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { parse, stringify } from "yaml";
import { deleteOmitSupplementalGroupsPolicy, ensureOmitSupplementalGroupsPolicy } from "../check-openshell-nodes.mjs";

const context = process.env.KUBE_CONTEXT
  || execFileSync("kubectl", ["config", "current-context"], { encoding: "utf8" }).trim();
const namespace = `tali-native-${Date.now()}`;
const runnerImage = "ghcr.io/tasklattice/tali-openshell-runner:dev";
const token = "native-memory-acceptance-local-token";
const results = [];
const k = (...args) => execFileSync("kubectl", ["--context", context, "-n", namespace, ...args],
  { encoding: "utf8", timeout: 180_000, maxBuffer: 4 * 1024 * 1024 });
const helm = (...args) => execFileSync("helm", ["--kube-context", context, "-n", namespace, ...args],
  { encoding: "utf8", timeout: 360_000 });
const apply = (object) => execFileSync("kubectl", ["--context", context, "-n", namespace, "apply", "-f", "-"],
  { input: JSON.stringify(object), encoding: "utf8" });
const cli = (...args) => k("exec", "native-runner", "--", "openshell",
  "--gateway-endpoint", `http://${namespace}-openshell:8080`, "--workspace", "default", ...args);
const shell = (name, command) => cli("sandbox", "exec", "--name", name, "--timeout", "90", "--", "bash", "-lc", command);
function request(path, method = "GET", payload) {
  const code = `const r=await fetch(process.argv[1],{method:process.argv[2],headers:{authorization:process.argv[3],"content-type":"application/json"},...(process.argv[4]?{body:process.argv[4]}:{})}); const t=await r.text(); if(!r.ok)throw Error(t); console.log(t);`;
  return JSON.parse(k("exec", "native-runner", "--", "node", "--input-type=module", "-e", code,
    `http://127.0.0.1:9090${path}`, method, `Bearer ${token}`, payload ? JSON.stringify(payload) : ""));
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fixtures = String.raw`
const http=require("node:http"); let embeddings=0, completions=0;
http.createServer(async(req,res)=>{
  let raw=""; for await(const c of req)raw+=c;
  const body=raw?JSON.parse(raw):{};
  res.setHeader("content-type","application/json");
  if(req.url.includes("embeddings")){embeddings++;res.statusCode=400;res.end(JSON.stringify({error:"No embedding model is configured"}));return;}
  if(req.url==="/stats"){res.end(JSON.stringify({embeddings,completions}));return;}
  if(req.url.endsWith("/models")){res.end(JSON.stringify({object:"list",data:[{id:"native-test-chat",object:"model"}]}));return;}
  if(req.url.endsWith("/responses")){
    completions++;
    const item={id:"msg_native",type:"message",role:"assistant",status:"completed",content:[{type:"output_text",text:"NATIVE_MEMORY_READY",annotations:[]}]};
    const response={id:"resp_native",object:"response",created_at:1,status:"completed",model:body.model,output:[item],usage:{input_tokens:1,output_tokens:1,total_tokens:2,input_tokens_details:{cached_tokens:0}}};
    const events=[{type:"response.created",response:{...response,status:"in_progress",output:[]}},{type:"response.output_item.added",output_index:0,item:{...item,status:"in_progress"}},{type:"response.output_text.delta",item_id:item.id,output_index:0,content_index:0,delta:"NATIVE_MEMORY_READY"},{type:"response.output_item.done",output_index:0,item},{type:"response.completed",response}];
    res.setHeader("content-type","text/event-stream");res.end(events.map((e,i)=>'event: '+e.type+'\ndata: '+JSON.stringify({...e,sequence_number:i})+'\n\n').join(''));return;
  }
  if(req.url.endsWith("/chat/completions")){
    completions++;
    const message={role:"assistant",content:"NATIVE_MEMORY_READY"};
    if(body.stream){res.setHeader("content-type","text/event-stream");res.end('data: '+JSON.stringify({id:"chatcmpl-native",object:"chat.completion.chunk",created:1,model:body.model,choices:[{index:0,delta:message,finish_reason:null}]})+'\n\ndata: '+JSON.stringify({id:"chatcmpl-native",object:"chat.completion.chunk",created:1,model:body.model,choices:[{index:0,delta:{},finish_reason:"stop"}]})+'\n\ndata: [DONE]\n\n');return;}
    res.end(JSON.stringify({id:"chatcmpl-native",object:"chat.completion",created:1,model:body.model,choices:[{index:0,message,finish_reason:"stop"}],usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2}}));return;
  }
  res.end(JSON.stringify({ok:true}));
}).listen(8080,"0.0.0.0");`;

const nodeMode = execFileSync(process.execPath, ["scripts/check-openshell-nodes.mjs", "--mode", context], { encoding: "utf8" }).trim();

// Reuse the cluster owner's controller; never install a competing controller.
const sandboxCrd = JSON.parse(k("get", "crd", "sandboxes.agents.x-k8s.io", "-o", "json"));
assert(sandboxCrd.spec.versions.some((version) => version.name === "v1beta1" && version.served),
  "Install Agent Sandbox v1.0.2 first: npm run helm:deploy:agent-sandbox");
k("create", "namespace", namespace);
let compatPolicyName = "";
let passed = false;
try {
  if (nodeMode === "omit-policy") {
    compatPolicyName = await ensureOmitSupplementalGroupsPolicy(context, namespace);
  }
  console.log(`[native-memory] Installing test Gateway in ${namespace}`);
  helm("upgrade", "--install", namespace, ".helm-dependencies/openshell",
    "--set", "gateway.image.tag=0.1.10", "--set", "supervisor.image.tag=0.1.10",
    "--set", "sandboxRuntime.image.tag=0.1.10",
    "--set", "server.disableTls=true", "--set", "server.auth.allowUnauthenticatedUsers=true",
    "--set-json", JSON.stringify({
      "openshell": { version: 2 }, "openshell.gateway": { enable_gateway_service_routing: true },
      "openshell.drivers.kubernetes": { sandbox_uid: 10001, sandbox_gid: 10001, allow_driver_config: true },
    }).replace(/^/, "gatewayConfig="),
    "--set", "server.telemetryEnabled=false", "--set", "server.sandboxImagePullPolicy=IfNotPresent",
    "--set", "server.workspaceDefaultStorageSize=1Gi", "--set", "service.type=ClusterIP", "--wait", "--timeout", "5m");
  apply({ apiVersion: "v1", kind: "Pod", metadata: { name: "native-model", labels: { app: "native-model" } },
    spec: { containers: [{ name: "model", image: runnerImage, imagePullPolicy: "IfNotPresent",
      command: ["node", "-e", fixtures] }] } });
  apply({ apiVersion: "v1", kind: "Service", metadata: { name: "native-model" },
    spec: { selector: { app: "native-model" }, ports: [{ port: 8080, targetPort: 8080 }] } });
  apply({ apiVersion: "v1", kind: "Secret", metadata: { name: "native-runner-config" },
    stringData: { "runner.json": JSON.stringify({ schemaVersion: 1,
      server: { token, mode: "openshell-kubernetes" },
      openshell: { gatewayEndpoint: `http://${namespace}-openshell:8080`,
        sandbox: { cpu: "2", memory: "4Gi" }, startTimeoutMs: 300000 } }) } });
  apply({ apiVersion: "v1", kind: "Pod", metadata: { name: "native-runner" },
    spec: { volumes: [{ name: "config", secret: { secretName: "native-runner-config" } }],
      containers: [{ name: "runner", image: runnerImage, imagePullPolicy: "IfNotPresent",
        env: [{ name: "TALI_RUNNER_CONFIG", value: "/etc/tali-runner/runner.json" }],
        volumeMounts: [{ name: "config", mountPath: "/etc/tali-runner", readOnly: true }],
        readinessProbe: { httpGet: { path: "/health", port: 9090 }, initialDelaySeconds: 2 } }] } });
  k("wait", "pod/native-model", "pod/native-runner", "--for=condition=Ready", "--timeout=120s");
  const policy = parse(readFileSync("apps/control/server/runtime-policies/runtime-policy-catalog.yaml", "utf8")).basePolicy;
  const endpoint = `http://native-model.${namespace}.svc.cluster.local:8080`;
  for (const platform of (process.env.TALI_NATIVE_PLATFORMS ?? "hermes pi codex").split(/\s+/)) {
    assert(["hermes", "pi", "codex"].includes(platform));
    const name = `native-${platform}`;
    console.log(`[native-memory] Creating ${platform} with no embedding model or external memory`);
    request("/v1/sandboxes", "POST", {
      name, agentPlatform: platform, providerName: "Native acceptance", model: "native-test-chat",
      inferenceEndpoint: `${endpoint}/v1`, apiKey: "synthetic-native-memory-test-key",
      instanceId: randomUUID(), systemPrompt: "Use your native text memory for preferences. Answer clearly.",
      policyYaml: stringify({ ...policy, network_policies: {} }),
      memory: { mode: "native", citations: "auto" }, durableMemoryEnabled: false,
      runTelemetry: { endpoint: `${endpoint}/telemetry`, token: "native-memory-telemetry-test-token-32" },
    });
    let state;
    let stage;
    const deadline = Date.now() + 480_000;
    while (Date.now() < deadline) {
      state = request(`/v1/sandboxes/${name}?agentPlatform=${platform}`);
      if (state.provisioningStage !== stage) {
        stage = state.provisioningStage;
        console.log(`[native-memory] ${platform}: ${stage ?? state.phase}`);
      }
      if (state.phase === "READY") break;
      if (state.phase === "FAILED") throw Error(JSON.stringify(state));
      await delay(3000);
    }
    assert.equal(state.phase, "READY", JSON.stringify(state));
    const marker = `native-memory-${platform}-${Date.now()}`;
    const path = platform === "hermes"
      ? "/sandbox/artifacts/.fabric/state/nvidia.fabric.hermes/main/memories/MEMORY.md"
      : "/sandbox/workspace/MEMORY.md";
    if (platform === "hermes") {
      shell(name, `/opt/fabric/bin/python -c 'import os; os.environ["HERMES_HOME"]="/sandbox/artifacts/.fabric/state/nvidia.fabric.hermes/main"; from tools.memory_tool import MemoryStore; s=MemoryStore(); s.load_from_disk(); print(s.add("memory", "${marker}"))'`);
    } else {
      shell(name, `printf '\n${marker}\n' >> ${path}`);
    }
    assert(shell(name, `cat ${path}`).includes(marker));
    const chat = '/usr/local/bin/tali-fabric invoke "Reply with NATIVE_MEMORY_READY."';
    assert(shell(name, chat).includes("NATIVE_MEMORY_READY"), `${platform} chat failed`);
    const podName = `default--${name}`;
    const pvcName = `workspace-${podName}`;
    const beforePod = k("get", "pod", podName, "-o", "jsonpath={.metadata.uid}");
    const beforePvc = k("get", "pvc", pvcName, "-o", "jsonpath={.metadata.uid}");
    cli("sandbox", "stop", name);
    k("wait", `pod/${podName}`, "--for=delete", "--timeout=120s");
    cli("sandbox", "start", name);
    k("wait", `sandbox/${podName}`, "--for=condition=Ready", "--timeout=120s");
    assert.notEqual(k("get", "pod", podName, "-o", "jsonpath={.metadata.uid}"), beforePod);
    assert.equal(k("get", "pvc", pvcName, "-o", "jsonpath={.metadata.uid}"), beforePvc);
    const readyDeadline = Date.now() + 240_000;
    while (Date.now() < readyDeadline) {
      try { shell(name, '/usr/local/bin/tali-fabric check'); break; } catch { await delay(2000); }
    }
    assert(shell(name, `cat ${path}`).includes(marker));
    assert(shell(name, chat).includes("NATIVE_MEMORY_READY"), `${platform} chat after restart failed`);
    request(`/v1/sandboxes/${name}?agentPlatform=${platform}`, "DELETE");
    k("wait", `sandbox/${podName}`, `pod/${podName}`, `pvc/${pvcName}`, "--for=delete", "--timeout=120s");
    results.push({ platform, creation: "READY", chat: "PASS (local model fixture)", nativeMemory: "persisted across stop/start", deletion: "PASS" });
    console.log(`[native-memory] PASS ${platform}`);
  }
  const stats = JSON.parse(k("exec", "native-runner", "--", "node", "-e",
    `fetch("${endpoint}/stats").then(r=>r.text()).then(console.log)`));
  assert.equal(stats.embeddings, 0);
  assert(stats.completions >= 2 * results.length);
  passed = true;
  console.log(JSON.stringify({ result: "PASS", context, version: "v0.1.0-rc.7", embeddingRequests: 0, completionRequests: stats.completions, results }, null, 2));
} finally {
  if (!passed) console.error(`Inspect the failed test namespace: ${namespace}`);
  if (passed || process.env.TALI_KEEP_FAILED_TEST !== "1") {
    try { helm("uninstall", namespace); } catch { /* Namespace owns the rest. */ }
    deleteOmitSupplementalGroupsPolicy(context, compatPolicyName);
    k("delete", "namespace", namespace, "--wait=false");
  }
}
