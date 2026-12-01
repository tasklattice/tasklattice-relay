# TaskLattice Relay

TaskLattice Relay is a Project-scoped Kubernetes control plane for operating AI
Agents. It manages model Providers and routing, Instance-bound access and
runtime policies, Agent resources, durable memory, and observability around
OpenShell sandboxes. OpenShell is the fixed sandbox security boundary; Agents
run inside sandboxes through unified **Fabric adapters**, with **Hermes** as the
default Supervisor implementation alongside **OpenClaw**, **Claude Code**,
**Codex**, and **Pi**.

TaskLattice is the open-source project name; Relay is this module. User-facing
copy uses **TaskLattice Relay**, while code, package scopes, environment
variables, images, and Kubernetes resources use the shorter **TALI** / `tali`
prefix.

The Provider-to-Sandbox path, Project-scoped OpenShell isolation, Durable
Memory, and Cost/Usage views are implemented end to end. The Traces workbench
currently demonstrates the intended interaction model with fixture data unless
connected to an OpenTelemetry collector.

Control Plane runtime settings use a single TOML file; see
[Control Plane configuration](docs/control-configuration.md).

The local end-user collaboration preview adds **Project → Work → Task**,
persistent group chat and deliverables, and an empty personal Project on first
entry. See [Work collaboration MVP](docs/work-collaboration-mvp.md) for startup,
acceptance evidence, and the current model-only runtime limitations.

```text
Browser (TanStack Start + shadcn/ui + xterm.js)
  |  REST / WebSocket (UI, TUI drawer, and /<projectId>/<instanceId>/ui/ proxy)
  v
+-----------------------------------------------------------------------------+
| Control Plane Namespace (`tali`)                                            |
|                                                                             |
|  Control API (embedded OpenShell runtime, direct PTY & Web UI proxy)        |
|    |      |      \                                                          |
|    |      |       +------------> LiteLLM -------------------> Provider API  |
|    |      | metadata               ^                                        |
|    |      v                        | embeddings / keys / spend              |
|    |  PostgreSQL <------ Control Worker ------> Docling Serve (OCR/chunk)   |
|    |  (control, jobs,      |       |                                        |
|    |   LiteLLM, pgvector,  |       +----------> Hindsight API               |
|    |   hindsight)          |                    (Durable Memory)            |
|    |                       |                                                |
|    |                       | Helm reconcile (per-Project OpenShell chart)   |
+----|-----------------------|------------------------------------------------+
     | direct OpenShell CLI  | provisions namespace, Gateway, & Runtime Bridge
     | & Gateway proxy       | + embedded Sandbox provision/delete
     v                       v
+-----------------------------------------------------------------------------+
| Project Runtime Namespace (`tp-<projectId>`, 1 per Project)                 |
|                                                                             |
|  OpenShell Gateway <-----> Project Runtime Bridge (LiteLLM/MCP/Memory/A2A)  |
|    |                                                                        |
|    | creates Sandbox CR (reconciled by Agent Sandbox Controller)            |
|    v                                                                        |
|  Per-Instance Sandbox Pair:                                                 |
|    - os-supervisor-<uuid> Pod  (OpenShell policy, egress audit, & tunnels)  |
|    - Sandbox Pod (`tali-agent-*`) + Workspace PVC (`/sandbox`)              |
|        `-> fabric-runtime.py -> fabric-agent-ctl -> Fabric Adapter          |
|            (Hermes / OpenClaw / Claude Code / Codex / Pi)                   |
+-----------------------------------------------------------------------------+
```

### Runtime layering

Each Agent Instance runs across three decoupled layers:

1. **Agent Sandbox Controller (`agents.x-k8s.io/v1beta1`)** — Kubernetes workload
   and storage orchestration (translates `Sandbox` CRs into Sandbox Pods and
   persistent `/sandbox` PVCs).
2. **OpenShell (Project Gateway + per-Instance `os-supervisor` Pod)** — The
   security boundary and transport shell: per-Project isolation, fail-closed
   egress policy & audit stream, secretless credential resolution
   (`openshell:resolve:env:...`), and tunneled TUI/Web UI access.
3. **Fabric (`tali-agent-*` images)** — The unified in-sandbox Agent driver:
   `scripts/fabric-runtime.py` starts `fabric-agent-ctl serve` and adapts Relay
   settings (Model Routing, `AGENTS.md`, Durable Memory, Skills, MCP) to each
   Agent's native CLI or Web UI runtime.

## Core capabilities

- Project-scoped membership, quotas, configuration, and resource ownership.
- One Kubernetes Namespace, OpenShell Gateway, and Runtime Bridge per Project on
  the pinned OpenShell 0.1.10 runtime, driven directly by the embedded OpenShell
  runtime inside Control and Control Worker (no separate Runner Deployment).
- Provider registration, model discovery, LiteLLM-backed Model Routings,
  per-Instance virtual keys, spend attribution, and cost views.
- Direct, many-to-many Instance bindings to reusable Access Policies, with
  independently selected OpenShell Runtime Policies and live egress audit logs.
- Five first-party Fabric Agent runtimes: **Hermes** and **OpenClaw** with
  browser Web UI and terminal access, plus **Claude Code**, **Codex**, and
  **Pi** with multi-tab xterm.js TUI consoles, headless invocation, and
  persistent workspace files.
- Project Durable Memory powered by Hindsight alongside Instance-native memory.
- Agent Garden registration and Agent-to-Agent (A2A) connections, plus Skills,
  MCP Servers, and built-in or externally managed Vector Databases.
- Project audit logs and a Trace workbench for Agent, model, tool, MCP, and
  external-system interactions.

## Install the latest Release

The default installation target is the
[latest published GitHub Release](https://github.com/tasklattice/tasklattice-relay/releases/latest).
Set `VERSION` to that Release version without its leading `v`. The Chart and
all eight first-party images then use that versioned tag; TaskLattice Relay does
not deploy the floating `latest` image tag.

Download the self-contained Chart attached to the Release:

The canonical application namespace is `tali` (displayed as **TALI**). Install
the separate `tasklattice-guard` project into this same namespace when it is
used with Relay. Guard remains independently released and is not bundled in
this repository or Chart.

The published Chart and Helm release are named `tali-relay`. They run in the
product-level `tali` namespace shared with separately installed TALI components.

```sh
VERSION="<latest-release-version>"
curl --fail --location --remote-name \
  "https://github.com/tasklattice/tasklattice-relay/releases/download/v${VERSION}/tali-relay-${VERSION}.tgz"
helm upgrade --install tali-relay "./tali-relay-${VERSION}.tgz" \
  --namespace tali \
  --create-namespace \
  --wait \
  --timeout 30m
```

The same Chart is published to GHCR as an OCI artifact:

```sh
VERSION="<latest-release-version>"
helm upgrade --install tali-relay \
  oci://ghcr.io/tasklattice/charts/tali-relay \
  --version "${VERSION}" \
  --namespace tali \
  --create-namespace \
  --wait \
  --timeout 30m
```

The Chart publishes the Control Service as `ClusterIP`; expose it with an
ingress, an OpenShift Route or a port-forward. Add
`--set control.service.type=LoadBalancer` only when the cluster allocates
external addresses. Project Gateways are always `ClusterIP`.

Requirements:

- Kubernetes 1.29 or newer.
- Helm and `kubectl`.
- Access to GHCR and the public upstream registries.
- A default `ReadWriteOnce` StorageClass.
- Permission to create namespaces, CRDs, ClusterRoles, and ClusterRoleBindings.
  If the Agent Sandbox controller is managed separately, install it first and
  set `agentSandbox.enabled=false`.
- Credentials or an endpoint for at least one supported model Provider.
- At least 4 CPU and 8 GiB memory for a practical single-Instance deployment.

Verify the control-plane installation (per-Project OpenShell Gateways and
Runtime Bridges are reconciled dynamically into each Project's `tp-<projectId>`
namespace when Projects are initialized):

```sh
kubectl -n tali rollout status deployment/tali-relay-control --timeout=300s
kubectl -n tali rollout status deployment/tali-relay-control-worker --timeout=300s
kubectl -n tali rollout status deployment/tali-relay-litellm --timeout=300s
kubectl -n tali rollout status deployment/tali-relay-docling --timeout=1800s
kubectl -n tali rollout status deployment/tali-relay-hindsight-api --timeout=300s
kubectl -n tali rollout status statefulset/tali-relay-postgresql --timeout=300s
kubectl -n tali get pods,services,pvc
```

If you used the bundled Agent Sandbox controller (`agentSandbox.enabled=true`),
also check `deployment/agent-sandbox-controller`.

## Images and versions

TaskLattice Relay publishes eight first-party images. A packaged Release Chart sets
its `appVersion` to the Release version, and every empty first-party image tag
resolves to that exact value.

| Component                 | Released image or version                                       | Purpose                                            |
| ------------------------- | --------------------------------------------------------------- | -------------------------------------------------- |
| TaskLattice Relay control | `ghcr.io/tasklattice/tali-control:<release>`                    | UI, REST/WebSocket API, Control Worker, and embedded OpenShell runtime |
| Expert runtime            | `ghcr.io/tasklattice/tali-expert-agent-runtime:<release>`       | Managed specialist runtime                         |
| Demo test runtime         | `ghcr.io/tasklattice/demo-test:<release>`                       | Multi-mode MCP and managed A2A example runtime     |
| Hermes agent              | `ghcr.io/tasklattice/tali-agent-hermes:<release>`               | Default Supervisor sandbox (Web UI + TUI)          |
| OpenClaw agent            | `ghcr.io/tasklattice/tali-agent-openclaw:<release>`             | OpenClaw Fabric sandbox (Web UI + TUI)             |
| Claude Code agent         | `ghcr.io/tasklattice/tali-agent-claude:<release>`               | Claude Code Fabric console sandbox                 |
| Codex agent               | `ghcr.io/tasklattice/tali-agent-codex:<release>`                | Codex Fabric console sandbox                       |
| Pi agent                  | `ghcr.io/tasklattice/tali-agent-pi:<release>`                   | Pi Fabric console sandbox                          |
| LiteLLM                   | `ghcr.io/tasklattice/tali-litellm:1.106.4-guard.1`              | Model gateway, virtual keys, and spend attribution; published by [tasklattice-litellm-guard](https://github.com/tasklattice/tasklattice-litellm-guard) at a pinned tag |
| PostgreSQL + pgvector     | `pgvector/pgvector:0.8.6-pg17`                                  | Control data, LiteLLM data, memory, and knowledge vectors |
| Docling Serve             | `ghcr.io/docling-project/docling-serve-cpu:v1.29.0`             | Layout-aware parsing, table extraction, and OCR    |
| Hindsight API             | `ghcr.io/vectorize-io/hindsight-api:1.1.0-slim`                 | Project Durable Memory recall and retain service   |
| OpenShell gateway         | `quay.io/ai-openshell/gateway:0.1.10`                           | Per-Project policy enforcement, audit, exec, and HTTP routing |
| OpenShell supervisor      | `quay.io/ai-openshell/supervisor:0.1.10`                        | Per-Instance supervisor paired with Agent sandboxes |
| OpenShell trusted runtime | `quay.io/ai-openshell/sandbox:0.1.10`                           | Injected Sandbox runtime boundary                  |
| Agent Sandbox controller  | `registry.k8s.io/agent-sandbox/agent-sandbox-controller:v1.0.2` | Sandbox CR, Pod, and workspace PVC lifecycle       |

Local development uses the same published LiteLLM `1.106.4-guard.1` image as
the release Chart. `npm run images:build:dev:litellm` pulls the pinned image;
a sibling Provider checkout is not required.

Agent Sandbox v1.0.2 supports an optional bundled controller or an existing
cluster controller selected with `agentSandbox.enabled`. See the
[upgrade and deployment guide](docs/agent-sandbox-v1.0.2.md).

OpenShell's Chart is a Worker build asset, separate from Relay's Helm dependencies.
The shared Control/Worker image build runs `npm run helm:package:worker` and bundles
the patched chart at `/opt/tali/helm/openshell.tgz`. Deploying Relay or the standalone
Agent Sandbox controller does not download or patch OpenShell.

The OpenShell supervisor and selected Agent image are pulled when an Instance
creates its Sandbox rather than running as permanent control-plane Pods.
The release workflow selects upstream dependencies by the tags declared at the
top of `.github/workflows/release.yml`. Each build uses the content currently
published under those tags. Release builds refresh upstream image tags and the
OpenShell CLI download instead of reusing those inputs from cache; rerunning a
release rebuilds and replaces the TaskLattice artifacts for that release.
The tag-triggered GitHub Actions workflow is the only supported Release build
and publication entry point; local commands produce `:dev` images and a
development Chart only.

## Access

The Control Service is `ClusterIP`. Forward it and open
`http://127.0.0.1:18080`, or expose it with your own ingress or Route:

```sh
kubectl -n tali port-forward service/tali-relay-control 18080:38080
```

With `control.service.type=LoadBalancer` the external address of the
`tali-relay-control` Service serves the same port. The `values-dev.yaml` profile
keeps `LoadBalancer`, so OrbStack's native Kubernetes cluster serves it directly
at `http://localhost:38080` (`scripts/deploy-local.sh` automatically omits
`supplementalGroupsPolicy` via `MutatingAdmissionPolicy` on runtimes without
native Strict group support).
Agent native UIs use `/<projectId>/<instanceId>/ui/` on the same Control
origin; no additional public service, port-forward, or local certificate is needed.

The base Chart generates and retains independent credentials in its bootstrap
Secret. The trusted local `values-dev.yaml` profile uses `admin / password` for
Relay, LiteLLM and Keycloak; configured SSO test users also use `password`.
Machine tokens and encryption keys remain random. Shared environments must use
the base credential profile and configure their existing ingress and runtime security.
For an end-to-end SSO test environment, the Chart can deploy an ephemeral,
preconfigured Keycloak. Deployment follows the values: `keycloak.enabled=true`
renders it in whatever environment the release targets. Do not enable
`keycloak.enabled` alone: `keycloak.publicUrl` must be reachable from both the
browser and the Control Pod, and `control.publicUrls` must include every
browser-visible TaskLattice Relay origin used for the OIDC callback.
See the [Chart documentation](charts/tali-relay/README.md) for existing
Secrets, image pull Secrets, embedded Keycloak examples, and external runtime
settings.

## First Instance

After signing in:

1. In Project settings, connect a Provider and register at least one validated
   text-generation model.
2. Create a Model Routing from the registered models and wait for it to reach
   `READY`. The first ready Routing becomes the Project default automatically.
3. Review the automatically configured `Default` Access Policy. It is Active
   and intentionally has no MCP allow rules, so a new Project starts from a
   deny-all baseline. Add narrower policies when the Instance needs tools.
4. Create an Instance, choose **Hermes**, **OpenClaw**, **Claude Code**,
   **Codex**, or **Pi**, select an Agent Role and one or more Active Access
   Policies, and keep the built-in Unrestricted Runtime Policy for the first
   validation run. The Instance uses the Project's READY default Model Routing.
5. Wait for the Instance to reach `READY`. Hermes and OpenClaw publish their
   same-origin Agent Web UI and terminal; Claude Code, Codex, and Pi open
   directly into the multi-tab Fabric TUI console (`Ctrl+\`` toggles the bottom
   terminal drawer from any tab).

A successful Instance reaches `READY` and enables its platform-supported
interaction surface. Each Instance receives an isolated LiteLLM virtual key and
an OpenShell Sandbox with its own workspace PVC inside its Project namespace.

## Persistence and uninstall

The control plane, LiteLLM, and Hindsight share one PostgreSQL database
instance. Control data is isolated in the compatibility `tasklattice` schema
while LiteLLM retains its `public` schema. Per-Project OpenShell gateways and
Agent workspaces use their own PVCs inside their `tp-<projectId>` namespaces.
Restarting Pods does not reset that state. A control init container applies
Prisma SQL migrations before each rollout.

Delete active Instances and back up required data before uninstalling:

```sh
kubectl get sandboxes,pvc -A -l tali.ai/managed=true
helm uninstall tali-relay --namespace tali
```

StatefulSet claim-template PVCs, dynamically created workspace PVCs, per-Project
namespaces, Sandbox resources, and CRDs may remain after Helm uninstall. Review
them explicitly before removal.

Additional design documentation:

- [Image release and Helm publishing](docs/image-release-and-helm.md)
- [NemoClaw and OpenShell version contract](docs/nemoclaw-v0.1.0-rc.7.md)
- [Project Runtime Namespaces](docs/project-runtime-namespaces.md)
- [Control Worker](docs/control-worker.md)
- [Agent Garden architecture](docs/agent-garden-architecture.md)
- [Model and Routing](docs/model-routing.md)
- [Agent Developer architecture](docs/agent-developer-architecture.md)
- [Project resource lifecycle](docs/project-resource-lifecycle.md)
- [Contributing and local development](CONTRIBUTING.md)

## License

TaskLattice Relay is licensed under the [Apache License 2.0](LICENSE). It permits
commercial use, modification, and distribution subject to the terms of the
license.
