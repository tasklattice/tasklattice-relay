import { getWorkerConfig, setWorkerConfigForTests, developmentWorkerConfig } from "../config/worker-config";
import { getControlConfig, setControlConfigForTests } from "../config/control-config";
import { PatchStrategy, type V1Namespace } from "@kubernetes/client-node";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KubernetesProjectNamespaceClient } from "./project-namespace-client";

function apiError(code: number, message: string) {
  return { body: { message }, code };
}

function namespace(projectId: string, uid = "namespace-uid"): V1Namespace {
  return {
    apiVersion: "v1",
    kind: "Namespace",
    metadata: {
      annotations: { "tali.io/project-id": projectId },
      name: "tp-abcdefghijklm",
      uid,
    },
  };
}

function client(input?: {
  createNamespace?: ReturnType<typeof vi.fn>;
  deleteNamespace?: ReturnType<typeof vi.fn>;
  patch?: ReturnType<typeof vi.fn>;
  readNamespace?: ReturnType<typeof vi.fn>;
}) {
  const core = {
    createNamespace: input?.createNamespace ?? vi.fn(async () => namespace("project-a")),
    deleteNamespace: input?.deleteNamespace ?? vi.fn(async () => ({})),
    readNamespace: input?.readNamespace ?? vi.fn(async () => namespace("project-a")),
  };
  const objects = {
    read: vi.fn(async () => { throw apiError(404, "not found"); }),
    patch: input?.patch ?? vi.fn(async () => namespace("project-a")),
  };
  return {
    client: new KubernetesProjectNamespaceClient(
      core as never,
      objects as never,
    ),
    core,
    objects,
  };
}

const input = {
  namespace: "tp-abcdefghijklm",
  projectId: "project-a",
  projectName: "Customer Support",
};

describe("KubernetesProjectNamespaceClient", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("grants image pulling immediately after namespace creation on OpenShift", async () => {
    getWorkerConfig().openshift = { enabled: true, imageSourceNamespace: "tali" };
    const fake = client({ readNamespace: vi.fn().mockRejectedValue(apiError(404, "not found")) });
    await fake.client.reconcile(input);
    expect(fake.core.createNamespace.mock.invocationCallOrder[0]).toBeLessThan(fake.objects.patch.mock.invocationCallOrder[0]!);
    expect(fake.objects.patch).toHaveBeenCalledWith(expect.objectContaining({
      kind: "RoleBinding",
      metadata: expect.objectContaining({ namespace: "tali" }),
      subjects: [{ apiGroup: "rbac.authorization.k8s.io", kind: "Group", name: `system:serviceaccounts:${input.namespace}` }],
    }), undefined, undefined, "tali-project-image-puller", false, PatchStrategy.ServerSideApply);
  });

  it("reconciles image pulling for existing Projects and propagates authorization failure", async () => {
    getWorkerConfig().openshift = { enabled: true, imageSourceNamespace: "tali" };
    const fake = client({ patch: vi.fn().mockResolvedValueOnce(namespace("project-a")).mockRejectedValueOnce(apiError(403, "forbidden")) });
    await expect(fake.client.reconcile(input)).rejects.toThrow("OpenShift image pull authorization failed");
    expect(fake.objects.patch).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])("prepares SCC grants for new=%s tenants before returning to Gateway initialization", async fresh => {
    const config = getWorkerConfig();
    config.openshift = { enabled: true, imageSourceNamespace: "images" };
    config.project_openshell.enabled = true;
    config.project_runtime_bridge.enabled = true;
    const fake = client(fresh ? { readNamespace: vi.fn().mockRejectedValue(apiError(404, "missing")) } : undefined);
    const fence = vi.fn(async () => undefined);
    await fake.client.reconcile({ ...input, assertCurrent: fence });
    const bindings = fake.objects.patch.mock.calls.map(args => args[0] as unknown as { kind: string; roleRef?: { name: string } });
    expect(bindings.filter(b => b.kind === "RoleBinding").map(b => b.roleRef!.name)).toEqual([
      "system:image-puller", "system:openshift:scc:privileged", "system:openshift:scc:anyuid",
    ]);
    expect(fence).toHaveBeenCalled();
    expect(fake.core.deleteNamespace).not.toHaveBeenCalled();
  });

  it("propagates SCC failures for existing tenants instead of reporting initialization success", async () => {
    const config = getWorkerConfig();
    config.openshift = { enabled: true, imageSourceNamespace: "images" };
    config.project_openshell.enabled = true;
    const fake = client({ patch: vi.fn().mockResolvedValueOnce(namespace("project-a"))
      .mockResolvedValueOnce({}).mockRejectedValueOnce(apiError(403, "forbidden")) });
    await expect(fake.client.reconcile(input)).rejects.toThrow("OpenShift SCC authorization failed");
  });

  it("records the originating release so dev cleanup can distinguish Relay installations", async () => {
    getWorkerConfig().resource_ownership.controlRelease = "relay-dev";
    getWorkerConfig().resource_ownership.controlNamespace = "tali";
    const fake = client();
    await fake.client.reconcile(input);
    expect(fake.objects.patch).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ annotations: expect.objectContaining({
        "tali.io/control-release": "relay-dev", "tali.io/control-namespace": "tali",
      }) }),
    }), undefined, undefined, "tali-control-project-runtime", true, PatchStrategy.ServerSideApply);
  });

  it("adds deployment-configured Argo visibility to an existing Project without recreating it", async () => {
    getWorkerConfig().resource_ownership.sourceTrackingId = "relay:apps/Deployment:tali/relay-control";
    getWorkerConfig().resource_ownership.installationId = "internal";
    const fake = client();
    await fake.client.reconcile(input);
    expect(fake.core.createNamespace).not.toHaveBeenCalled();
    expect(fake.core.deleteNamespace).not.toHaveBeenCalled();
    expect(fake.objects.patch).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({
        name: input.namespace,
        annotations: expect.objectContaining({
          "argocd.argoproj.io/tracking-id": "relay:apps/Deployment:tali/relay-control",
          "argocd.argoproj.io/installation-id": "internal",
          "argocd.argoproj.io/sync-options": "Prune=false,Delete=false",
        }),
      }),
    }), undefined, undefined, "tali-control-project-runtime", true, PatchStrategy.ServerSideApply);
    expect(fake.objects.patch.mock.calls[0]?.[0]?.metadata?.ownerReferences).toBeUndefined();
  });

  it("creates a missing Namespace through the typed Core API", async () => {
    const fake = client({
      readNamespace: vi.fn(async () => {
        throw apiError(404, "not found");
      }),
    });

    await expect(fake.client.reconcile(input)).resolves.toBeUndefined();

    expect(fake.core.createNamespace).toHaveBeenCalledWith({
      body: expect.objectContaining({
        apiVersion: "v1",
        kind: "Namespace",
        metadata: expect.objectContaining({
          annotations: {
            "tali.io/project-id": "project-a",
            "tali.io/project-name": "Customer Support",
          },
          labels: expect.objectContaining({
            "tali.io/project-name": "customer-support",
          }),
          name: input.namespace,
        }),
      }),
      fieldManager: "tali-control-project-runtime",
    });
    expect(fake.objects.patch).not.toHaveBeenCalled();
  });

  it("server-side applies only Relay metadata to an owned Namespace", async () => {
    const fake = client();

    await expect(fake.client.reconcile(input)).resolves.toBeUndefined();

    expect(fake.objects.patch).toHaveBeenCalledWith(
      expect.objectContaining({
        apiVersion: "v1",
        kind: "Namespace",
        metadata: expect.objectContaining({ name: input.namespace }),
      }),
      undefined,
      undefined,
      "tali-control-project-runtime",
      true,
      PatchStrategy.ServerSideApply,
    );
  });

  it("refuses to adopt an existing Namespace owned by another Project", async () => {
    const fake = client({
      readNamespace: vi.fn(async () => namespace("project-b")),
    });

    await expect(fake.client.reconcile(input)).rejects.toThrow(
      "found Project project-b",
    );
    expect(fake.objects.patch).not.toHaveBeenCalled();
  });

  it("checks ownership after a concurrent create conflict", async () => {
    const readNamespace = vi
      .fn()
      .mockRejectedValueOnce(apiError(404, "not found"))
      .mockResolvedValueOnce(namespace("project-b"));
    const fake = client({
      createNamespace: vi.fn(async () => {
        throw apiError(409, "already exists");
      }),
      readNamespace,
    });

    await expect(fake.client.reconcile(input)).rejects.toThrow(
      "found Project project-b",
    );
    expect(fake.objects.patch).not.toHaveBeenCalled();
  });

  it("deletes with a Namespace UID precondition", async () => {
    const readNamespace = vi
      .fn()
      .mockResolvedValueOnce(namespace("project-a", "uid-a"))
      .mockRejectedValueOnce(apiError(404, "not found"));
    const fake = client({ readNamespace });

    await expect(
      fake.client.deleteAndWait(input.namespace, input.projectId, 10_000),
    ).resolves.toBeUndefined();

    expect(fake.core.deleteNamespace).toHaveBeenCalledWith({
      body: {
        apiVersion: "v1",
        kind: "DeleteOptions",
        preconditions: { uid: "uid-a" },
      },
      name: input.namespace,
    });
  });
});

afterEach(() => setControlConfigForTests(undefined));

afterEach(() => setWorkerConfigForTests(undefined));
