#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function run(label, command, args, cwd = root) {
  console.log(`\n[durable-memory] ${label}`);
  execFileSync(command, args, { cwd, stdio: "inherit", env: process.env });
}

function filesBelow(path) {
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const target = join(path, entry.name);
    if (entry.isDirectory()) return filesBelow(target);
    return statSync(target).isFile() ? [target] : [];
  });
}

function validateProductionHasNoMemoryMocks() {
  const roots = [
    join(root, "apps/control/server/domains/memories"),
    join(root, "apps/control/src/features/memory"),
    join(root, "packages/openshell-runner/src"),
  ];
  const violations = roots.flatMap(filesBelow)
    .filter((path) => /\.(?:ts|tsx)$/.test(path))
    .filter((path) => !/\.(?:test|spec)\.(?:ts|tsx)$/.test(path))
    .filter((path) => !path.includes("/testing/"))
    .filter((path) => {
      const source = readFileSync(path, "utf8");
      return /FakeMemoryProvider|fake-memory-provider|mockMemory(?:Data|Items|Conversations)|memoryDemoData/.test(source);
    })
    .map((path) => relative(root, path));
  if (violations.length) {
    throw new Error(`Production Durable Memory mock/fallback references found:\n${violations.join("\n")}`);
  }
  const factory = readFileSync(
    join(root, "apps/control/server/domains/memories/memory-provider-factory.ts"),
    "utf8",
  );
  if (!factory.includes("HindsightMemoryProvider") || /FakeMemoryProvider/.test(factory)) {
    throw new Error("Production Memory provider factory must select only Hindsight.");
  }
}

const controlTests = [
  "server/domains/instances/instance-service.test.ts",
  "server/domains/memories/durable-memory-feature.test.ts",
  "server/domains/memories/hindsight-memory-provider.integration.test.ts",
  "server/domains/memories/memory-domain.test.ts",
  "server/domains/memories/memory-export-token.test.ts",
  "server/domains/memories/memory-governance-service.test.ts",
  "server/domains/memories/memory-metrics.test.ts",
  "server/domains/memories/memory-outbox-cipher.test.ts",
  "server/domains/memories/memory-provider-factory.test.ts",
  "server/domains/memories/memory-provider.contract.test.ts",
  "server/domains/memories/memory-repository.test.ts",
  "server/domains/memories/memory-service.test.ts",
  "server/domains/projects/project-deletion-service.test.ts",
  "server/domains/runtime-bridge/project-memory-runtime-service.test.ts",
  "server/domains/runtime-bridge/project-hindsight-runtime.test.ts",
  "server/domains/runtime-bridge/project-runtime-bridge-token.test.ts",
  "server/domains/audit-logs/audit-request.test.ts",
  "server/domains/audit-logs/audit-log-service.test.ts",
  "server/infra/authorization/admission-control.test.ts",
  "server/infra/authorization/builtin-roles.test.ts",
  "server/infra/authorization/project-capability-admission-middleware.test.ts",
  "server/infra/authorization/route-capabilities.test.ts",
  "server/infra/observability/structured-logger.test.ts",
  "src/components/agents/durable-memory-selection.test.ts",
  "src/components/layout/app-shell-navigation.test.ts",
  "src/features/memory/memory-ui.test.ts",
  "src/hooks/use-project-permissions.test.ts",
  "src/routes/-memory-routing.test.ts",
];

run(
  "Scenarios 1-13, 15 and security/observability behavior",
  join(root, "node_modules/.bin/vitest"),
  ["run", "--maxWorkers=4", "--testTimeout=15000", ...controlTests],
  join(root, "apps/control"),
);
run(
  "Hermes and Codex runtime integration",
  join(root, "node_modules/.bin/vitest"),
  [
    "run",
    "src/nemoclaw.test.ts",
  ],
  join(root, "packages/openshell-runner"),
);
run("Pinned Hindsight live integration", "npm", ["run", "test:hindsight:integration"]);
run("Kubernetes and monitoring manifests", "node", ["scripts/validate-helm-resources.mjs"]);
run("OpenShift arbitrary-UID manifests", "node", ["scripts/validate-helm-openshift.mjs"]);
run("Database migration file validation", "node", ["scripts/validate-prisma-migrations.mjs"]);

validateProductionHasNoMemoryMocks();

const scenarios = [
  "1 automatic Memory provisioning and binding",
  "2 Agent deletion preserves Memory/Bank/content as unbound",
  "3 same-runtime Hermes continuity",
  "4 Hermes/Pi cross-runtime continuity",
  "5 Fact revision changes current recall",
  "6 invalidate and restore",
  "7 Conversation evidence redaction/deletion invalidates derived content",
  "8 provider outage fails open and outbox delivers exactly once after recovery",
  "9 Project/Memory/Bank/runtime-token isolation",
  "10 bound deletion block and verified retryable Bank deletion",
  "11 secrets excluded from provider, logs, audit, export, metrics and UI",
  "12 role capability and UI visibility matrix",
  "13 reproducible UI loading/empty/error/degraded/deletion/conflict states",
  "14 OpenShift non-root/read-only/minimal-RBAC rendering",
  "15 Project/Instance/Memory behavior on the fresh database baseline",
  "16 production Memory build has no mock provider or fixed fallback data",
];
console.log("\nDurable Memory acceptance passed:");
for (const scenario of scenarios) console.log(`- ${scenario}`);
