import { describe, expect, it } from "vitest";
import {
  buildContainerSpec,
  managedMcpClusterRoleBindingName,
  managedMcpResourceName,
  selfHostedMcpServiceEndpoint,
} from "./managed-mcp-runtime-client";

describe("managed-mcp-runtime-client", () => {
  it("generates RFC-1123 deterministic resource names and service endpoints", () => {
    const name = managedMcpResourceName("mcp-server-1");
    expect(name).toMatch(/^tali-mcp-[a-f0-9]{12}$/);
    expect(managedMcpClusterRoleBindingName("tp-demo", name)).toMatch(/^tali-mcp-[a-f0-9]{16}$/);
    expect(selfHostedMcpServiceEndpoint("tp-demo", name, 8080, "/mcp")).toBe(
      `http://${name}.tp-demo.svc.cluster.local:8080/mcp`,
    );
  });

  it("builds read-only in-cluster Kubernetes MCP spec", () => {
    const spec = buildContainerSpec({
      projectId: "tp-demo",
      namespace: "tp-demo",
      serverId: "k8s-1",
      serverName: "kubernetes-mcp",
      deployment: {
        presetId: "kubernetes",
        image: "ghcr.io/containers/kubernetes-mcp-server:v0.2.0",
        port: 8080,
        mcpPath: "/mcp",
        readOnly: true,
        config: {},
        secretRefs: {},
        phase: "PROVISIONING",
        desiredReplicas: 1,
        readyReplicas: 0,
      },
      envSecrets: {},
    }, undefined);
    expect(spec.args).toEqual(["--config", "/etc/tali-mcp/config.toml"]);
    expect(spec.configFiles?.["config.toml"]).toContain('port = "8080"');
    expect(spec.configFiles?.["config.toml"]).toContain("read_only = true");
    expect(spec.needsInClusterClusterRole).toBe("kubernetes");
    expect(spec.healthPath).toBe("/healthz");
  });

  it("builds Argo CD MCP spec with stateless HTTP, inbound auth token, and read-only flag", () => {
    const spec = buildContainerSpec({
      projectId: "tp-demo",
      namespace: "tp-demo",
      serverId: "argocd-1",
      serverName: "argocd-mcp",
      deployment: {
        presetId: "argocd",
        image: "ghcr.io/argoproj-labs/mcp-for-argocd:v0.9.1",
        port: 3000,
        mcpPath: "/mcp",
        readOnly: true,
        config: { argocdBaseUrl: "https://argocd.internal", insecureSkipVerify: "true" },
        secretRefs: {},
        phase: "PROVISIONING",
        desiredReplicas: 1,
        readyReplicas: 0,
      },
      inboundAuthToken: "inbound-token",
      envSecrets: { ARGOCD_API_TOKEN: "upstream-token" },
    }, "tali-mcp-abc-env");
    expect(spec.args).toEqual(["http", "--stateless"]);
    expect(spec.needsInClusterClusterRole).toBeUndefined();
    expect(spec.env).toEqual(expect.arrayContaining([
      { name: "PORT", value: "3000" },
      { name: "MCP_BIND_ADDRESS", value: "0.0.0.0" },
      { name: "MCP_READ_ONLY", value: "true" },
      { name: "ARGOCD_BASE_URL", value: "https://argocd.internal" },
      { name: "NODE_TLS_REJECT_UNAUTHORIZED", value: "0" },
      { name: "MCP_AUTH_TOKEN", valueFrom: { secretKeyRef: { name: "tali-mcp-abc-env", key: "MCP_AUTH_TOKEN" } } },
      { name: "ARGOCD_API_TOKEN", valueFrom: { secretKeyRef: { name: "tali-mcp-abc-env", key: "ARGOCD_API_TOKEN" } } },
    ]));
  });

  it("builds Argo Workflows MCP spec for both in-cluster and Argo Server modes", () => {
    const inCluster = buildContainerSpec({
      projectId: "tp-demo",
      namespace: "tp-demo",
      serverId: "wf-1",
      serverName: "argo-workflows-mcp",
      deployment: {
        presetId: "argo-workflows",
        image: "ghcr.io/pipekit/mcp-for-argo-workflows:0.6.0",
        port: 8080,
        mcpPath: "/mcp",
        readOnly: true,
        config: { namespace: "argo" },
        secretRefs: {},
        phase: "PROVISIONING",
        desiredReplicas: 1,
        readyReplicas: 0,
      },
      envSecrets: {},
    }, undefined);
    expect(inCluster.needsInClusterClusterRole).toBe("argo-workflows");
    expect(inCluster.args).toEqual(["--transport", "streamable-http", "--http-addr", ":8080", "--read-only", "--namespace", "argo"]);

    const remote = buildContainerSpec({
      projectId: "tp-demo",
      namespace: "tp-demo",
      serverId: "wf-2",
      serverName: "argo-workflows-mcp",
      deployment: {
        presetId: "argo-workflows",
        image: "ghcr.io/pipekit/mcp-for-argo-workflows:0.6.0",
        port: 8080,
        mcpPath: "/mcp",
        readOnly: false,
        config: { argoServer: "argo-server.argo:2746", insecureSkipVerify: "true" },
        secretRefs: {},
        phase: "PROVISIONING",
        desiredReplicas: 1,
        readyReplicas: 0,
      },
      envSecrets: { ARGO_TOKEN: "Bearer tok" },
    }, "tali-mcp-xyz-env");
    expect(remote.needsInClusterClusterRole).toBeUndefined();
    expect(remote.args).toEqual([
      "--transport", "streamable-http", "--http-addr", ":8080",
      "--argo-server", "argo-server.argo:2746", "--argo-insecure-skip-verify",
    ]);
  });

  it("builds Jupyter / JupyterHub MCP spec with Streamable HTTP, MCP_TOKEN, and /api/healthz", () => {
    const spec = buildContainerSpec({
      projectId: "tp-demo",
      namespace: "tp-demo",
      serverId: "jupyter-1",
      serverName: "jupyter-mcp",
      deployment: {
        presetId: "jupyter",
        image: "docker.io/datalayer/jupyter-mcp-server:2.2.7",
        port: 4040,
        mcpPath: "/mcp",
        readOnly: false,
        config: {
          jupyterUrl: "https://jupyterhub.internal/user/alice",
          documentId: "notebooks/analysis.ipynb",
        },
        secretRefs: {},
        phase: "PROVISIONING",
        desiredReplicas: 1,
        readyReplicas: 0,
      },
      inboundAuthToken: "mcp-secret",
      envSecrets: { JUPYTER_TOKEN: "hub-api-token" },
    }, "tali-mcp-jup-env");
    expect(spec.args).toEqual([
      "start", "--transport", "streamable-http", "--host", "0.0.0.0", "--port", "4040",
    ]);
    expect(spec.needsInClusterClusterRole).toBeUndefined();
    expect(spec.healthPath).toBe("/api/healthz");
    expect(spec.env).toEqual(expect.arrayContaining([
      { name: "TRANSPORT", value: "streamable-http" },
      { name: "HOST", value: "0.0.0.0" },
      { name: "PORT", value: "4040" },
      { name: "JUPYTERLAB", value: "True" },
      { name: "START_NEW_CODE_SANDBOX", value: "True" },
      { name: "JUPYTER_URL", value: "https://jupyterhub.internal/user/alice" },
      { name: "DOCUMENT_ID", value: "notebooks/analysis.ipynb" },
      { name: "MCP_TOKEN", valueFrom: { secretKeyRef: { name: "tali-mcp-jup-env", key: "MCP_TOKEN" } } },
      { name: "JUPYTER_TOKEN", valueFrom: { secretKeyRef: { name: "tali-mcp-jup-env", key: "JUPYTER_TOKEN" } } },
    ]));
  });
});
