import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { V1Namespace } from "@kubernetes/client-node";
import { createTestPrisma } from "../../infra/test/prisma";
import { developmentControlConfig, setControlConfigForTests } from "../../infra/config/control-config";
import { projectRuntimeNamespace } from "./project-runtime-identity";
import { ProjectNamespaceCheckService } from "./project-namespace-check";

describe("Project Namespace live check", () => {
  let db: ReturnType<typeof createTestPrisma>;
  const namespace = projectRuntimeNamespace("individual");
  let observed: V1Namespace;
  beforeEach(async () => {
    const config = developmentControlConfig();
    config.runtime_namespaces.enabled = true;
    setControlConfigForTests(config);
    db = createTestPrisma();
    await db.projectRuntimeTarget.create({ data: {
      projectId: "individual", namespace, clusterId: config.runtime_namespaces.cluster_id, status: "ready",
    } });
    await db.platformSettingsRecord.create({ data: { id: "platform", workerRuntime: {
      reportedAt: new Date().toISOString(), workerId: "worker", ready: true, kubernetesAccess: true, projectTargetRouting: false,
      projectIsolation: { controlUrl: config.server.internal_url!, resources: [] },
    } } });
    observed = {
      metadata: { name: namespace, uid: "namespace-uid", annotations: { "tali.io/project-id": "individual", "tali.io/project-name": "admin" }, labels: {
        "app.kubernetes.io/managed-by": "tali", "app.kubernetes.io/part-of": "tali",
        "tali.io/runtime-target": "true", "tali.io/project-name": "admin",
      } }, status: { phase: "Active" },
    };
  });
  afterEach(async () => { await db.$disconnect(); setControlConfigForTests(undefined); });

  it("verifies the live Namespace without mutating recorded initialization", async () => {
    const read = vi.fn(async () => observed);
    const result = await new ProjectNamespaceCheckService(db, read).check("individual");
    expect(result.healthy).toBe(true);
    expect(result.checks).toHaveLength(7);
    expect(read).toHaveBeenCalledWith(namespace);
  });
  it.each([404, 403, 500])("reports Kubernetes %s even when the database says ready", async (code) => {
    const read = vi.fn(async () => { throw { code }; });
    const result = await new ProjectNamespaceCheckService(db, read).check("individual");
    expect(result.healthy).toBe(false);
    expect(result.checks.at(-1)).toMatchObject({ id: "namespace", status: code === 404 ? "failed" : "unavailable" });
    expect(await db.projectRuntimeTarget.findUnique({ where: { projectId: "individual" } })).toMatchObject({ status: "ready", generation: 1 });
  });
  it("rejects another Project's Namespace ownership", async () => {
    observed.metadata!.annotations!["tali.io/project-id"] = "another-project";
    const readResource = vi.fn();
    const result = await new ProjectNamespaceCheckService(db, async () => observed, readResource).check("individual");
    expect(result.healthy).toBe(false);
    expect(result.checks.find((check) => check.id === "owner")?.status).toBe("failed");
    expect(readResource).not.toHaveBeenCalled();
  });
  it.each(["missing", "stale", "unready", "render-failed"])("does not report healthy with a %s Worker inventory", async mode => {
    const report = { reportedAt: new Date(mode === "stale" ? 0 : Date.now()).toISOString(), workerId: "worker", ready: mode !== "unready",
      kubernetesAccess: true, projectTargetRouting: true,
      ...(mode !== "missing" ? { projectIsolation: { controlUrl: "http://control.default.svc.cluster.local", resources: [],
        ...(mode === "render-failed" ? { unavailable: "Worker could not build the deployed isolation inventory." } : {}) } } : {}) };
    await db.platformSettingsRecord.update({ where: { id: "platform" }, data: { workerRuntime: report } });
    const readResource = vi.fn();
    const result = await new ProjectNamespaceCheckService(db, async () => observed, readResource).check("individual");
    expect(result.healthy).toBe(false);
    expect(result.checks.at(-1)).toMatchObject({ id: "isolation-inventory", status: "unavailable" });
    expect(readResource).not.toHaveBeenCalled();
  });
  it("reports terminating Namespaces and missing management metadata", async () => {
    observed.metadata!.deletionTimestamp = new Date();
    observed.metadata!.labels = {};
    const result = await new ProjectNamespaceCheckService(db, async () => observed).check("individual");
    expect(result.checks.filter((check) => check.status === "failed").map((check) => check.id)).toEqual(["phase", "metadata"]);
  });
  it.each(["clusterId", "namespace"] as const)("does not read Kubernetes when the target %s is wrong", async (field) => {
    await db.projectRuntimeTarget.update({ where: { projectId: "individual" }, data: { [field]: "wrong-target" } });
    const read = vi.fn(async () => observed);
    const result = await new ProjectNamespaceCheckService(db, read).check("individual");
    expect(result.healthy).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });
  it("reports a missing runtime mapping", async () => {
    await db.projectRuntimeTarget.delete({ where: { projectId: "individual" } });
    const result = await new ProjectNamespaceCheckService(db, async () => observed).check("individual");
    expect(result.checks.find((check) => check.id === "target")?.status).toBe("failed");
    expect(result.healthy).toBe(false);
  });
});
