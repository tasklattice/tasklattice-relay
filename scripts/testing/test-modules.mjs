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
      "apps/control/server/domains/access-policies/**",
      "apps/control/server/infra/auth/**",
      "apps/control/server/infra/authorization/**",
      "apps/control/server/domains/identity/**",
      "apps/control/server/domains/departments/department-service.ts",
      "apps/control/server/domains/departments/department-settings-service.ts",
      "apps/control/server/domains/departments/department-access.ts",
      "apps/control/server/infra/email/**",
      "apps/control/server/domains/notifications/**",
      "apps/control/server/domains/platform/**",
      "apps/control/server/domains/profiles/**",
      "apps/control/server/domains/projects/**",
      "apps/control/server/domains/runtime-bridge/project-runtime-bridge-token*",
      "apps/control/src/features/account/**",
      "apps/control/src/features/auth/**",
      "apps/control/src/features/project/**",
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
      "apps/control/server/domains/access-policies/**",
      "apps/control/server/infra/auth/**",
      "apps/control/server/infra/authorization/**",
      "apps/control/server/domains/identity/**",
      "apps/control/server/domains/departments/department-service.test.ts",
      "apps/control/server/domains/works/work-routing.test.ts",
      "apps/control/server/domains/departments/department-settings-service.test.ts",
      "apps/control/server/infra/email/**",
      "apps/control/server/domains/notifications/**",
      "apps/control/server/domains/platform/**",
      "apps/control/server/domains/profiles/**",
      "apps/control/server/domains/projects/**",
      "apps/control/server/domains/runtime-bridge/project-runtime-bridge-token.test.ts",
      "apps/control/src/features/account/**",
      "apps/control/src/features/auth/**",
      "apps/control/src/features/project/**",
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
      "apps/control/server/domains/departments/department-inference-store*",
      "apps/control/server/domains/departments/department-budget-lock.ts",
      "apps/control/server/domains/departments/department-inference-service.ts",
      "apps/control/server/domains/departments/department-resource-assignment-service.ts",
      "apps/control/server/domains/model-routings/**",
      "apps/control/server/domains/providers/**",
      "apps/control/server/domains/quotas/**",
      "apps/control/src/features/providers/**",
      "apps/control/src/features/model-cost/**",
    ],
    controlTestPatterns: [
      "apps/control/server/domains/departments/department-inference-store.test.ts",
      "apps/control/server/domains/model-routings/**",
      "apps/control/server/domains/providers/**",
      "apps/control/server/domains/quotas/**",
      "apps/control/src/features/providers/**",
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
      "apps/control/server/domains/instances/**",
      "apps/control/server/infra/jobs/**",
      "apps/control/server/infra/kubernetes/**",
      "apps/control/server/domains/runtime/**",
      "apps/control/server/domains/runtime-policies/**",
      "apps/control/server/domains/runtime-inventory/**",
      "apps/control/server/domains/terminal/**",
      "apps/control/server/domains/workers/**",
      "apps/control/server/domains/works/**",
      "scripts/testing/integration-work-postgres.mjs",
      "apps/control/server/routes/api/v1/projects/*/works/**",
      "apps/control/src/features/works/**",
      "apps/control/src/routes/*/works.tsx",
      "apps/control/src/features/agents/**",
      "apps/control/src/features/instances/**",
      "apps/control/src/lib/agent-platforms*",
      "apps/control/src/lib/terminal-session*",
      "apps/control/src/routes/*instances*",
    ],
    controlTestPatterns: [
      "apps/control/server/domains/instances/**",
      "apps/control/server/infra/jobs/**",
      "apps/control/server/infra/kubernetes/**",
      "apps/control/server/domains/runtime/**",
      "apps/control/server/domains/runtime-policies/**",
      "apps/control/server/domains/runtime-inventory/**",
      "apps/control/server/domains/terminal/**",
      "apps/control/server/domains/workers/**",
      "apps/control/server/domains/works/**",
      "apps/control/src/features/works/**",
      "apps/control/src/features/agents/**",
      "apps/control/src/features/instances/**",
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
      "apps/control/server/domains/evaluations/**",
      "apps/control/server/domains/expert-agents/**",
      "apps/control/server/domains/runtime-bridge/expert-agent-*",
      "apps/control/src/features/expert-agents/**",
      "apps/expert-agent-runtime/**",
    ],
    controlTestPatterns: [
      "apps/control/server/domains/evaluations/**",
      "apps/control/server/domains/expert-agents/**",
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
      "apps/control/server/domains/hindsight-inference/**",
      "apps/control/server/domains/hindsight-router/**",
      "apps/control/server/domains/memories/**",
      "apps/control/server/domains/trajectories/**",
      "apps/control/server/domains/runtime-bridge/memory-runtime-sanitizer.ts",
      "apps/control/server/domains/runtime-bridge/project-memory-runtime-service*",
      "apps/control/server/domains/runtime-bridge/project-hindsight-runtime*",
      "apps/control/src/features/agents/durable-memory-selection*",
      "apps/control/src/features/memory/**",
      "scripts/testing/live-coding-memory.mjs",
      "apps/control/src/routes/-memory-routing.test.ts",
      "scripts/*hindsight*.py",
      "deploy/npm/hindsight-coding-agents/**",
    ],
    controlTestPatterns: [
      "apps/control/server/domains/hindsight-inference/**",
      "apps/control/server/domains/hindsight-router/**",
      "apps/control/server/domains/memories/**",
      "apps/control/server/domains/trajectories/**",
      "apps/control/server/domains/runtime-bridge/project-memory-runtime-service.test.ts",
      "apps/control/server/domains/runtime-bridge/project-hindsight-runtime.test.ts",
      "apps/control/src/features/agents/durable-memory-selection.test.ts",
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
      "apps/control/server/domains/catalog/**",
      "apps/control/server/domains/runtime-bridge/project-vector-database-runtime-service*",
      "apps/control/src/features/vector-database-form-validation*",
      "apps/control/src/features/vector-database-file-browser/**",
      "apps/control/src/routes/-vector-database-validation.test.ts",
      "runtime/integrations/hermes-vector-database-plugin/**",
      "runtime/integrations/tali-vector-database-mcp/**",
    ],
    controlTestPatterns: [
      "apps/control/server/domains/catalog/**",
      "apps/control/server/domains/runtime-bridge/project-vector-database-runtime-service.test.ts",
      "apps/control/src/features/vector-database-form-validation*",
      "apps/control/src/features/vector-database-file-browser/**",
      "apps/control/src/routes/-vector-database-validation.test.ts",
    ],
    pythonTests: [
      "runtime/integrations/hermes-vector-database-plugin/tests/test_client.py",
      "runtime/integrations/tali-vector-database-mcp/test_server.py",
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
      "apps/control/server/domains/agent-garden/**",
      "apps/control/server/domains/mcp/**",
      "apps/expert-agent-runtime/**",
      "apps/control/server/domains/runtime-bridge/project-agent-runtime-service*",
      "apps/control/server/domains/runtime-bridge/project-mcp-gateway-service*",
      "apps/control/src/features/agent-garden/**",
      "apps/control/src/features/mcp/**",
      "apps/control/src/routes/-agent-garden-routing.test.ts",
      "apps/builtin-agents/src/a2a*",
      "packages/openshell-runner/src/hermes-a2a-plugin*",
      "runtime/integrations/hermes-a2a-plugin/**",
      "runtime/integrations/openclaw-a2a-plugin/**",
    ],
    controlTestPatterns: [
      "apps/control/server/domains/agent-garden/**",
      "apps/control/server/domains/mcp/**",
      "apps/control/server/domains/runtime-bridge/project-agent-runtime-service.test.ts",
      "apps/control/server/domains/runtime-bridge/project-mcp-gateway-service.test.ts",
      "apps/control/src/features/agent-garden/**",
      "apps/control/src/features/mcp/**",
      "apps/control/src/routes/-agent-garden-routing.test.ts",
    ],
    pythonTests: [
      "runtime/integrations/hermes-a2a-plugin/tests/test_client.py",
    ],
    nodeTests: ["runtime/integrations/openclaw-a2a-plugin/index.test.mjs"],
    runnerTestPatterns: [
      "packages/openshell-runner/src/hermes-a2a-plugin.test.ts",
    ],
    workspaceTests: [{
      workspace: "@tali/builtin-agents",
      root: "apps/builtin-agents",
      patterns: ["apps/builtin-agents/src/a2a.test.ts"],
    }],
  },
  {
    id: "observability",
    block: "control-plane",
    label: "Control / Audit, runs and observability",
    sourcePatterns: [
      "apps/control/server/domains/audit-logs/**",
      "apps/control/server/infra/observability/**",
      "apps/control/server/domains/overview/**",
      "apps/control/server/domains/runs/**",
      "apps/control/server/domains/traces/**",
      "apps/control/src/features/audit-logs/**",
      "apps/control/src/features/traces/**",
      "runtime/integrations/hermes-run-telemetry/**",
    ],
    controlTestPatterns: [
      "apps/control/server/domains/audit-logs/**",
      "apps/control/server/infra/observability/**",
      "apps/control/server/domains/overview/**",
      "apps/control/server/domains/runs/**",
      "apps/control/src/features/audit-logs/**",
      "apps/control/src/features/traces/**",
    ],
    pythonTests: [
      "runtime/integrations/hermes-run-telemetry/tests/test_plugin.py",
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
      "apps/control/server/infra/api-contracts/**",
      "apps/control/server/infra/config/**",
      "apps/control/server/infra/http/**",
      "apps/control/server/middleware/**",
      "apps/control/server/plugins/**",
      "apps/control/server/routes/**",
      "apps/control/server/infra/secrets/**",
      "apps/control/server/domains/tools/**",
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
      "apps/control/server/infra/api-contracts/**",
      "apps/control/server/infra/config/**",
      "apps/control/server/infra/http/**",
      "apps/control/server/middleware/browser-origin-guard.test.ts",
      "apps/control/server/routes/api/health.test.ts",
      "apps/control/server/infra/secrets/**",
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
      "apps/control/server/domains/agent-ui/**",
      "apps/control/server/middleware/browser-origin-guard.ts",
      "apps/control/server/routes/*/instances/*/ui/**",
      "apps/control/server/routes/_agent-ui/**",
      "apps/control/server/routes/api/v1/projects/*/instances/*/web-ui-sessions.*",
      "scripts/testing/live-agent-ui-path.mjs",
      "apps/control/server/infra/kubernetes/project-namespace-client*",
      "apps/control/server/infra/kubernetes/project-scc*",
      "apps/control/server/infra/kubernetes/project-image-pull*",
      "apps/control/server/infra/kubernetes/project-openshell-gateway-client*",
      "apps/control/server/domains/projects/project-runtime-target-service*",
      "packages/openshell-runner/src/openshell*",
      "packages/openshell-runner/src/web-ui-proxy*",
      "packages/openshell-runner/src/runtime-target*",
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
      "apps/control/server/domains/agent-ui/*.test.ts",
      "apps/control/server/middleware/browser-origin-guard.test.ts",
      "apps/control/server/infra/kubernetes/project-namespace-client.test.ts",
      "apps/control/server/infra/kubernetes/project-image-puller.test.ts",
      "apps/control/server/infra/kubernetes/project-scc.test.ts",
      "apps/control/server/infra/kubernetes/project-image-pull-readiness.test.ts",
      "apps/control/server/infra/kubernetes/project-openshell-gateway-client.test.ts",
      "apps/control/server/domains/projects/project-runtime-target-service.test.ts",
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
    runnerTestPatterns: ["packages/openshell-runner/src/openshell-grpc-client.test.ts", "packages/openshell-runner/src/openshell-observation.test.ts", "packages/openshell-runner/src/runtime-target.test.ts", "packages/openshell-runner/src/web-ui-proxy.test.ts"],
  },
  {
    id: "runtime",
    block: "data-plane",
    label: "Data / Fabric Agent runtimes",
    sourcePatterns: [
      "packages/openshell-runner/src/agent-platform.ts",
      "packages/openshell-runner/src/index.ts",
      "packages/openshell-runner/src/local-runner*",
      "packages/openshell-runner/src/runner-config*",
      "packages/openshell-runner/src/runner-log*",
      "packages/openshell-runner/src/nemoclaw*",
      "packages/openshell-runner/src/sandbox-state*",
      "deploy/docker/agents/Dockerfile.*",
      "deploy/docker/agents/scripts/**",
      "scripts/build-nemoclaw-sandbox.sh",
      "runtime/codex-app-server-bridge.py",
      "runtime/fabric-runtime.py",
      "scripts/check-openshell-nodes.mjs",
      "scripts/prepare-nemoclaw-image-sources.mjs",
      "scripts/prepare-openshell-chart.mjs",
      "deploy/nemoclaw-release.json",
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
      "packages/openshell-runner/src/local-runner.test.ts",
      "packages/openshell-runner/src/nemoclaw*.test.ts",
      "packages/openshell-runner/src/runner-config.test.ts",
      "packages/openshell-runner/src/sandbox-state.test.ts",
    ],
  },
  {
    id: "runtime-integrations",
    block: "data-plane",
    label: "Data / Runtime A2A, Memory, Vector Database, telemetry and Web UI integrations",
    sourcePatterns: [
      "packages/openshell-runner/src/hermes-a2a-plugin*",
      "apps/builtin-agents/**",
      "runtime/integrations/**",
      "apps/control/server/domains/runtime-bridge/project-runtime-bridge-auth.ts",
      "apps/control/server/domains/runtime-bridge/project-runtime-bridge-server.ts",
      "apps/control/server/domains/runtime-bridge/project-runtime-bridge-health*",
    ],
    controlTestPatterns: [
      "apps/control/server/domains/runtime-bridge/project-runtime-bridge-health.test.ts",
    ],
    pythonTests: [
      "runtime/integrations/hermes-a2a-plugin/tests/test_client.py",
      "runtime/integrations/hermes-run-telemetry/tests/test_plugin.py",
      "runtime/integrations/hermes-vector-database-plugin/tests/test_client.py",
      "runtime/integrations/test_hermes_webui_auth_proxy.py",
    ],
    nodeTests: ["runtime/integrations/openclaw-a2a-plugin/index.test.mjs"],
    runnerTestPatterns: [
      "packages/openshell-runner/src/hermes-a2a-plugin.test.ts",
    ],
    workspaceTests: [{
      workspace: "@tali/builtin-agents",
      root: "apps/builtin-agents",
      patterns: ["apps/builtin-agents/src/basic-auth.test.ts", "apps/builtin-agents/src/github.test.ts"],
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
      "apps/control/server/domains/e2e/agent-golden-path.e2e.test.ts",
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
  "apps/control/server/infra/db/**",
  "apps/control/server/infra/generated/**",
  "apps/control/server/infra/test/**",
  "apps/control/tsconfig.json",
  "apps/control/vitest.config.ts",
  "apps/control/vite*.config.ts",
  "packages/openshell-runner/tsconfig.json",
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
