import type { V1ConfigMap, V1Pod } from "@kubernetes/client-node";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inspectSpireCluster } from "./workload-identity-service";

function pod(name: string, configMap?: string): V1Pod {
  return {
    metadata: { name },
    spec: {
      containers: [{ name: "main" }],
      volumes: configMap ? [{ name: "config", configMap: { name: configMap } }] : [],
    },
    status: { phase: "Running", conditions: [{ type: "Ready", status: "True" }] },
  };
}

function inspect(pods: V1Pod[], maps: V1ConfigMap[] = []) {
  return inspectSpireCluster({
    core: {
      listNamespacedPod: async () => ({ items: pods }),
      listNamespacedConfigMap: async () => ({ items: maps }),
    },
    storage: { readCSIDriver: async () => ({}) },
    custom: { listClusterCustomObject: async () => ({ items: [] }) },
  } as unknown as Parameters<typeof inspectSpireCluster>[0]);
}

describe("SPIRE discovery", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(["spire", "corp-prod-spire", "corp-prod-spiffe"])(
    "recognizes %s replicas and ignores Helm jobs and unrelated workloads",
    async (release) => {
      const state = await inspect([
        pod(`${release}-server-0`), pod(`${release}-agent-r4g8x`),
        pod(`${release}-spiffe-csi-driver-5pqr9`), pod(`${release}-spiffe-pod-injector-746f5`),
        { metadata: { name: `${release}-server-post-install-7q5tn`, labels: { "job-name": "post-install" } } },
        { metadata: { name: `${release}-server-test-connection`, annotations: { "helm.sh/hook": "test" } } },
        { metadata: { name: "inspire-agent-44xq3" } },
      ]);
      expect(state.enabled).toBe(true);
      expect(state.components).toHaveLength(4);
      for (const component of state.components) {
        expect(component).toMatchObject({ ready: true, readyCount: 1, totalCount: 1 });
      }
    },
  );

  it("identifies renamed workloads by labels and images and follows mounted config maps", async () => {
    vi.stubEnv("TALI_SPIFFE_TRUST_DOMAIN", "");
    const server = pod("authority-0", "custom-config");
    server.metadata!.labels = { "app.kubernetes.io/name": "spire-server" };
    const agent = pod("node-helper-274tc", "project-roots");
    agent.spec!.containers = [{ name: "main", image: "mirror:5000/internal/spire-agent@sha256:1234" }];
    const state = await inspect([server, agent], [
      { metadata: { name: "unrelated" }, data: { "bundle.crt": "unrelated" } },
      { metadata: { name: "custom-config" }, data: { "server.conf": '{"server":{"trust_domain":"prod.internal"}}' } },
      { metadata: { name: "project-roots" }, data: { "bundle.spiffe": '{"keys":[{"use":"x509-svid","x5c":["QUJD"]}]}' } },
    ]);
    expect(state.enabled).toBe(true);
    expect(state.trustDomain).toBe("prod.internal");
    expect(state.trustBundlePem).toBe("-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----");
  });

  it("reports unhealthy replicas and respects an explicit trust domain", async () => {
    const pods = [pod("dev-spiffe-server-0", "dev-server"), pod("dev-spiffe-agent-x"), { metadata: { name: "dev-spiffe-agent-y" } }];
    const maps = [{ metadata: { name: "dev-server" }, data: { "server.conf": 'trust_domain = "dev.internal"' } }];
    vi.stubEnv("TALI_SPIFFE_TRUST_DOMAIN", "");
    const state = await inspect(pods, maps);
    expect(state.enabled).toBe(false);
    expect(state.components[1]).toMatchObject({ ready: false, readyCount: 1, totalCount: 2 });
    expect(state.trustDomain).toBe("dev.internal");
    vi.stubEnv("TALI_SPIFFE_TRUST_DOMAIN", "override.internal");
    expect((await inspect(pods, maps)).trustDomain).toBe("override.internal");
  });
});
