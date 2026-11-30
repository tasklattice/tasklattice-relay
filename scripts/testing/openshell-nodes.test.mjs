import assert from "node:assert/strict";
import test from "node:test";
import { supportsMutatingAdmissionPolicy, validateOpenShellNodes } from "../check-openshell-nodes.mjs";

const node = (support, extra = {}) => ({ metadata: { name: "test-node" },
  status: { nodeInfo: { operatingSystem: "linux", containerRuntimeVersion: "fixture-runtime" },
    conditions: [{ type: "Ready", status: "True" }], features: { supplementalGroupsPolicy: support } }, ...extra });

test("accepts declared Strict group support", () => {
  assert.deepEqual(validateOpenShellNodes({ items: [node(true)] }), { mode: "strict", unsupportedNodes: "" });
});

test("fails before deployment on unsupported or undeclared runtime capabilities without MutatingAdmissionPolicy", () => {
  for (const support of [false, undefined]) {
    assert.throws(() => validateOpenShellNodes({ items: [node(support)] }), /supplementalGroupsPolicy: Strict.*test-node.*fixture-runtime/);
  }
  assert.throws(() => validateOpenShellNodes({ items: [node(true), node(false)] }), /Unsupported nodes/);
});

test("allows omit-policy mode when MutatingAdmissionPolicy is supported by the cluster", () => {
  assert.deepEqual(
    validateOpenShellNodes({ items: [node(false)] }, { mutatingAdmissionPolicySupported: true }),
    { mode: "omit-policy", unsupportedNodes: "test-node (fixture-runtime)" },
  );
  assert.equal(supportsMutatingAdmissionPolicy("mutatingadmissionpolicies.admissionregistration.k8s.io\nmutatingadmissionpolicybindings.admissionregistration.k8s.io\n"), true);
  assert.equal(supportsMutatingAdmissionPolicy("validatingwebhookconfigurations.admissionregistration.k8s.io\n"), false);
});

test("ignores cordoned nodes and rejects an unusable cluster", () => {
  assert.deepEqual(validateOpenShellNodes({ items: [node(true), node(false, { spec: { unschedulable: true } })] }), { mode: "strict", unsupportedNodes: "" });
  assert.throws(() => validateOpenShellNodes({ items: [] }), /Ready, schedulable Linux node/);
  assert.throws(() => validateOpenShellNodes({}), /invalid Node list/);
});
