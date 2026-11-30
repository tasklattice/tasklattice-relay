import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

export function validateOpenShellNodes(document, options = {}) {
  if (!Array.isArray(document?.items)) throw new Error("Kubernetes returned an invalid Node list.");
  const nodes = document.items.filter(node => !node.spec?.unschedulable
    && node.status?.nodeInfo?.operatingSystem === "linux"
    && node.status?.conditions?.some(condition => condition.type === "Ready" && condition.status === "True"));
  if (!nodes.length) throw new Error("OpenShell requires a Ready, schedulable Linux node.");
  const unsupported = nodes.filter(node => node.status?.features?.supplementalGroupsPolicy !== true);
  if (unsupported.length) {
    const descriptions = unsupported.map(node => `${node.metadata.name} (${node.status.nodeInfo.containerRuntimeVersion})`).join(", ");
    if (options.mutatingAdmissionPolicySupported) {
      return { mode: "omit-policy", unsupportedNodes: descriptions };
    }
    throw new Error(`OpenShell 0.1.10 requires supplementalGroupsPolicy: Strict (or Kubernetes MutatingAdmissionPolicy to omit it). Unsupported nodes: ${descriptions}. Use a container runtime that reports status.features.supplementalGroupsPolicy=true or a cluster with admissionregistration.k8s.io/v1 MutatingAdmissionPolicy; see docs/nemoclaw-v0.1.0-rc.7.md.`);
  }
  return { mode: "strict", unsupportedNodes: "" };
}

export function supportsMutatingAdmissionPolicy(apiResourcesOutput) {
  return String(apiResourcesOutput).split(/\r?\n/)
    .some(line => line.trim() === "mutatingadmissionpolicies.admissionregistration.k8s.io");
}

function queryMutatingAdmissionPolicySupport(context) {
  try {
    const output = execFileSync(
      "kubectl",
      ["--context", context, "api-resources", "--api-group=admissionregistration.k8s.io", "--request-timeout=10s", "-o", "name"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    return supportsMutatingAdmissionPolicy(output);
  } catch {
    return false;
  }
}

const probeSandbox = JSON.stringify({
  apiVersion: "agents.x-k8s.io/v1beta1",
  kind: "Sandbox",
  metadata: { name: "sgp-probe" },
  spec: { podTemplate: { spec: { securityContext: { supplementalGroupsPolicy: "Strict" }, containers: [{ name: "probe", image: "busybox" }] } } },
});

function isSupplementalGroupsPolicyOmitted(context, namespace) {
  const rendered = JSON.parse(execFileSync(
    "kubectl",
    ["--context", context, "-n", namespace, "create", "--dry-run=server", "-o", "json", "-f", "-"],
    { input: probeSandbox, encoding: "utf8" },
  ));
  return rendered?.spec?.podTemplate?.spec?.securityContext?.supplementalGroupsPolicy == null;
}

export async function ensureOmitSupplementalGroupsPolicy(context, namespace, policyName = `${namespace}-omit-sgp`) {
  if (isSupplementalGroupsPolicyOmitted(context, namespace)) return "";
  const apply = (object) => execFileSync("kubectl", ["--context", context, "apply", "-f", "-"], { input: JSON.stringify(object), encoding: "utf8" });
  apply({
    apiVersion: "admissionregistration.k8s.io/v1",
    kind: "MutatingAdmissionPolicy",
    metadata: { name: policyName },
    spec: {
      failurePolicy: "Fail",
      reinvocationPolicy: "IfNeeded",
      matchConstraints: {
        resourceRules: [{ apiGroups: ["agents.x-k8s.io"], apiVersions: ["v1beta1"], operations: ["CREATE", "UPDATE"], resources: ["sandboxes"] }],
      },
      matchConditions: [{
        name: "has-supplemental-groups-policy",
        expression: "has(object.spec.podTemplate) && has(object.spec.podTemplate.spec) && has(object.spec.podTemplate.spec.securityContext) && has(object.spec.podTemplate.spec.securityContext.supplementalGroupsPolicy)",
      }],
      mutations: [{
        patchType: "JSONPatch",
        jsonPatch: { expression: "[JSONPatch{op: 'remove', path: '/spec/podTemplate/spec/securityContext/supplementalGroupsPolicy'}]" },
      }],
    },
  });
  apply({
    apiVersion: "admissionregistration.k8s.io/v1",
    kind: "MutatingAdmissionPolicyBinding",
    metadata: { name: policyName },
    spec: {
      policyName,
      matchResources: { namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": namespace } } },
    },
  });
  for (let attempt = 0; attempt < 15 && !isSupplementalGroupsPolicyOmitted(context, namespace); attempt += 1) {
    await delay(1000);
  }
  if (!isSupplementalGroupsPolicyOmitted(context, namespace)) {
    throw new Error("MutatingAdmissionPolicy did not become active in time.");
  }
  return policyName;
}

export function deleteOmitSupplementalGroupsPolicy(context, policyName) {
  if (!policyName) return;
  for (const kind of ["mutatingadmissionpolicybinding", "mutatingadmissionpolicy"]) {
    try {
      execFileSync("kubectl", ["--context", context, "delete", kind, policyName, "--ignore-not-found"], { stdio: "ignore" });
    } catch { /* Best-effort cleanup. */ }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args[0] === "--ensure-policy") {
      const created = await ensureOmitSupplementalGroupsPolicy(args[1], args[2], args[3]);
      if (created) console.log(created);
    } else if (args[0] === "--delete-policy") {
      deleteOmitSupplementalGroupsPolicy(args[1], args[2]);
    } else {
      const modeOnly = args.includes("--mode");
      const positional = args.filter(arg => arg !== "--mode");
      const context = positional[0] || process.env.KUBE_CONTEXT
        || execFileSync("kubectl", ["config", "current-context"], { encoding: "utf8" }).trim();
      const nodes = JSON.parse(execFileSync("kubectl", ["--context", context, "get", "nodes", "--request-timeout=10s", "-o", "json"], { encoding: "utf8" }));
      const result = validateOpenShellNodes(nodes, {
        mutatingAdmissionPolicySupported: queryMutatingAdmissionPolicySupport(context),
      });
      if (modeOnly) {
        console.log(result.mode);
      } else if (result.mode === "omit-policy") {
        console.log(`OpenShell node requirements passed (${context}; omitting supplementalGroupsPolicy via MutatingAdmissionPolicy for ${result.unsupportedNodes}).`);
      } else {
        console.log(`OpenShell node requirements passed (${context}).`);
      }
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
