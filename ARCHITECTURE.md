# TaskLattice Relay Architecture

TaskLattice Relay is a desktop Web control plane and multi-tenant Kubernetes/OpenShell execution fabric for personal and expert AI agents.

## 1. Repository Layout

```text
tasklattice-relay/
├── apps/                        # Independently deployed applications & container targets
│   ├── control/                 # Web UI + Nitro API + Worker + Runtime Bridge + Hindsight Router
│   │   ├── prisma/              # PostgreSQL schema & migrations (tasklattice schema)
│   │   ├── src/
│   │   │   ├── routes/          # TanStack Router file-based route shells
│   │   │   ├── features/        # Domain-owned frontend modules (agents, instances, works, ...)
│   │   │   ├── components/      # Strictly cross-cutting UI (ui, shared, layout, brand, i18n, reui)
│   │   │   ├── hooks/           # Shared React hooks
│   │   │   ├── services/        # Client API/access helpers
│   │   │   └── lib/             # Pure frontend utilities
│   │   └── server/
│   │       ├── routes/          # Nitro HTTP API routes (auto-discovered)
│   │       ├── middleware/      # Nitro HTTP middleware (auto-discovered)
│   │       ├── plugins/         # Nitro startup plugins (auto-discovered)
│   │       ├── domains/         # Business domain services & worker entrypoints
│   │       ├── infra/           # Technical plumbing (db, http, auth, authorization, kubernetes, secrets, config, jobs, observability, email, api-contracts, generated, test)
│   │       └── services.ts      # Project-scoped service composition root
│   ├── builtin-agents/          # Built-in MCP servers & A2A demo agents (tali-builtin-agent image)
│   └── expert-agent-runtime/    # Hosted runtime for published Expert Agents
├── packages/                    # Pure TypeScript libraries imported in-process by apps
│   ├── contracts/               # Shared Zod schemas, API DTOs, RBAC & runtime contracts
│   └── openshell-runner/        # OpenShell gRPC/CLI sandbox adapter, terminal PTY & Web UI proxy (@tali/runner)
├── runtime/                     # Code executing INSIDE agent sandboxes (Python & harness plugins)
│   ├── fabric-runtime.py        # Sandbox entrypoint (/usr/local/bin/tali-fabric)
│   ├── codex-app-server-bridge.py # Persistent Codex JSON-RPC bridge for hybrid/service mode
│   └── integrations/            # Hermes/OpenClaw A2A, durable memory, vector DB, telemetry & auth proxy plugins
├── charts/                      # Helm charts (charts/tali-relay/)
├── deploy/                      # Container builds, release manifests & dev config
│   ├── docker/                  # Control plane & unified multi-harness agent Dockerfiles
│   ├── config/                  # Local development project presets
│   ├── npm/                     # Offline-pinned coding agent memory packages
│   └── nemoclaw-release.json    # Pinned upstream NemoClaw / NeMo Fabric / OpenShell revisions
├── artifacts/                   # Packaged built-in vendor skills
├── scripts/                     # Build, deploy, release, validation & test-module automation
└── docs/                        # Product specs, UI interaction spec, operational & testing docs
```

## 2. Runtime Process Topology

| Process / Container | Entrypoint | Responsibility |
| --- | --- | --- |
| **Control (`tali-relay-control`)** | `apps/control/.output/server/index.mjs` | Desktop Web UI (TanStack Start SSR), REST/SSE APIs (Nitro), Better Auth / OIDC SSO, RBAC admission, Prisma DB migrations on startup |
| **Control Worker (`tali-relay-control-worker`)** | `apps/control/.output/workers/control-worker.mjs` | Durable `pg-boss` background jobs: sandbox provisioning, project OpenShell reconciliation, Work orchestration |
| **Runtime Bridge (`tali-agent-runtime-bridge`)** | `apps/control/.output/runtime-bridge/project-runtime-bridge.mjs` | Per-project in-cluster bridge giving sandboxes scoped access to A2A, MCP, Durable Memory, Vector DB, and telemetry |
| **Hindsight Router** | `apps/control/.output/hindsight-router/hindsight-router.mjs` | Routes Hindsight durable-memory LLM/embedding traffic through project-scoped LiteLLM credentials |
| **Expert Agent Runtime** | `apps/expert-agent-runtime/dist/server.js` | Dedicated runtime hosting published versioned Expert Agents |
| **Built-in Agents (`tali-builtin-agent`)** | `apps/builtin-agents/dist/index.js` | Built-in MCP servers (including `k8s-readonly-mcp`) and sample A2A agents |
| **Agent Sandboxes** | `runtime/fabric-runtime.py` (`tali-fabric`) | Isolated OpenShell sandbox pods running Hermes, Codex, Claude Code, or OpenClaw harnesses |

## 3. Request & Authorization Flow

1. **HTTP ingress** hits Nitro middleware (`apps/control/server/middleware/`): request correlation, browser-origin CSRF guard, and audit context.
2. **Route handlers** (`apps/control/server/routes/api/v1/...`) validate input with `@tali/contracts` Zod schemas and enforce capabilities through `requireProjectCapability` / `route-capabilities` (`apps/control/server/infra/authorization/` and `apps/control/server/infra/http/`).
3. **Domain services** (`apps/control/server/domains/`) execute business logic against PostgreSQL (`apps/control/server/infra/db/`) and enqueue async provisioning/work jobs (`apps/control/server/infra/jobs/`).
4. **Data plane execution** is mediated by `packages/openshell-runner` (`@tali/runner`) and `apps/control/server/infra/kubernetes/` against per-project Kubernetes namespaces (`tp-*`) and OpenShell gateways.

## 4. Upstream NeMoClaw & NeMo Fabric Boundary

Relay tracks upstream NVIDIA **NemoClaw**, **NeMo Fabric**, and **OpenShell** so new releases can be backported cleanly:

- Upstream revisions and checksums are pinned in `deploy/nemoclaw-release.json`.
- Agent container targets share one unified multi-stage `deploy/docker/agents/Dockerfile.agent` (`hermes`, `codex`, `claude`, `openclaw`).
- `runtime/fabric-runtime.py` preserves the `fabric.agent/v1alpha1` contract and fast probe path.
- Compatibility invariants are guarded by `scripts/testing/upstream-compat-contract.test.mjs`.

## 5. Module Ownership & Testing

Every production file in the repository is mapped to a test module in `scripts/testing/test-modules.mjs` and verified by `scripts/testing/test-modules.test.mjs`. Run `npm run test:modules:config` after adding or moving files.
