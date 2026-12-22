# NemoClaw v0.1.0-rc.7 runtime

Relay targets the v1 release candidate directly. v0 onboarding, dashboard
migration, native configuration patching and the OpenClaw/dcode adapters are removed. This
checkout expects fresh v1 runtime state; it does not migrate v0 deployments,
Agent records, sessions or workspaces.

## Reviewed cohort

| Component | Pin |
| --- | --- |
| NemoClaw | `v0.1.0-rc.7`, `fa6f2638c4f92fade9e3e1ac0805609c04a23892` |
| Fabric | `76bde16c40747062001bd6ea5f5d13cadab3d706` |
| OpenShell | `0.1.11`, `2b03ec2d43c574ebe8df85426ddb7ceb98fc50c2` |
| Hermes | `v0.22.7` |
| Pi | `1.0.3` |
| Codex Python SDK / app-server | `0.154.0` (upstream Fabric lock) |
| Claude Agent SDK / Claude Code CLI | `0.2.166` / `2.1.299` (upstream Fabric lock) |
| OpenClaw | `2026.9.34` (upstream Fabric lock) |
| Hermes Hindsight plugin | `1.2.3`, `d952b6e655fccab4581ee0722b51c5f103873d12` |

`deploy/nemoclaw-release.json` records the immutable cohort. The source preparer
checks the upstream release manifest and all downloaded asset hashes before
building. The official Fabric catalog is exported and embedded during the
build. The old Debian certificate pin patch is no longer used.

## Runtime boundary

`/usr/local/bin/tali-fabric` translates Relay input to the public
`fabric.agent/v1alpha1` contract and manages `fabric-agent-ctl serve/start/check`.
Model credentials remain endpoint-bound OpenShell references. Runtime Bridge
credentials are Instance-scoped. Startup installs no dependencies.

| Platform | Browser / terminal | Headless invocation | Memory |
| --- | --- | --- | --- |
| Hermes | Authenticated dashboard and shared native TUI backend | Native loopback API managed by Fabric | Native text memory or official Hindsight provider |
| Pi | Fabric prompt console | Fabric invocation | Workspace text files or preinstalled Hindsight MCP tools |
| Codex | Native interactive Codex TUI (`codex-cli 0.154.0`) | Fabric invocation through the official Codex SDK | Workspace text files or preinstalled Hindsight MCP tools |
| Claude Code | Native interactive Claude Code TUI (`claude 2.1.299`) | Fabric invocation through the official Claude Agent SDK | Workspace text files or preinstalled Hindsight MCP tools |
| OpenClaw | Authenticated Control Web UI (`/_agent-ui/...` capability proxy) and native OpenClaw TUI | Fabric invocation through the official OpenClaw Gateway adapter | Workspace text files or preinstalled Hindsight MCP tools |

Hermes's embedded Fabric SDK explicitly skips native Memory. Relay disables
that SDK and sends headless turns through the authenticated native API, sharing
the configured providers with browser and terminal turns. Bound Project A2A and
Vector Database registries enter through Hermes's public config backend.

OpenClaw loads the bundled `tali-a2a` native tool plugin for outbound Project
delegation. `a2a_list`, `a2a_discover`, `a2a_call` and `a2a_get_task` use the
Instance-scoped Runtime Bridge and refresh callable peers before each request.
Only the Bridge receives the endpoint-bound credential reference; tools cannot
choose arbitrary destinations. Dispatch logs contain ids and status without
task text or credentials. Inbound OpenClaw A2A remains disabled.

Pi uses in-memory SDK conversation sessions. Workspace files are stored on the Sandbox PVC; native Pi session recovery is not provided by this
adapter. Durable Memory uses explicit MCP capture and retrieval. Hybrid Memory
is removed from the API and UI.

Codex uses a runtime-scoped custom provider with the existing Model Routing
endpoint and an OpenShell credential reference. The endpoint must serve the
OpenAI Responses protocol; no ChatGPT login or host Codex credential store is
used. Its console and headless calls share the same live Fabric runtime and
Codex thread. Workspace files survive stop/start; restoring Codex conversation
threads across runtime restarts is not implemented.

OpenShell enforces Codex filesystem and network isolation. Codex's nested
sandbox is disabled inside that boundary and escalation requests are denied.
The Provider profile permits the SDK-bundled Codex executable only at the
configured inference endpoint. Native Memory is `/sandbox/workspace/MEMORY.md`;
Durable Memory loads the same bundled Hindsight MCP server as Pi. Arbitrary
Project Toolbox bindings remain unavailable for Pi and Codex until the adapter
supports their control-plane lifecycle.

## Control-plane interaction impact

Project membership, Work/Task, Provider registration, Model Routings, Access
Policies and the Instance lifecycle retain their existing interaction model.
The creation flow selects one Harness: Hermes, Pi or Codex. Hermes remains the
default and offers its authenticated dashboard; Pi and Codex enter the existing
console flow. Details, image overrides, readiness and catalogs use the shared
Harness registry. Switching to a coding Harness clears incompatible Toolbox
selections before review, and the API rejects unsupported bindings as well.
Memory is selected separately from the Harness and is not reported as active
until its existing binding lifecycle succeeds. Deployment now includes a third
Sandbox image and the Codex memory/run source database migration.

OpenShell CLI, chart, gateway, supervisor and trusted Sandbox runtime all use
0.1.11. The gateway chart is packaged from the exact source revision, uses
schema-v2 configuration and non-root UID/GID 10001, and enables internal service
routing. Air-gap inventory includes `quay.io/ai-openshell/sandbox:0.1.11`.

## Cluster requirement

OpenShell 0.1.11 creates Sandboxes with `supplementalGroupsPolicy: Strict`.
Container runtimes that report
`Node.status.features.supplementalGroupsPolicy: true` (containerd 2.0+ and
CRI-O 1.31+) enforce that field directly.

On runtimes that do not support `supplementalGroupsPolicy: Strict` — including
OrbStack's native Kubernetes cluster (`docker://29.8.2` / cri-dockerd) — Relay
bypasses the incompatibility without enabling `supplementalGroupsPolicy` by
installing a Kubernetes GA `MutatingAdmissionPolicy`
(`openshell.sandboxCompatibility.omitSupplementalGroupsPolicy=true`) that strips
`/spec/podTemplate/spec/securityContext/supplementalGroupsPolicy` from
`agents.x-k8s.io/v1beta1` `Sandbox` resources before Pod creation. OpenShell
0.1.11 explicitly accepts an omitted `supplementalGroupsPolicy` and still
enforces exact numeric UID, GID, and empty supplementary groups inside its
sandbox boundary confirmation.

Local deployment and cluster smoke tests detect node support automatically:

```sh
node scripts/check-openshell-nodes.mjs orbstack
```

When nodes lack `status.features.supplementalGroupsPolicy=true` and the API
server exposes `admissionregistration.k8s.io/v1` `MutatingAdmissionPolicy`,
`scripts/deploy-local.sh` automatically enables
`openshell.sandboxCompatibility.omitSupplementalGroupsPolicy=true`. Standalone
cluster checks (`test-agent-sandbox-live.sh` and `live-native-memory.mjs`) reuse
the cluster policy or apply a temporary namespace-scoped policy for the test run.

Kubernetes documents native support in containerd 2.0+ and CRI-O 1.31+:
[SupplementalGroups control](https://kubernetes.io/docs/tasks/configure-pod-container/security-context/#configure-fine-grained-supplementalgroups-control-for-a-pod).

## Validation

```sh
npm test
npm run typecheck
npm run helm:package:worker
npm run helm:validate:resources
npm run helm:validate:airgap
npm run helm:validate:openshift
python3 scripts/testing/fabric-runtime.test.py
bash scripts/testing/coding-hindsight-offline.sh
```

The image smoke test runs all three real Harness images (Hermes, Pi, Codex)
without external networking against a loopback model fixture. Native and Durable
modes verify actual model requests, Memory Bridge calls, Hermes provider
selection and resource registry configuration, Pi/Codex MCP tools, and browser
auth.
It does not substitute for model-provider or cluster-policy acceptance.

Upstream references: [RC release](https://github.com/NVIDIA/NemoClaw/releases/tag/v0.1.0-rc.7),
[release documentation PR](https://github.com/NVIDIA/NemoClaw/pull/14910).
