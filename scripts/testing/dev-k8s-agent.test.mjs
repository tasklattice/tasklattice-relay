import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseAllDocuments } from "yaml";
import { configureInspector } from "../configure-dev-k8s-agent.mjs";

const manifest = readFileSync(new URL("../deploy-k8s-readonly-mcp-local.sh", import.meta.url), "utf8")
  .split("<<'EOF'\n")[1].split("\nEOF\n")[0];
const objects = parseAllDocuments(manifest).map(doc => doc.toJS());
const resource = kind => objects.find(o => o.kind === kind);

test("OrbStack MCP uses a dedicated identity and bounded read permissions", () => {
  const pod = resource("Deployment").spec.template.spec;
  assert.equal(pod.serviceAccountName, resource("ServiceAccount").metadata.name);
  assert.equal(resource("ClusterRoleBinding").subjects[0].name, pod.serviceAccountName);
  assert.equal(resource("ClusterRoleBinding").roleRef.name, resource("ClusterRole").metadata.name);
  const rules = resource("ClusterRole").rules;
  assert.deepEqual(rules.flatMap(rule => rule.verbs.flatMap(verb =>
    rule.resources.map(resource => verb + " " + resource))).sort(), [
    "get pods", "get pods/log", "list deployments", "list statefulsets", "list daemonsets",
    "list jobs", "list nodes", "list namespaces", "list pods", "list events",
    "list persistentvolumes", "list persistentvolumeclaims", "list storageclasses", "list volumeattachments",
  ].sort());
  assert.equal(pod.containers[0].env[0].valueFrom.secretKeyRef.name, "k8s-readonly-mcp-auth");
  assert.equal(resource("Service").spec.type ?? "ClusterIP", "ClusterIP");
});

test("local bootstrap saves a limited card, binds the ready route later and reuses one instance", async () => {
  const agents = [], servers = [], policies = [], routes = [], instances = [];
  const client = {
    baseUrl: new URL("http://localhost:38080"),
    async request(path) {
      if (path === "/api/v1/access-context") return;
      assert.equal(path, "/api/v1/platform/organization");
      return { departments: [{ id: "dep1", projects: [{ name: "proj1", id: "tenant" }] }] };
    },
    async project(id, path, init) {
      assert.equal(id, "tenant");
      const body = init?.body && JSON.parse(init.body);
      if (path === "/catalog") return { mcpServers: servers, skills:
        ["incident-triage", "kubernetes-expert"].map(id => ({ id, status: "PUBLISHED" })) };
      if (path === "/catalog/mcp-servers") {
        servers.push({ ...body, id: "server", tools: body.allowedTools.map(name => ({ name })), status: "HEALTHY" });
        return servers[0];
      }
      if (path === "/catalog/mcp-servers/server/discover") return servers[0];
      if (path === "/access-policies") {
        if (!body) return { data: policies };
        policies.push({ id: "a122775d-2601-4e9d-a473-dc66acbfa031", ...body });
        return policies[0];
      }
      if (path === "/model-routings") return { data: routes };
      if (path === "/agent-garden") return { agents };
      if (path === "/agent-garden/cards") {
        assert.ok(!("accessPolicyIds" in body));
        agents[0] = { id: body.id, integrationType: body.agentPlatform, usageMode: body.servingMode.toUpperCase(),
          configuration: { defaultModelRoutingId: body.modelRoutingId, defaultSystemPrompt: body.systemPrompt,
            defaultSkillIds: JSON.stringify(body.skillIds),
            defaultMcpServerIds: JSON.stringify(body.mcpServerIds) } };
        return agents[0];
      }
      if (path === "/instances") {
        if (!body) return { data: instances };
        instances.push({ id: "instance", ...body, status: "READY" });
        return { instanceId: "instance" };
      }
      if (path === "/instances/instance") return instances[0];
      assert.fail("Unexpected request " + path);
    },
  };
  await configureInspector(client);
  assert.equal(instances.length, 0);
  assert.equal(agents[0].integrationType, "codex");
  const mcpSource = readFileSync(
    new URL("../../apps/example-mcp-server/src/k8s-readonly-mcp.ts", import.meta.url),
    "utf8",
  );
  const toolNames = [...mcpSource.matchAll(/registerTool\(\s*"(k8s_\w+)"/g)].map(m => m[1]);
  assert.equal(toolNames.length, 7);
  assert.deepEqual(servers[0].readOnlyTools, toolNames);
  assert.deepEqual(policies[0].serverRules, [{ mcpServerId: "server", defaultDecision: "DENY",
    tools: toolNames.map(toolName => ({ toolName, decision: "ALLOW" })) }]);
  assert.ok(!("defaultAccessPolicyIds" in agents[0].configuration));
  agents[0].configuration.defaultAccessPolicyIds = '["self-k8s-readonly"]';
  await configureInspector(client);
  assert.ok(!("defaultAccessPolicyIds" in agents[0].configuration));
  routes.push({ name: "orbstack-ops-deepseek", id: "ops", status: "READY" });
  await configureInspector(client);
  await configureInspector(client);
  assert.deepEqual([servers.length, policies.length, instances.length], [1, 1, 1]);
  assert.deepEqual(instances[0].accessPolicyIds, [policies[0].id]);
  assert.equal(instances[0].modelRoutingId, "ops");
  assert.equal(instances[0].servingMode, "hybrid");
  assert.equal(agents[0].configuration.defaultModelRoutingId, "ops");
  // Helm already installed a managed card and a release-prefixed MCP service.
  agents[0].source = "BUILT_IN";
  agents[0].configuration.defaultAccessPolicyIds = JSON.stringify([policies[0].id]);
  agents[0].configuration.defaultSystemPrompt = "Built-in inspector";
  delete agents[0].configuration.defaultModelRoutingId;
  servers[0].endpoint = "http://tali-relay-k8s-readonly-mcp.tali.svc.cluster.local:8080/mcp";
  servers[0].authReference = "k8s://tali/tali-relay-k8s-readonly-mcp-auth#token";
  await configureInspector(client);
  assert.equal(agents[0].configuration.defaultSystemPrompt, "Built-in inspector");
  assert.equal(agents[0].configuration.defaultModelRoutingId, undefined);
  policies[0].serverRules[0].defaultDecision = "ALLOW";
  await assert.rejects(configureInspector(client), /allowlist/);
});
