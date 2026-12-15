const ALL_CONTROL_MODULE_IDS = [
  "access",
  "inference",
  "agent-lifecycle",
  "expert-agent-delivery",
  "memory",
  "vector-database",
  "a2a",
  "observability",
  "control-ui",
];

export const GOLDEN_PATH_MODULE_ID = "agent-golden-path";

export const TEST_BLOCKS = ["control-plane", "data-plane"];

export const testModules = [
  {
    id: "access",
    block: "control-plane",
    label: "Control / Access and project governance",
    sourcePatterns: [
      "apps/control/server/access-policies/**",
      "apps/control/server/auth/**",
      "apps/control/server/authorization/**",
      "apps/control/server/identity/**",
      "apps/control/server/departments/department-service.ts",
      "apps/control/server/departments/department-settings-service.ts",
      "apps/control/server/departments/department-access.ts",
      "apps/control/server/email/**",
      "apps/control/server/notifications/**",
      "apps/control/server/platform/**",
      "apps/control/server/profiles/**",
      "apps/control/server/projects/**",
      "apps/control/server/runtime-bridge/project-runtime-bridge-token*",
      "apps/control/src/components/account/**",
      "apps/control/src/components/auth/**",
      "apps/control/src/components/project/**",
      "apps/control/src/features/account/**",
      "apps/control/src/hooks/use-project-permissions*",
      "apps/control/src/hooks/use-project-query-scope*",
      "apps/control/src/lib/login-error*",
      "apps/control/src/routes/-access-policies-routing.test.ts",
      "apps/control/src/services/**",
      "apps/control/src/types/**",
      "charts/tali-relay/templates/keycloak.yaml",
      "scripts/configure-dev-keycloak-sso.sh",
      "scripts/lib/dev-keycloak-groups.mjs",
      "scripts/testing/dev-keycloak-groups.test.mjs",
      "scripts/validate-development-defaults.mjs",
    ],
    controlTestPatterns: [
      "apps/control/server/access-policies/**",
      "apps/control/server/auth/**",
      "apps/control/server/authorization/**",
      "apps/control/server/identity/**",
      "apps/control/server/departments/department-service.test.ts",
      "apps/control/server/works/work-routing.test.ts",
      "apps/control/server/departments/department-settings-service.test.ts",
      "apps/control/server/email/**",
      "apps/control/server/notifications/**",
      "apps/control/server/platform/**",
      "apps/control/server/profiles/**",
      "apps/control/server/projects/**",
      "apps/control/server/runtime-bridge/project-runtime-bridge-token.test.ts",
      "apps/control/src/components/account/**",
      "apps/control/src/components/auth/**",
      "apps/control/src/components/project/**",
      "apps/control/src/features/account/**",
      "apps/control/src/hooks/use-project-permissions.test.ts",
      "apps/control/src/hooks/use-project-query-scope.test.ts",
      "apps/control/src/lib/login-error.test.ts",
      "apps/control/src/routes/-access-policies-routing.test.ts",
      "apps/control/src/services/access-context.test.ts",
    ],
    pythonTests: [],
    nodeTests: ["scripts/testing/dev-keycloak-groups.test.mjs"],
    runnerTestPatterns: [],
  },
  {
    id: "inference",
    block: "control-plane",
    label: "Control / Providers, models, routing and quota",
    sourcePatterns: [
      "apps/control/server/departments/department-inference-store*",
      "apps/control/server/departments/department-budget-lock.ts",
      "apps/control/server/departments/department-inference-service.ts",
      "apps/control/server/departments/department-resource-assignment-service.ts",
      "apps/control/server/model-routings/**",
      "apps/control/server/providers/**",
      "apps/control/server/quotas/**",
      "apps/control/src/components/providers/**",
      "apps/control/src/features/model-cost/**",
    ],
    controlTestPatterns: [
      "apps/control/server/departments/department-inference-store.test.ts",
      "apps/control/server/model-routings/**",
      "apps/control/server/providers/**",
      "apps/control/server/quotas/**",
      "apps/control/src/components/providers/**",
      "apps/control/src/features/model-cost/**",
    ],
    pythonTests: [],
    nodeTests: [],
    runnerTestPatterns: [],
  },
  {
    id: "agent-lifecycle",
    block: "control-plane",
    label: "Control / Agent lifecycle, Worker and runtime control",
    sourcePatterns: [
      "apps/control/server/instances/**",
      "apps/control/server/jobs/**",
      "apps/control/server/kubernetes/**",
      "apps/control/server/runtime/**",
      "apps/control/server/runtime-policies/**",
      "apps/control/server/runtime-inventory/**",
      "apps/control/server/terminal/**",
      "apps/control/server/workers/**",
      "apps/control/server/works/**",
      "scripts/testing/integration-work-postgres.mjs",
      "apps/control/server/routes/api/v1/projects/*/works/**",
      "apps/control/src/features/works/**",
      "apps/control/src/routes/*/works.tsx",
      "apps/control/src/components/agents/**",
      "apps/control/src/components/instances/**",
      "apps/control/src/lib/agent-platforms*",
      "apps/control/src/lib/terminal-session*",
      "apps/control/src/routes/*instances*",
    ],
    controlTestPatterns: [
      "apps/control/server/instances/**",
      "apps/control/server/jobs/**",
      "apps/control/server/kubernetes/**",
      "apps/control/server/runtime/**",
      "apps/control/server/runtime-policies/**",
      "apps/control/server/runtime-inventory/**",
      "apps/control/server/terminal/**",
      "apps/control/server/workers/**",
      "apps/control/server/works/**",
      "apps/control/src/features/works/**",
      "apps/control/src/components/agents/**",
      "apps/control/src/components/instances/**",
      "apps/control/src/lib/agent-platforms.test.ts",
      "apps/control/src/lib/terminal-session.test.ts",
    ],
    pythonTests: [],
    nodeTests: [],
    runnerTestPatterns: [],
  },
  {
    id: "expert-agent-delivery",
    block: "control-plane",
    label: "Control / Expert Agent development and delivery",
    sourcePatterns: [
      "apps/control/server/evaluations/**",
      "apps/control/server/expert-agents/**",
      "apps/control/server/runtime-bridge/expert-agent-*",
      "apps/control/src/features/expert-agents/**",
      "apps/expert-agent-runtime/**",
    ],
    controlTestPatterns: [
      "apps/control/server/evaluations/**",
      "apps/control/server/expert-agents/**",
      "apps/control/src/features/expert-agents/**",
      "apps/control/src/routes/-evaluations-role.test.ts",
    ],
    pythonTests: [],
    nodeTests: [],
    runnerTestPatterns: [],
    workspaceTests: [{
      workspace: "@tali/expert-agent-runtime",
      root: "apps/expert-agent-runtime",
      patterns: ["apps/expert-agent-runtime/src/**"],
    }],
  },
  {
    id: "memory",
    block: "control-plane",
    label: "Control / Durable Memory",
    sourcePatterns: [
      "apps/control/server/hindsight-inference/**",
      "apps/control/server/hindsight-router/**",
      "apps/control/server/memories/**",
      "apps/control/server/trajectories/**",
      "apps/control/server/runtime-bridge/memory-runtime-sanitizer.ts",
      "apps/control/server/runtime-bridge/project-memory-runtime-service*",
      "apps/control/server/runtime-bridge/project-hindsight-runtime*",
      "apps/control/src/components/agents/durable-memory-selection*",
      "apps/control/src/features/memory/**",
      "scripts/testing/live-coding-memory.mjs",
      "apps/control/src/routes/-memory-routing.test.ts",
      "scripts/*hindsight*.py",
      "infra/npm/hindsight-coding-agents/**",
    ],
    controlTestPatterns: [
      "apps/control/server/hindsight-inference/**",
      "apps/control/server/hindsight-router/**",
      "apps/control/server/memories/**",
      "apps/control/server/trajectories/**",
      "apps/control/server/runtime-bridge/project-memory-runtime-service.test.ts",
      "apps/control/server/runtime-bridge/project-hindsight-runtime.test.ts",
      "apps/control/src/components/agents/durable-memory-selection.test.ts",
      "apps/control/src/features/memory/**",
      "apps/control/src/routes/-memory-routing.test.ts",
    ],
    pythonTests: [
    ],
    nodeTests: [],
    runnerTestPatterns: [
    ],
  },
  {
    id: "vector-database",
    block: "control-plane",
    label: "Control / Vector Database, Docling, chunking and embedding",
    sourcePatterns: [
      "apps/control/server/catalog/**",
      "apps/control/server/runtime-bridge/project-vector-database-runtime-service*",
      "apps/control/src/features/vector-database-form-validation*",
      "apps/control/src/features/vector-database-file-browser/**",
      "apps/control/src/routes/-vector-database-validation.test.ts",
      "runtime-integrations/hermes-vector-database-plugin/**",
      "runtime-integrations/tali-vector-database-mcp/**",
    ],
    controlTestPatterns: [
      "apps/control/server/catalog/**",
      "apps/control/server/runtime-bridge/project-vector-database-runtime-service.test.ts",
      "apps/control/src/features/vector-database-form-validation*",
      "apps/control/src/features/vector-database-file-browser/**",
      "apps/control/src/routes/-vector-database-validation.test.ts",
    ],
    pythonTests: [
      "runtime-integrations/hermes-vector-database-plugin/tests/test_client.py",
      "runtime-integrations/tali-vector-database-mcp/test_server.py",
    ],
    nodeTests: [],
    runnerTestPatterns: [
    ],
  },
  {
    id: "a2a",
    block: "control-plane",
    label: "Control / A2A Registry, discovery and delegation",
    sourcePatterns: [
      "apps/control/server/agent-garden/**",
      "apps/control/server/mcp/**",
      "apps/expert-agent-runtime/**",
      "apps/control/server/runtime-bridge/project-agent-runtime-service*",
      "apps/control/server/runtime-bridge/project-mcp-gateway-service*",
      "apps/control/src/components/agent-garden/**",
      "apps/control/src/components/mcp/**",
      "apps/control/src/routes/-agent-garden-routing.test.ts",
      "apps/example-mcp-server/src/a2a*",
      "apps/runner/src/hermes-a2a-plugin*",
      "runtime-integrations/hermes-a2a-plugin/**",
      "runtime-integrations/openclaw-a2a-plugin/**",
    ],
    controlTestPatterns: [
      "apps/control/server/agent-garden/**",
      "apps/control/server/mcp/**",
      "apps/control/server/runtime-bridge/project-agent-runtime-service.test.ts",
      "apps/control/server/runtime-bridge/project-mcp-gateway-service.test.ts",
      "apps/control/src/components/agent-garden/**",
      "apps/control/src/components/mcp/**",
      "apps/control/src/routes/-agent-garden-routing.test.ts",
    ],
    pythonTests: [
      "runtime-integrations/hermes-a2a-plugin/tests/test_client.py",
    ],
    nodeTests: ["runtime-integrations/openclaw-a2a-plugin/index.test.mjs"],
    runnerTestPatterns: [
      "apps/runner/src/hermes-a2a-plugin.test.ts",
    ],
    workspaceTests: [{
      workspace: "@tali/example-mcp-server",
      root: "apps/example-mcp-server",
      patterns: ["apps/example-mcp-server/src/a2a.test.ts"],
    }],
  },
  {
    id: "observability",
    block: "control-plane",
    label: "Control / Audit, runs and observability",
    sourcePatterns: [
      "apps/control/server/audit-logs/**",
      "apps/control/server/observability/**",
      "apps/control/server/overview/**",
      "apps/control/server/runs/**",
      "apps/control/server/traces/**",
      "apps/control/src/features/audit-logs/**",
      "apps/control/src/features/traces/**",
      "runtime-integrations/hermes-run-telemetry/**",
    ],
    controlTestPatterns: [
      "apps/control/server/audit-logs/**",
      "apps/control/server/observability/**",
      "apps/control/server/overview/**",
      "apps/control/server/runs/**",
      "apps/control/src/features/audit-logs/**",
      "apps/control/src/features/traces/**",
    ],
    pythonTests: [
      "runtime-integrations/hermes-run-telemetry/tests/test_plugin.py",
    ],
    nodeTests: [],
    runnerTestPatterns: [],
  },
  {
    id: "control-ui",
    block: "control-plane",
    label: "Control / UI shell and HTTP contracts",
    sourcePatterns: [
      "apps/control/server/*.ts",
      "apps/control/server/api-contracts/**",
      "apps/control/server/config/**",
      "apps/control/server/http/**",
      "apps/control/server/middleware/**",
      "apps/control/server/plugins/**",
      "apps/control/server/routes/**",
      "apps/control/server/secrets/**",
      "apps/control/server/tools/**",
      "apps/control/src/**",
      "apps/control/src/components/layout/**",
      "apps/control/src/components/shared/**",
      "apps/control/src/components/ui/**",
      "apps/control/src/i18n/**",
      "apps/control/src/lib/api*",
      "apps/control/src/lib/csv*",
      "apps/control/src/lib/help-content*",
      "apps/control/src/lib/project-storage*",
      "apps/control/src/lib/uuid*",
      "apps/control/src/styles*.test.ts",
    ],
    controlTestPatterns: [
      "apps/control/server/api-contracts/**",
      "apps/control/server/config/**",
      "apps/control/server/http/**",
      "apps/control/server/middleware/browser-origin-guard.test.ts",
      "apps/control/server/routes/api/health.test.ts",
      "apps/control/server/secrets/**",
      "apps/control/src/components/layout/**",
      "apps/control/src/components/shared/**",
      "apps/control/src/components/ui/**",
      "apps/control/src/i18n/**",
      "apps/control/src/features/project-overview/**",
      "apps/control/src/features/skills/**",
      "apps/control/src/lib/canonical-origin.test.ts",
      "apps/control/src/lib/api.test.ts",
      "apps/control/src/lib/csv.test.ts",
      "apps/control/src/lib/help-content.test.ts",
      "apps/control/src/lib/project-storage.test.ts",
      "apps/control/src/lib/uuid.test.ts",
      "apps/control/src/styles*.test.ts",
    ],
    pythonTests: [],
    nodeTests: [],
    runnerTestPatterns: [],
  },
  {
    id: "openshell-isolation",
    block: "data-plane",
    label: "Data / OpenShell multi-tenant isolation",
    sourcePatterns: [
      "apps/control/server/agent-ui/**",
      "apps/control/server/middleware/browser-origin-guard.ts",
      "apps/control/server/routes/*/instances/*/ui/**",
      "apps/control/server/routes/_agent-ui/**",
      "apps/control/server/routes/api/v1/projects/*/instances/*/web-ui-sessions.*",
      "scripts/testing/live-agent-ui-path.mjs",
      "apps/control/server/kubernetes/project-namespace-client*",
      "apps/control/server/kubernetes/project-scc*",
      "apps/control/server/kubernetes/project-image-pull*",
      "apps/control/server/kubernetes/project-openshell-gateway-client*",
      "apps/control/server/projects/project-runtime-target-service*",
      "apps/runner/src/openshell*",
      "apps/runner/src/web-ui-proxy*",
      "apps/runner/src/runtime-target*",
      "charts/tali-relay/**",
      ".github/actions/publish-rc-image/**",
      ".github/workflows/release-control-plane.yml",
      "scripts/control-plane-release.mjs",
      "scripts/ocp-runtime-image-plan.mjs",
      "scripts/package-control-plane-chart.sh",
      "scripts/validate-chart-credentials.mjs",
      "scripts/testing/chart-credentials.test.mjs",
      "scripts/testing/control-plane-release.test.mjs",
      "scripts/testing/control-image-smoke.mjs",
      "scripts/testing/live-orbstack-upgrade.mjs",
      "scripts/testing/openshift-image-puller-rbac.test.mjs",
      "scripts/testing/credential-bootstrap.test.mjs",
      "scripts/credential-bootstrap/**",
      "scripts/testing/helm-bootstrap-fixture.*",
      "scripts/testing/credential-bootstrap-containers.mjs",
      "scripts/testing/live-credential-bootstrap.mjs",
      "scripts/lib/dev-control-api.sh",
      "scripts/deploy-local.sh",
      "scripts/deploy-k8s-readonly-mcp-local.sh",
      "scripts/configure-dev-k8s-agent.mjs",
    ],
    controlTestPatterns: [
      "apps/control/server/agent-ui/*.test.ts",
      "apps/control/server/middleware/browser-origin-guard.test.ts",
      "apps/control/server/kubernetes/project-namespace-client.test.ts",
      "apps/control/server/kubernetes/project-image-puller.test.ts",
      "apps/control/server/kubernetes/project-scc.test.ts",
      "apps/control/server/kubernetes/project-image-pull-readiness.test.ts",
      "apps/control/server/kubernetes/project-openshell-gateway-client.test.ts",
      "apps/control/server/projects/project-runtime-target-service.test.ts",
    ],
    pythonTests: [],
    nodeTests: [
      "scripts/testing/chart-credentials.test.mjs",
      "scripts/testing/project-openshell-owner.test.mjs",
      "scripts/testing/delete-local.test.mjs",
      "scripts/testing/dev-k8s-agent.test.mjs",
      "scripts/testing/create-kind-ci.test.mjs",
      "scripts/testing/control-plane-release.test.mjs",
      "scripts/testing/openshift-image-puller-rbac.test.mjs",
      "scripts/testing/credential-bootstrap.test.mjs",
    ],
    runnerTestPatterns: ["apps/runner/src/openshell-grpc-client.test.ts", "apps/runner/src/openshell-observation.test.ts", "apps/runner/src/runtime-target.test.ts", "apps/runner/src/web-ui-proxy.test.ts"],
  },
  {
    id: "runtime",
    block: "data-plane",
    label: "Data / Fabric Agent runtimes",
    sourcePatterns: [
      "apps/runner/src/agent-platform.ts",
      "apps/runner/src/index.ts",
      "apps/runner/src/local-runner*",
      "apps/runner/src/runner-config*",
      "apps/runner/src/runner-log*",
      "apps/runner/src/nemoclaw*",
      "apps/runner/src/sandbox-state*",
      "infra/docker/agents/Dockerfile.*",
      "infra/docker/agents/scripts/**",
      "scripts/build-nemoclaw-sandbox.sh",
      "scripts/codex-app-server-bridge.py",
      "scripts/fabric-runtime.py",
      "scripts/check-openshell-nodes.mjs",
      "scripts/prepare-nemoclaw-image-sources.mjs",
      "scripts/prepare-openshell-chart.mjs",
      "infra/nemoclaw-release.json",
      "scripts/verify-hermes-*",
    ],
    controlTestPatterns: [],
    pythonTests: ["scripts/testing/fabric-runtime.test.py"],
    nodeTests: [
      "scripts/testing/nemoclaw-source-cache.test.mjs",
      "scripts/testing/openshell-nodes.test.mjs",
      "scripts/testing/upstream-compat-contract.test.mjs",
    ],
    runnerTestPatterns: [
      "apps/runner/src/local-runner.test.ts",
      "apps/runner/src/nemoclaw*.test.ts",
      "apps/runner/src/runner-config.test.ts",
      "apps/runner/src/sandbox-state.test.ts",
    ],
  },
  {
    id: "runtime-integrations",
    block: "data-plane",
    label: "Data / Runtime A2A, Memory, Vector Database, telemetry and Web UI integrations",
    sourcePatterns: [
      "apps/runner/src/hermes-a2a-plugin*",
      "apps/example-mcp-server/**",
      "runtime-integrations/**",
      "apps/control/server/runtime-bridge/project-runtime-bridge-auth.ts",
      "apps/control/server/runtime-bridge/project-runtime-bridge-server.ts",
      "apps/control/server/runtime-bridge/project-runtime-bridge-health*",
    ],
    controlTestPatterns: [
      "apps/control/server/runtime-bridge/project-runtime-bridge-health.test.ts",
    ],
    pythonTests: [
      "runtime-integrations/hermes-a2a-plugin/tests/test_client.py",
      "runtime-integrations/hermes-run-telemetry/tests/test_plugin.py",
      "runtime-integrations/hermes-vector-database-plugin/tests/test_client.py",
      "runtime-integrations/test_hermes_webui_auth_proxy.py",
    ],
    nodeTests: ["runtime-integrations/openclaw-a2a-plugin/index.test.mjs"],
    runnerTestPatterns: [
      "apps/runner/src/hermes-a2a-plugin.test.ts",
    ],
    workspaceTests: [{
      workspace: "@tali/example-mcp-server",
      root: "apps/example-mcp-server",
      patterns: ["apps/example-mcp-server/src/basic-auth.test.ts", "apps/example-mcp-server/src/github.test.ts"],
    }],
  },
  {
    id: GOLDEN_PATH_MODULE_ID,
    scope: "cross-plane",
    label: "Cross-plane / Agent golden path",
    sourcePatterns: [
      ".github/workflows/live-hermes-e2e.yml",
      "scripts/testing/live-hermes-e2e-lib.mjs",
      "scripts/testing/live-hermes-golden-path*",
      "scripts/testing/live-hermes-chat-tools.mjs",
      "scripts/testing/live-hermes-mcp.mjs",
    ],
    controlTestPatterns: [
      "apps/control/server/e2e/agent-golden-path.e2e.test.ts",
    ],
    pythonTests: [],
    nodeTests: [
      "scripts/testing/live-hermes-golden-path.test.mjs",
    ],
    runnerTestPatterns: [],
  },
];

const GLOBAL_PATTERNS = [
  ".github/actions/setup-node-workspace/**",
  ".github/workflows/pr-ci.yml",
  "apps/control/prisma/**",
  "apps/control/prisma.config.ts",
  "apps/control/server/db/**",
  "apps/control/server/generated/**",
  "apps/control/server/test/**",
  "apps/control/tsconfig.json",
  "apps/control/vitest.config.ts",
  "apps/control/vite*.config.ts",
  "apps/runner/tsconfig.json",
  "package-lock.json",
  "package.json",
  "packages/contracts/**",
  "scripts/testing/**",
  "tsconfig.base.json",
];

const GOLDEN_PATH_DEPENDENCIES = new Set([
  "access",
  "inference",
  "agent-lifecycle",
  "expert-agent-delivery",
  "memory",
  "vector-database",
  "a2a",
  "openshell-isolation",
  "runtime",
  "runtime-integrations",
]);

function escapeRegularExpression(value) {
  return value.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
}

export function globToRegularExpression(pattern) {
  const source = pattern
    .split("**")
    .map((part) => escapeRegularExpression(part).replaceAll("*", "[^/]*"))
    .join(".*");
  return new RegExp(`^${source}$`);
}

export function matchesAny(path, patterns) {
  return patterns.some((pattern) => globToRegularExpression(pattern).test(path));
}

export function selectTestModuleIds(changedPaths) {
  const normalized = [...new Set(changedPaths.map((path) => path.trim()))]
    .filter(Boolean)
    .map((path) => path.replaceAll("\\", "/").replace(/^\.\//, ""));
  if (normalized.some((path) => matchesAny(path, GLOBAL_PATTERNS))) {
    return testModules.map(({ id }) => id);
  }

  const selected = new Set();
  for (const path of normalized) {
    let matched = false;
    for (const module of testModules) {
      if (matchesAny(path, module.sourcePatterns)) {
        selected.add(module.id);
        matched = true;
      }
    }
    // A new Control file must not silently escape tests while the map catches up.
    if (!matched && path.startsWith("apps/control/")) {
      for (const id of ALL_CONTROL_MODULE_IDS) selected.add(id);
    }
  }
  if ([...selected].some((id) => GOLDEN_PATH_DEPENDENCIES.has(id))) {
    selected.add(GOLDEN_PATH_MODULE_ID);
  }
  return testModules
    .map(({ id }) => id)
    .filter((id) => selected.has(id));
}

export function sourceOwnerModuleIds(path) {
  const normalized = path.replaceAll("\\", "/").replace(/^\.\//, "");
  return testModules
    .filter((module) => matchesAny(normalized, module.sourcePatterns))
    .map(({ id }) => id);
}

export function isGlobalTestInfrastructurePath(path) {
  const normalized = path.replaceAll("\\", "/").replace(/^\.\//, "");
  return matchesAny(normalized, GLOBAL_PATTERNS);
}

export function moduleMatrix(moduleIds) {
  const selected = new Set(moduleIds);
  return {
    include: testModules
      .filter(({ id }) => selected.has(id))
      .map(({ id, label, block, scope }) => ({
        module: id,
        label,
        block: block ?? scope,
      })),
  };
}

export function testModule(id) {
  return testModules.find((module) => module.id === id);
}
