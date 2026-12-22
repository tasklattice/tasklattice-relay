import {
  getWorkerConfig,
  setWorkerConfigForTests,
  developmentWorkerConfig,
} from "./worker-config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { parseAllDocuments } from "yaml";
import { stringify } from "smol-toml";
import {
  controlConfigStatus,
  developmentControlConfig,
  getControlConfig,
  reloadControlConfig,
  setControlConfigForTests,
} from "./control-config";
import { deploymentBootstrapRuntimeConfiguration } from "../../domains/platform/platform-runtime-config";
import { DoclingClient } from "../../domains/catalog/docling-client";
import { AgentGardenService } from "../../domains/agent-garden/agent-garden-service";
import { AgentGardenStore } from "../../domains/agent-garden/agent-garden-store";
import { createTestStore } from "../test/store";
import { materializeBootstrapSecrets } from "../../../../../scripts/testing/helm-bootstrap-fixture.mjs";

const temporary = mkdtempSync(resolve(tmpdir(), "relay-config-"));
afterEach(() => {
  vi.unstubAllEnvs();
  setControlConfigForTests(undefined);
  setWorkerConfigForTests(undefined);
});
process.on("exit", () => rmSync(temporary, { recursive: true, force: true }));

function load(raw: string) {
  const path = resolve(temporary, "control.toml");
  writeFileSync(path, raw);
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TALI_CONFIG", path);
  setControlConfigForTests(undefined);
  setWorkerConfigForTests(undefined);
  return getControlConfig();
}

function loadWorker(raw: string) {
  const path = resolve(temporary, "worker.toml");
  writeFileSync(path, raw);
  vi.stubEnv("TALI_WORKER_CONFIG", path);
  setWorkerConfigForTests();
  return getWorkerConfig();
}

describe("component configuration contract", () => {
  it("reloads the origin contract in place when the mounted file changes", () => {
    const config = developmentControlConfig();
    config.server.trust_proxy_headers = false;
    load(stringify(config));
    const path = resolve(temporary, "control.toml");
    config.server.trust_proxy_headers = true;
    writeFileSync(path, stringify(config));
    // Nothing happens by itself: the process keeps the configuration it loaded.
    expect(getControlConfig().server.trust_proxy_headers).toBe(false);

    expect(reloadControlConfig()).toMatchObject({
      changed: ["server"],
      requiresRestart: [],
      revision: 1,
      state: "applied",
    });
    expect(getControlConfig().server.trust_proxy_headers).toBe(true);
    // A second poll over an unchanged file is a no-op.
    expect(reloadControlConfig()).toMatchObject({ changed: [], revision: 1, state: "unchanged" });
  });

  it("defers a file that also changes a section needing a restart, and applies nothing", () => {
    const config = developmentControlConfig();
    config.server.trust_proxy_headers = false;
    load(stringify(config));
    writeFileSync(resolve(temporary, "control.toml"), stringify({
      ...config,
      database: { url: "postgresql://tali:changed@127.0.0.1:5432/tali" },
      server: { ...config.server, trust_proxy_headers: true },
    }));
    expect(reloadControlConfig()).toMatchObject({
      changed: expect.arrayContaining(["database", "server"]),
      requiresRestart: ["database"],
      revision: 0,
      state: "deferred",
    });
    // The applied configuration stays whole rather than half-updated.
    expect(getControlConfig().server.trust_proxy_headers).toBe(false);
    expect(getControlConfig().database.url).toBe(config.database.url);
  });

  it("keeps the applied configuration when the mounted file becomes invalid", () => {
    const config = developmentControlConfig();
    load(stringify(config));
    writeFileSync(resolve(temporary, "control.toml"), "schema_version = 1\n[server]\npublic_urls = []\n");
    const result = reloadControlConfig();
    expect(result.state).toBe("invalid");
    expect(result.error).toMatch(/public_urls/);
    expect(getControlConfig().server.public_urls).toEqual(config.server.public_urls);
  });

  it("reports the applied configuration source and revision", () => {
    load(stringify(developmentControlConfig()));
    expect(controlConfigStatus()).toEqual({ revision: 0, source: "file" });
    vi.stubEnv("TALI_CONFIG", "");
    setControlConfigForTests(undefined);
    expect(controlConfigStatus()).toEqual({ revision: 0, source: "development" });
  });
  it("keeps old Control configuration loadable and validates Demo pull settings", () => {
    const { demo_agents: _demo, ...old } = developmentControlConfig();
    expect(load(stringify(old)).demo_agents).toEqual({
      image: "ghcr.io/tasklattice/tali-builtin-agent:dev", imagePullPolicy: "IfNotPresent", imagePullSecrets: [],
    });
    expect(() => load(stringify({ ...old, demo_agents: { image: "" } }))).toThrow("demo_agents");
    expect(() => load(stringify({ ...old, demo_agents: { imagePullPolicy: "Sometimes" } }))).toThrow("demo_agents");
  });

  it("serves the Agent catalog in production without Worker configuration", async () => {
    const store = createTestStore();
    load(stringify(developmentControlConfig()));
    vi.stubEnv("TALI_WORKER_CONFIG", "");
    expect(() => getWorkerConfig()).toThrow("TALI_WORKER_CONFIG");
    expect(() => new DoclingClient()).not.toThrow();
    const service = new AgentGardenService(
      new AgentGardenStore(store.projectId, store.database()),
    );
    await expect(service.snapshot()).resolves.toHaveProperty("agents");
    expect(() =>
      load(stringify({ ...developmentControlConfig(), worker: {} })),
    ).toThrow("worker");
  });

  it("loads the actual Helm file with typed provisioning resources and shared Worker settings", () => {
    const rendered = parseAllDocuments(
      execFileSync(
        "helm",
        [
          "template",
          "config-test",
          "../../charts/tali-relay",
          "--namespace",
          "config-ns",
          "--set",
          "fullnameOverride=config-test",
          "--kube-version",
          "1.29.0",
          "--set",
          "control.worker.healthPort=9191",
          "--set",
          "openshell.supervisor.image.pullPolicy=Never",
          "--set-json",
          'openshell.podSecurityContext={"fsGroup":0,"fsGroupChangePolicy":"OnRootMismatch"}',
          "--set-json",
          'openshell.securityContext={"runAsNonRoot":false,"runAsUser":0}',
          "--set",
          "hindsight.enabled=false",
          "--set-string",
          "features.durableMemory.projectAllowlist[0]=test-project",
        ],
        { encoding: "utf8" },
      ),
    ).map((doc) => doc.toJSON());
    const manifests = materializeBootstrapSecrets(rendered);
    const secret = manifests.find(
      (object) => object.stringData?.["control.toml"],
    );
    vi.stubEnv("TALI_BOOTSTRAP_INTERNAL_URL", "http://ignored-old-env");
    expect(secret?.stringData?.["control.toml"]).toBeTruthy();
    const config = load(secret!.stringData!["control.toml"]!);
    expect(config).not.toHaveProperty("worker");
    const workerSecret = manifests.find(
      (object) => object.stringData?.["worker.toml"],
    );
    const worker = loadWorker(workerSecret!.stringData!["worker.toml"]!);
    expect(worker.project_runtime_bridge).not.toHaveProperty("storageSize");
    expect(worker.project_runtime_bridge).not.toHaveProperty("storageClass");
    expect(worker.healthPort).toBe(9191);
    expect(worker.docling.baseUrl).toBe("http://config-test-docling:5001");
    expect(worker.project_openshell.supervisorImagePullPolicy).toBe("Never");
    expect(worker.project_openshell.gatewayPodSecurityContext).toEqual({
      fsGroup: 0,
      fsGroupChangePolicy: "OnRootMismatch",
    });
    expect(worker.project_openshell.gatewaySecurityContext).toEqual({
      runAsNonRoot: false,
      runAsUser: 0,
    });
    expect(worker.project_openshell.gatewayResources).toHaveProperty(
      "requests.memory",
    );
    expect(config.memory.enabled).toBe(false);
    expect(deploymentBootstrapRuntimeConfiguration().controlInternalUrl).toBe(
      "http://config-test-control.config-ns.svc.cluster.local:38080",
    );
    for (const name of ["control", "control-worker"]) {
      const workload = rendered.find(
        (object) =>
          object.kind === "Deployment" &&
          object.metadata.labels["app.kubernetes.io/component"] === name,
      );
      expect(
        workload.spec.template.spec.volumes.find(
          (volume: { name: string }) => volume.name === "control-config",
        ).secret.items,
      ).toEqual([{ key: "control.toml", path: "control.toml" }]);
    }
  });

  it("round-trips quotes, newlines, dollar signs and backslashes in credentials", () => {
    const config = developmentControlConfig();
    config.memory.apiKey = 'quote" slash\\ dollar${UNEXPANDED}\nsecond line';
    expect(load(stringify(config)).memory.apiKey).toBe(config.memory.apiKey);
  });

  it("rejects unknown sections and invalid Worker ports", () => {
    expect(() =>
      load(stringify({ ...developmentControlConfig(), workre: {} })),
    ).toThrow("workre");
    const config = { worker: developmentWorkerConfig() };
    config.worker.healthPort = 0;
    expect(() => loadWorker(stringify(config))).toThrow("healthPort");
  });

  it("validates public origins and rejects the removed single URL", () => {
    const config = developmentControlConfig();
    config.server.public_urls = ["https://relay.example/", "http://localhost:38080"];
    expect(load(stringify(config)).server.public_urls).toEqual(["https://relay.example", "http://localhost:38080"]);
    for (const urls of [[], ["https://relay.example/path"], ["https://user:password@relay.example"], ["https://relay.example?query=1"], ["ftp://relay.example"]]) {
      config.server.public_urls = urls;
      expect(() => load(stringify(config))).toThrow("public_urls");
    }
    expect(() => load(stringify({ ...developmentControlConfig(), server: { public_url: "https://relay.example" } }))).toThrow();
  });

  it("rejects incomplete runtime configuration before provisioning", () => {
    const config = { worker: developmentWorkerConfig() };
    config.worker.project_runtime_bridge.enabled = true;
    expect(() => loadWorker(stringify(config))).toThrow(
      "Enabled runtimes require an image",
    );
  });

  it("does not send parsing requests while Docling is disabled", async () => {
    const fetcher = vi.fn();
    const client = new DoclingClient("http://docling", "", fetcher, false);
    await expect(
      client.parse({
        bytes: new Uint8Array(),
        filename: "test.txt",
        mediaType: "text/plain",
      }),
    ).rejects.toThrow("Document parsing is disabled");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
