import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import test from "node:test";
import {
  GOLDEN_PATH_MODULE_ID,
  TEST_BLOCKS,
  isGlobalTestInfrastructurePath,
  matchesAny,
  moduleMatrix,
  selectTestModuleIds,
  sourceOwnerModuleIds,
  testModules,
} from "./test-modules.mjs";
import { testScenarios } from "./test-scenarios.mjs";

const root = resolve(import.meta.dirname, "../..");

test("prepares the Worker chart before modules that render OpenShell", () => {
  // This suite also runs before npm ci, so keep workflow checks dependency-free.
  const workflow = readFileSync(join(root, ".github/workflows/pr-ci.yml"), "utf8");
  const moduleJob = workflow.split("\n  module_tests:\n")[1]?.split(/\n  [\w-]+:\n/)[0];
  assert.ok(moduleJob, "missing module test job");
  const steps = moduleJob.split(/^      - /m).slice(1);
  const helmIndex = steps.findIndex((step) => step.includes("uses: azure/setup-helm@"));
  const chartIndex = steps.findIndex((step) => step.includes("run: npm run helm:package:worker"));
  const testIndex = steps.findIndex((step) => step.includes("run: npm run test:module"));
  assert.ok(helmIndex >= 0 && chartIndex > helmIndex && testIndex > chartIndex,
    "install Helm and package the Worker chart before running tests");
  for (const index of [helmIndex, chartIndex]) {
    const modules = steps[index].match(/if: contains\(fromJSON\('([^']+)'\), matrix\.module\)/)?.[1];
    assert.ok(modules, "chart prerequisites must select their test modules");
    for (const id of ["access", "agent-lifecycle", "openshell-isolation"]) {
      assert.ok(JSON.parse(modules).includes(id), `${id} is missing a chart prerequisite`);
    }
  }
  const dependencyIndex = steps.findIndex((step) => step.includes("run: npm run helm:dependencies"));
  assert.ok(dependencyIndex > helmIndex && dependencyIndex < testIndex,
    "prepare Relay chart dependencies before configuration tests");
  const dependencyModules = steps[dependencyIndex].match(/if: contains\(fromJSON\('([^']+)'\), matrix\.module\)/)?.[1];
  assert.ok(dependencyModules, "Relay chart prerequisites must select their test modules");
  for (const id of ["agent-lifecycle", "openshell-isolation", "control-ui", "runtime"]) {
    assert.ok(JSON.parse(dependencyModules).includes(id), `${id} is missing Relay chart dependencies`);
  }
});

function filesBelow(path) {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const target = join(path, entry.name);
    return entry.isDirectory() ? filesBelow(target) : [target];
  });
}

test("selects only the direct UI module for an isolated visual helper", () => {
  assert.deepEqual(
    selectTestModuleIds(["apps/control/src/components/ui/select.tsx"]),
    ["control-ui"],
  );
});

test("adds the cross-component golden path to core Agent dependencies", () => {
  assert.deepEqual(
    selectTestModuleIds([
      "apps/control/server/domains/memories/memory-service.ts",
      "apps/control/server/domains/agent-garden/agent-discovery.ts",
    ]),
    ["memory", "a2a", GOLDEN_PATH_MODULE_ID],
  );
});

test("runs every module for shared contracts and test infrastructure", () => {
  const expected = testModules.map(({ id }) => id);
  assert.deepEqual(
    selectTestModuleIds(["packages/contracts/src/instances.ts"]),
    expected,
  );
  assert.deepEqual(
    selectTestModuleIds(["scripts/testing/run-test-module.mjs"]),
    expected,
  );
});

test("Work changes select lifecycle coverage and the cross-component golden path", () => {
  for (const path of [
    "apps/control/server/domains/works/work-worker.ts",
    "apps/control/server/routes/api/v1/projects/[projectId]/works/index.ts",
    "apps/control/src/features/works/work-page.tsx",
    "apps/control/src/routes/$projectId/works.tsx",
  ]) {
    assert.ok(sourceOwnerModuleIds(path).includes("agent-lifecycle"), path);
    const selected = selectTestModuleIds([path]);
    assert.ok(selected.includes("agent-lifecycle"), path);
    assert.ok(selected.includes(GOLDEN_PATH_MODULE_ID), path);
  }
  const lifecycle = testModules.find(({ id }) => id === "agent-lifecycle");
  for (const name of ["work-domain", "work-routing", "work.postgres"]) {
    assert.ok(matchesAny(`apps/control/server/domains/works/${name}.test.ts`, lifecycle.controlTestPatterns));
  }
  const access = testModules.find(({ id }) => id === "access");
  assert.ok(matchesAny("apps/control/server/domains/works/work-routing.test.ts", access.controlTestPatterns));
});

test("fails safe for an unmapped Control path", () => {
  const selected = selectTestModuleIds([
    "apps/control/server/new-component/new-service.ts",
  ]);
  for (const id of [
    "access",
    "inference",
    "agent-lifecycle",
    "memory",
    "vector-database",
    "a2a",
    "observability",
    "control-ui",
    GOLDEN_PATH_MODULE_ID,
  ]) {
    assert.ok(selected.includes(id), `expected ${id} to be selected`);
  }
});

test("routes origin, access and bootstrap changes to their regression suites", () => {
  for (const [path, id] of [
    ["apps/control/server/middleware/browser-origin-guard.ts", "openshell-isolation"],
    ["apps/control/src/lib/login-error.ts", "access"],
    ["apps/control/src/services/access-context.ts", "access"],
    ["scripts/credential-bootstrap/bootstrap-secrets.mjs", "openshell-isolation"],
  ]) {
    assert.ok(selectTestModuleIds([path]).includes(id), `${path} must select ${id}`);
  }
  for (const [path, id] of [
    ["apps/control/server/middleware/browser-origin-guard.test.ts", "openshell-isolation"],
    ["apps/control/server/routes/api/health.test.ts", "control-ui"],
    ["apps/control/src/lib/login-error.test.ts", "access"],
    ["apps/control/src/services/access-context.test.ts", "access"],
  ]) {
    const module = testModules.find((entry) => entry.id === id);
    assert.ok(matchesAny(path, module.controlTestPatterns), `${path} must run in ${id}`);
  }
});

test("does not schedule test jobs for documentation-only changes", () => {
  const modules = selectTestModuleIds(["docs/testing-strategy.md"]);
  assert.deepEqual(modules, []);
  assert.deepEqual(moduleMatrix(modules), { include: [] });
});

test("routes Keycloak integration changes through Access and the golden path", () => {
  const modules = selectTestModuleIds(["scripts/configure-dev-keycloak-sso.sh"]);
  assert.ok(modules.includes("access"));
  assert.ok(modules.includes(GOLDEN_PATH_MODULE_ID));
});

test("keeps external components as independent integration suites", () => {
  const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const integrationScripts = Object.fromEntries(
    Object.entries(packageJson.scripts)
      .filter(([name]) => name.startsWith("test:integration:")),
  );
  assert.deepEqual(
    Object.keys(integrationScripts),
    [
      "test:integration:litellm",
      "test:integration:keycloak",
      "test:integration:memory",
      "test:integration:vector-database",
      "test:integration:a2a",
    ],
  );
  for (const script of Object.values(integrationScripts)) {
    assert.doesNotMatch(String(script), /DEEPSEEK_API_KEY|NVAPI_API_KEY/);
  }
});

test("keeps the generated scenario catalog executable and cost-safe", () => {
  const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const moduleIds = new Set(testModules.map(({ id }) => id));
  assert.equal(new Set(testScenarios.map(({ id }) => id)).size, testScenarios.length);
  for (const scenario of testScenarios) {
    assert.ok(moduleIds.has(scenario.module), `${scenario.id} has no module owner`);
    const scriptName = scenario.command.match(/npm run ([\w:-]+)/)?.[1];
    assert.ok(scriptName && packageJson.scripts[scriptName], `${scenario.id} has no package script`);
    if (scenario.execution === "automatic") {
      assert.equal(scenario.cost, "zero model cost");
      assert.doesNotMatch(
        `${scenario.command} ${packageJson.scripts[scriptName]}`,
        /DEEPSEEK_API_KEY|NVAPI_API_KEY/,
      );
    }
    if (scenario.cost !== "zero model cost") {
      assert.equal(scenario.execution, "manual", `${scenario.id} can spend automatically`);
    }
  }
});

test("organizes modules under Control and Data, with one cross-block suite", () => {
  assert.deepEqual(
    [...new Set(testModules.map(({ block }) => block).filter(Boolean))],
    TEST_BLOCKS,
  );
  assert.ok(
    testModules.filter(({ block }) => block === "control-plane").length >= 2,
  );
  assert.ok(
    testModules.filter(({ block }) => block === "data-plane").length >= 2,
  );
  assert.deepEqual(
    testModules.filter(({ scope }) => scope === "cross-plane").map(({ id }) => id),
    [GOLDEN_PATH_MODULE_ID],
  );
});

test("gives every production source an explicit module owner", () => {
  const productionSources = [
    ...filesBelow(join(root, "apps/control")),
    ...filesBelow(join(root, "packages/openshell-runner")),
    ...filesBelow(join(root, "apps/builtin-agents")),
    ...filesBelow(join(root, "apps/expert-agent-runtime")),
    ...filesBelow(join(root, "runtime/integrations")),
  ]
    .map((path) => relative(root, path).replaceAll("\\", "/"))
    .filter((path) => /\.(?:mjs|py|ts|tsx)$/.test(path))
    .filter((path) => !/(?:^|\/)(?:\.output|dist|node_modules)(?:\/|$)/.test(path))
    .filter((path) => !/\.test\.(?:mjs|ts|tsx)$/.test(path))
    .filter((path) => !/(?:^|\/)test_.*\.py$/.test(path))
    .filter((path) => !isGlobalTestInfrastructurePath(path));
  assert.deepEqual(
    productionSources.filter((path) => sourceOwnerModuleIds(path).length === 0),
    [],
  );
});

test("requires every module row to resolve deterministic test evidence", () => {
  const sourceTests = [
    ...filesBelow(join(root, "apps/control")),
    ...filesBelow(join(root, "packages/openshell-runner")),
    ...filesBelow(join(root, "apps/builtin-agents")),
    ...filesBelow(join(root, "apps/expert-agent-runtime")),
  ]
    .map((path) => relative(root, path).replaceAll("\\", "/"))
    .filter((path) => /\.test\.(?:ts|tsx)$/.test(path))
    .filter((path) => !/\.live\.test\.(?:ts|tsx)$/.test(path));
  for (const module of testModules) {
    const matchedSourceTests = sourceTests.filter((path) => matchesAny(path, [
      ...module.controlTestPatterns,
      ...module.runnerTestPatterns,
      ...(module.workspaceTests ?? []).flatMap((entry) => entry.patterns),
    ]));
    const explicitTests = [...module.pythonTests, ...module.nodeTests]
      .filter((path) => existsSync(join(root, path)));
    assert.ok(
      matchedSourceTests.length + explicitTests.length > 0,
      `${module.id} does not resolve any deterministic test evidence`,
    );
  }
});

test("assigns every deterministic Control, Runner and runtime integration test", () => {
  const sourceTests = [
    ...filesBelow(join(root, "apps/control")),
    ...filesBelow(join(root, "packages/openshell-runner")),
    ...filesBelow(join(root, "apps/builtin-agents")),
    ...filesBelow(join(root, "apps/expert-agent-runtime")),
  ]
    .map((path) => relative(root, path).replaceAll("\\", "/"))
    .filter((path) => /\.test\.(?:ts|tsx)$/.test(path))
    .filter((path) => !/\.live\.test\.(?:ts|tsx)$/.test(path));
  const sourcePatterns = testModules.flatMap((module) => [
    ...module.controlTestPatterns,
    ...module.runnerTestPatterns,
    ...(module.workspaceTests ?? []).flatMap((entry) => entry.patterns),
  ]);
  assert.deepEqual(
    sourceTests.filter((path) => !matchesAny(path, sourcePatterns)),
    [],
  );

  const pythonTests = filesBelow(join(root, "runtime/integrations"))
    .map((path) => relative(root, path).replaceAll("\\", "/"))
    .filter((path) => /(?:^|\/)test_.*\.py$/.test(path));
  const assignedPythonTests = new Set(
    testModules.flatMap((module) => module.pythonTests),
  );
  assert.deepEqual(
    pythonTests.filter((path) => !assignedPythonTests.has(path)),
    [],
  );

  const nodeTests = filesBelow(join(root, "scripts/testing"))
    .map((path) => relative(root, path).replaceAll("\\", "/"))
    .filter((path) => /\.test\.mjs$/.test(path))
    .filter((path) => !path.endsWith("/test-modules.test.mjs"));
  const assignedNodeTests = new Set(
    testModules.flatMap((module) => module.nodeTests),
  );
  assert.deepEqual(
    nodeTests.filter((path) => !assignedNodeTests.has(path)),
    [],
  );
});
