import { describe, expect, it, vi } from "vitest";
import { KubernetesSecretStore, kubernetesSecretLabels } from "./secret-store";

describe("kubernetesSecretLabels", () => {
  it("normalizes Department scope identifiers into valid Kubernetes labels", () => {
    expect(kubernetesSecretLabels(
      "department:dep1",
      "provider:52A0D350-532A-4B79-B1D6-DF83661441AB",
    )).toEqual({
      "app.kubernetes.io/managed-by": "tali",
      "tali.io/project-id": "department-dep1",
      "tali.io/resource-id": "provider-52a0d350-532a-4b79-b1d6-df83661441ab",
    });
  });

  it("keeps label values within the Kubernetes 63-character boundary", () => {
    const labels = kubernetesSecretLabels("p".repeat(100), "r".repeat(100));
    expect(labels["tali.io/project-id"]).toHaveLength(63);
    expect(labels["tali.io/resource-id"]).toHaveLength(63);
  });
});

describe("KubernetesSecretStore", () => {
  it("creates, replaces, reads, and idempotently deletes Secrets via CoreV1Api", async () => {
    const secrets = new Map<string, { data: Record<string, string>; rv: string }>();
    const core = {
      readNamespacedSecret: vi.fn(async ({ namespace, name }: { namespace: string; name: string }) => {
        const entry = secrets.get(`${namespace}/${name}`);
        if (!entry) throw Object.assign(new Error("not found"), { code: 404 });
        return { metadata: { name, namespace, resourceVersion: entry.rv }, data: entry.data };
      }),
      createNamespacedSecret: vi.fn(async ({ namespace, body }: { namespace: string; body: { metadata?: { name?: string }; data?: Record<string, string> } }) => {
        secrets.set(`${namespace}/${body.metadata?.name}`, { data: body.data ?? {}, rv: "1" });
        return body;
      }),
      replaceNamespacedSecret: vi.fn(async ({ namespace, name, body }: { namespace: string; name: string; body: { data?: Record<string, string> } }) => {
        secrets.set(`${namespace}/${name}`, { data: body.data ?? {}, rv: "2" });
        return body;
      }),
      deleteNamespacedSecret: vi.fn(async ({ namespace, name }: { namespace: string; name: string }) => {
        if (!secrets.delete(`${namespace}/${name}`)) {
          throw Object.assign(new Error("not found"), { code: 404 });
        }
        return {};
      }),
    };

    const store = new KubernetesSecretStore({ namespace: "tali", core: core as never });
    const ref = await store.put("proj-1", "mcp-1", "secret-v1");
    expect(ref).toMatch(/^k8s:\/\/tali\/.+#CREDENTIAL$/);
    expect(await store.get(ref)).toBe("secret-v1");
    expect(core.createNamespacedSecret).toHaveBeenCalledOnce();

    await store.put("proj-1", "mcp-1", "secret-v2");
    expect(await store.get(ref)).toBe("secret-v2");
    expect(core.replaceNamespacedSecret).toHaveBeenCalledOnce();

    await store.delete(ref);
    await expect(store.delete(ref)).resolves.toBeUndefined();
  });
});
