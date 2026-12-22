import { developmentWorkerConfig, setWorkerConfigForTests } from "../../infra/config/worker-config";
import { generateProjectId, OPENSHELL_ROUTABLE_NAME_MAX_LENGTH, PROJECT_RUNTIME_NAMESPACE_PREFIX } from "./project-runtime-identity";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  developmentControlConfig,
  setControlConfigForTests,
} from "../../infra/config/control-config";
import {
  projectNameLabel,
  projectNamespaceResource,
  type ProjectNamespaceClient,
} from "../../infra/kubernetes/project-namespace-client";
import type { ProjectOpenShellGatewayClient } from "../../infra/kubernetes/project-openshell-gateway-client";
import type { ProjectRuntimeBridgeClient } from "../../infra/kubernetes/project-runtime-bridge-client";
import { createTestPrisma } from "../../infra/test/prisma";
import {
  projectRuntimeNamespace,
  ProjectRuntimeTargetService,
} from "./project-runtime-target-service";

function enabledConfig() {
  const config = developmentControlConfig();
  config.runtime_namespaces.enabled = true;
  return config;
}

function namespaceClient(input?: { reconcileError?: Error }) {
  const reconcile = vi.fn(async (_target: {
    namespace: string;
    projectId: string;
    projectName: string;
  }) => {
    if (input?.reconcileError) throw input.reconcileError;
  });
  const deleteAndWait = vi.fn(async () => undefined);
  return {
    client: { reconcile, deleteAndWait } as ProjectNamespaceClient,
    deleteAndWait,
    reconcile,
  };
}

function gatewayClient() {
  const reconcile = vi.fn(async (_target: {
    namespace: string;
    projectId: string;
    projectName: string;
  }) => undefined);
  const deleteGateway = vi.fn(async () => undefined);
  return {
    client: {
      reconcile,
      delete: deleteGateway,
    } as ProjectOpenShellGatewayClient,
    deleteGateway,
    reconcile,
  };
}

function bridgeClient() {
  const reconcile = vi.fn(async () => undefined);
  return {
    client: { reconcile } as ProjectRuntimeBridgeClient,
    reconcile,
  };
}

afterEach(() => {
  setControlConfigForTests(undefined);
  setWorkerConfigForTests();
});

describe("ProjectRuntimeTargetService", () => {
  it.each([
    [false, false], [false, true], [true, false], [true, true],
  ])("keeps an unhealthy Bridge retryable and recovers (OCP=%s, existing=%s)", async (openshift, existing) => {
    setControlConfigForTests(enabledConfig());
    const config = developmentWorkerConfig();
    config.openshift = { enabled: openshift, imageSourceNamespace: "images" };
    setWorkerConfigForTests(config);
    const db = createTestPrisma();
    const namespaces = namespaceClient();
    const gateways = gatewayClient();
    const bridge = bridgeClient();
    const service = new ProjectRuntimeTargetService(db, namespaces.client, gateways.client, bridge.client);
    if (existing) await service.ensureProjectNamespace("individual");

    bridge.reconcile.mockRejectedValueOnce(new Error("Project Runtime Bridge did not become ready"));
    await expect(service.ensureProjectNamespace("individual")).rejects.toThrow("did not become ready");
    expect(await db.projectRuntimeTarget.findUniqueOrThrow({ where: { projectId: "individual" } }))
      .toMatchObject({ status: "retry", leaseOwner: null, lastError: "Project Runtime Bridge did not become ready" });

    await service.ensureProjectNamespace("individual");
    expect(await db.projectRuntimeTarget.findUniqueOrThrow({ where: { projectId: "individual" } }))
      .toMatchObject({ status: "ready", leaseOwner: null, lastError: null });
  });

  it("reconciles existing ready tenants after upgrade and fences authorization before Gateway", async () => {
    setControlConfigForTests(enabledConfig());
    const config = developmentWorkerConfig();
    config.openshift = { enabled: true, imageSourceNamespace: "images" };
    setWorkerConfigForTests(config);
    const db = createTestPrisma();
    const namespaces = namespaceClient(); const gateway = gatewayClient(); const bridge = bridgeClient();
    const service = new ProjectRuntimeTargetService(db, namespaces.client, gateway.client, bridge.client);
    await service.ensureProjectNamespace("individual");
    const before = await db.projectRuntimeTarget.findUniqueOrThrow({ where: { projectId: "individual" } });
    await db.projectRuntimeTarget.update({ where: { projectId: "individual" }, data: { lastReconciledAt: new Date(0) } });
    expect(await service.reconciliationCandidateIds()).toContain("individual");
    await service.ensureProjectNamespace("individual");
    expect(namespaces.reconcile).toHaveBeenCalledTimes(2);
    expect(namespaces.reconcile).toHaveBeenLastCalledWith(expect.objectContaining({ assertCurrent: expect.any(Function) }));
    expect(namespaces.reconcile.mock.invocationCallOrder[1]).toBeLessThan(gateway.reconcile.mock.invocationCallOrder[1]!);
    expect(await db.projectRuntimeTarget.findUniqueOrThrow({ where: { projectId: "individual" } }))
      .toMatchObject({ namespace: before.namespace, generation: before.generation, status: "ready" });
  });

  it("keeps SCC-denied initialization retryable and never starts Gateway or Bridge", async () => {
    setControlConfigForTests(enabledConfig());
    const config = developmentWorkerConfig();
    config.openshift = { enabled: true, imageSourceNamespace: "images" };
    setWorkerConfigForTests(config);
    const db = createTestPrisma();
    const namespaces = namespaceClient({ reconcileError: new Error("OpenShift SCC authorization failed (HTTP 403)") });
    const gateway = gatewayClient(); const bridge = bridgeClient();
    const service = new ProjectRuntimeTargetService(db, namespaces.client, gateway.client, bridge.client);
    await expect(service.ensureProjectNamespace("individual")).rejects.toThrow("SCC authorization failed");
    expect(gateway.reconcile).not.toHaveBeenCalled();
    expect(bridge.reconcile).not.toHaveBeenCalled();
    expect(await db.projectRuntimeTarget.findUniqueOrThrow({ where: { projectId: "individual" } }))
      .toMatchObject({ status: "retry", leaseOwner: null });
    expect(await service.reconciliationCandidateIds()).toContain("individual");
  });

  it("reuses the Project ID when recovering a missing Namespace target and on reconciliation", async () => {
    setControlConfigForTests(enabledConfig());
    const db = createTestPrisma();
    const projectId = generateProjectId();
    await db.project.create({ data: {
      id: projectId, name: "Generated identity", departmentId: "dep1", createdBy: "local-admin",
    } });
    const namespaces = namespaceClient();
    const gateways = gatewayClient();
    const service = new ProjectRuntimeTargetService(db, namespaces.client, gateways.client, bridgeClient().client);
    await service.ensureProjectNamespace(projectId);
    await service.ensureProjectNamespace(projectId);
    expect(projectId).toMatch(/^tp-[a-z2-7]{13}$/);
    expect(projectId).toHaveLength(16);
    expect(await db.projectRuntimeTarget.findUnique({ where: { projectId } }))
      .toMatchObject({ namespace: projectId, status: "ready" });
    for (const [target] of namespaces.reconcile.mock.calls) {
      expect(target).toMatchObject({ namespace: projectId, projectId });
    }
  });

  it("generates stable opaque DNS-safe Namespace names", () => {
    setControlConfigForTests(enabledConfig());
    const first = projectRuntimeNamespace("customer-support-12345678");
    const second = projectRuntimeNamespace("customer-support-12345678");
    expect(first).toBe(second);
    expect(first).toMatch(/^tp-[a-z2-7]{13}$/);
    expect(first).toHaveLength(16);
    expect(first.startsWith(PROJECT_RUNTIME_NAMESPACE_PREFIX)).toBe(true);
    expect(first).not.toContain("customer-support");
  });

  it("gives distinct Projects distinct OpenShell-compatible names", () => {
    expect(projectRuntimeNamespace("project-a"))
      .not.toBe(projectRuntimeNamespace("project-b"));
  });

  it("keeps two Projects in one Department bound to disjoint Namespace and Gateway targets", async () => {
    setControlConfigForTests(enabledConfig());
    const db = createTestPrisma();
    await db.project.createMany({
      data: [
        {
          createdBy: "local-admin",
          departmentId: "dep1",
          id: "isolation-1",
          name: "Isolation 1",
        },
        {
          createdBy: "local-admin",
          departmentId: "dep1",
          id: "isolation-2",
          name: "Isolation 2",
        },
      ],
    });
    const namespaces = namespaceClient();
    const gateways = gatewayClient();
    const service = new ProjectRuntimeTargetService(
      db,
      namespaces.client,
      gateways.client,
    );

    await service.ensureProjectNamespace("isolation-1");
    await service.ensureProjectNamespace("isolation-2");

    const expectedTargets = [
      {
        namespace: projectRuntimeNamespace("isolation-1"),
        projectId: "isolation-1",
        projectName: "Isolation 1",
      },
      {
        namespace: projectRuntimeNamespace("isolation-2"),
        projectId: "isolation-2",
        projectName: "Isolation 2",
      },
    ];
    expect(namespaces.reconcile.mock.calls.map(([input]) => input))
      .toEqual(expectedTargets);
    expect(gateways.reconcile.mock.calls.map(([input]) => input))
      .toEqual(expectedTargets);
    const persisted = await db.projectRuntimeTarget.findMany({
      where: { projectId: { in: ["isolation-1", "isolation-2"] } },
      orderBy: { projectId: "asc" },
    });
    expect(persisted.map(({ namespace, projectId, status }) => ({
      namespace,
      projectId,
      status,
    }))).toEqual(expectedTargets.map(({ namespace, projectId }) => ({
      namespace,
      projectId,
      status: "ready",
    })));
    expect(new Set(persisted.map(({ namespace }) => namespace)).size).toBe(2);
    await expect(db.project.count({
      where: {
        departmentId: "dep1",
        id: { in: ["isolation-1", "isolation-2"] },
      },
    })).resolves.toBe(2);
  });

  it("ensures one Namespace synchronously and records readiness", async () => {
    setControlConfigForTests(enabledConfig());
    const db = createTestPrisma();
    const fake = namespaceClient();
    const gateway = gatewayClient();
    const bridge = bridgeClient();
    const service = new ProjectRuntimeTargetService(
      db,
      fake.client,
      gateway.client,
      bridge.client,
    );

    await expect(
      service.ensureProjectNamespace("individual"),
    ).resolves.toBe(true);

    expect(fake.reconcile).toHaveBeenCalledWith({
      namespace: projectRuntimeNamespace("individual"),
      projectId: "individual",
      projectName: "admin",
    });
    expect(gateway.reconcile).toHaveBeenCalledWith({
      namespace: projectRuntimeNamespace("individual"),
      projectId: "individual",
      projectName: "admin",
    });
    expect(bridge.reconcile).toHaveBeenCalledWith({
      namespace: projectRuntimeNamespace("individual"),
      projectId: "individual",
      projectName: "admin",
      controlUrl: "http://localhost:5173",
      token: expect.stringMatching(/^tali_prb_v1\./),
    });
    await expect(db.projectRuntimeTarget.findUnique({
      where: { projectId: "individual" },
    })).resolves.toMatchObject({
      observedGeneration: 1,
      status: "ready",
    });
  });

  it("records a failed synchronous ensure without scheduling retries", async () => {
    setControlConfigForTests(enabledConfig());
    const db = createTestPrisma();
    const fake = namespaceClient({
      reconcileError: new Error("Kubernetes API unavailable"),
    });
    const service = new ProjectRuntimeTargetService(db, fake.client);

    await expect(service.ensureProjectNamespace("individual")).rejects.toThrow(
      "Kubernetes API unavailable",
    );
    await expect(db.projectRuntimeTarget.findUnique({
      where: { projectId: "individual" },
    })).resolves.toMatchObject({
      lastError: "Kubernetes API unavailable",
      status: "retry",
    });
  });

  it("does not overlap an active reconciliation lease", async () => {
    setControlConfigForTests(enabledConfig());
    const db = createTestPrisma();
    await db.projectRuntimeTarget.create({
      data: {
        clusterId: "in-cluster",
        leaseExpiresAt: new Date(Date.now() + 60_000),
        leaseOwner: "another-reconciler",
        namespace: projectRuntimeNamespace("individual"),
        projectId: "individual",
        status: "reconciling",
      },
    });
    const fake = namespaceClient();
    const service = new ProjectRuntimeTargetService(db, fake.client);

    await expect(service.ensureProjectNamespace("individual")).rejects.toThrow(
      "changed or started deleting",
    );
    expect(fake.reconcile).not.toHaveBeenCalled();
    await expect(db.projectRuntimeTarget.findUnique({
      where: { projectId: "individual" },
    })).resolves.toMatchObject({
      leaseOwner: "another-reconciler",
      status: "reconciling",
    });
  });

  it("refuses a target assigned to another cluster", async () => {
    const config = enabledConfig();
    config.runtime_namespaces.cluster_id = "replacement-cluster";
    setControlConfigForTests(config);
    const db = createTestPrisma();
    await db.projectRuntimeTarget.create({
      data: {
        clusterId: "in-cluster",
        namespace: projectRuntimeNamespace("individual"),
        projectId: "individual",
      },
    });
    const fake = namespaceClient();
    const service = new ProjectRuntimeTargetService(db, fake.client);

    await expect(service.ensureProjectNamespace("individual")).rejects.toThrow(
      "belongs to cluster in-cluster",
    );
    expect(fake.reconcile).not.toHaveBeenCalled();
  });

  it("runs a complete manual reconciliation once and exits", async () => {
    setControlConfigForTests(enabledConfig());
    const db = createTestPrisma();
    const fake = namespaceClient();
    const service = new ProjectRuntimeTargetService(db, fake.client);

    await expect(service.reconcileAll()).resolves.toEqual({
      failed: 0,
      failures: [],
      ready: 1,
      skipped: 0,
      total: 1,
    });
    expect(fake.reconcile).toHaveBeenCalledTimes(1);
  });

  it("waits for the Project Namespace to disappear during cleanup", async () => {
    const config = enabledConfig();
    setControlConfigForTests(config);
    const db = createTestPrisma();
    await db.projectRuntimeTarget.create({
      data: {
        clusterId: config.runtime_namespaces.cluster_id,
        namespace: projectRuntimeNamespace("individual"),
        projectId: "individual",
      },
    });
    await db.platformSettingsRecord.create({
      data: {
        id: "platform",
        runtimeNamespaceDeletionTimeoutSeconds: 37,
      },
    });
    const fake = namespaceClient();
    const service = new ProjectRuntimeTargetService(db, fake.client);

    await expect(
      service.deleteProjectNamespace("individual"),
    ).resolves.toBe(true);
    expect(fake.deleteAndWait).toHaveBeenCalledWith(
      projectRuntimeNamespace("individual"),
      "individual",
      37_000,
    );
  });
});

describe("projectNamespaceResource", () => {
  it("includes stable ownership and human-readable Project metadata", () => {
    const namespace = projectRuntimeNamespace("project-a");
    const resource = projectNamespaceResource({
      namespace,
      projectId: "project-a",
      projectName: "Customer Support",
    });

    expect(resource).toMatchObject({
      apiVersion: "v1",
      kind: "Namespace",
      metadata: {
        annotations: {
          "tali.io/project-id": "project-a",
          "tali.io/project-name": "Customer Support",
        },
        labels: {
          "app.kubernetes.io/managed-by": "tali",
          "app.kubernetes.io/part-of": "tali",
          "tali.io/project-name": "customer-support",
          "tali.io/runtime-target": "true",
        },
        name: namespace,
      },
    });
  });

  it("uses a stable label fallback for non-Latin Project names", () => {
    expect(projectNameLabel("客户支持")).toMatch(/^project-[a-f0-9]{12}$/);
  });
});


it("rejects an internal source mismatch before installing any tenant workloads", async () => {
  setControlConfigForTests(enabledConfig());
  const config = developmentWorkerConfig();
  config.openshift = { enabled: true, imageSourceNamespace: "authorized" };
  config.project_runtime_bridge = { ...config.project_runtime_bridge, enabled: true,
    image: "image-registry.openshift-image-registry.svc:5000/wrong/control:v1" };
  setWorkerConfigForTests(config);
  const db = createTestPrisma(); const projectId = generateProjectId();
  await db.project.create({ data: { id: projectId, name: "Images", departmentId: "dep1", createdBy: "local-admin" } });
  const namespaces = namespaceClient(); const gateways = gatewayClient(); const bridges = bridgeClient();
  await expect(new ProjectRuntimeTargetService(db, namespaces.client, gateways.client, bridges.client)
    .ensureProjectNamespace(projectId)).rejects.toThrow("image source mismatch");
  expect(namespaces.reconcile).not.toHaveBeenCalled();
  expect(gateways.reconcile).not.toHaveBeenCalled();
  expect(bridges.reconcile).not.toHaveBeenCalled();
});
