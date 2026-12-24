import { describe, expect, it } from "vitest";
import type { McpRegistryServerResponse } from "@tali/contracts";
import { resolveMcpRegistryBrand, resolveMcpServerBrand } from "./mcp-brand-icon";

const registryServers: McpRegistryServerResponse[] = [
  {
    server: {
      name: "com.cloudflare/docs-mcp",
      title: "Cloudflare Documentation",
      description: "Search current Cloudflare product documentation.",
      version: "1.0.0",
      repository: {
        url: "https://github.com/cloudflare/mcp-server-cloudflare",
        source: "github",
      },
      remotes: [
        {
          type: "streamable-http",
          url: "https://docs.mcp.cloudflare.com/mcp",
        },
      ],
      _meta: {
        "io.tasklattice/relay": {
          category: "Developer Tools",
          logo: "cloudflare",
          defaultAuthType: "none",
        },
      },
    },
  },
];

describe("resolveMcpServerBrand", () => {
  it("keeps the Relay mark when the control plane runs on a Kubernetes hostname", () => {
    expect(resolveMcpServerBrand({
      id: "tali-control-plane-mcp",
      name: "TaskLattice Relay Control Plane",
      endpoint: "https://control.k8s.example/api/internal/mcp/tp-demo",
    }, registryServers)).toBe("tali");
  });

  it("recognizes the control plane by its full name without an ID", () => {
    expect(resolveMcpServerBrand({
      name: "TaskLattice Relay Control Plane",
      endpoint: "https://control.k8s.example/api/internal/mcp/tp-demo",
    }, registryServers)).toBe("tali");
  });

  it("identifies the inspector independently of its display name and Relay gateway", () => {
    expect(resolveMcpServerBrand({
      id: "k8s-readonly-mcp",
      name: "Cluster inspector",
      endpoint: "http://tali-relay-control:38080/mcp",
    }, registryServers)).toBe("kubernetes");
  });

  it("distinguishes the built-in registry entries including Argo CD and Argo Workflows", () => {
    const entry = { description: "Project MCP", version: "1.0.0" };
    expect(resolveMcpRegistryBrand({ ...entry, name: "io.tasklattice/control_plane" })).toBe("tali");
    expect(resolveMcpRegistryBrand({ ...entry, name: "io.tasklattice/self_k8s" })).toBe("kubernetes");
    expect(resolveMcpRegistryBrand({ ...entry, name: "io.tasklattice/k8s-readonly-mcp" })).toBe("kubernetes");
    expect(resolveMcpRegistryBrand({ ...entry, name: "io.argoproj/argocd-mcp" })).toBe("argo");
    expect(resolveMcpRegistryBrand({ ...entry, name: "io.argoproj/argo-workflows-mcp" })).toBe("argo");
    expect(resolveMcpRegistryBrand({ ...entry, name: "org.jupyter/jupyterhub-mcp" })).toBe("jupyter");
  });

  it("uses the referenced MCP Registry server entry", () => {
    expect(resolveMcpServerBrand({
      templateId: "com.cloudflare/docs-mcp",
      name: "Project docs",
      endpoint: "https://another.example/mcp",
    }, registryServers)).toBe("cloudflare");
  });

  it("recognizes older instances by normalized endpoint", () => {
    expect(resolveMcpServerBrand({
      name: "Cloudflare Documentation",
      endpoint: "https://docs.mcp.cloudflare.com/mcp/",
    }, registryServers)).toBe("cloudflare");
  });

  it("uses TaskLattice Relay branding for the local example server", () => {
    expect(resolveMcpServerBrand({
      name: "TaskLattice Relay Example MCP",
      endpoint: "http://tali-example-mcp:3000/mcp",
    }, registryServers)).toBe("tali");
  });

  it("keeps the vendor brand when a local gateway exposes vendor tools", () => {
    expect(resolveMcpServerBrand({
      name: "Release 0 Read-only GitHub",
      endpoint: "http://tali-relay-example-mcp:3000/mcp",
      sourceUrl: "https://github.com/tasklattice/tasklattice-relay",
    }, registryServers)).toBe("github");
  });

  it("resolves Kubernetes branding for k8s-readonly-mcp even on internal tali endpoints", () => {
    expect(resolveMcpServerBrand({
      name: "k8s-readonly-mcp",
      endpoint: "http://tali-relay-k8s-readonly-mcp.tali.svc.cluster.local:8080/mcp",
    }, registryServers)).toBe("kubernetes");
  });

  it("resolves preset icons for self-hosted MCP workloads regardless of custom name", () => {
    expect(resolveMcpServerBrand({
      name: "prod-cluster",
      selfHosted: {
        presetId: "kubernetes",
        image: "ghcr.io/containers/kubernetes-mcp-server:v0.2.0",
        port: 8080,
        mcpPath: "/mcp",
        readOnly: true,
        config: {},
        secretRefs: {},
        phase: "RUNNING",
        desiredReplicas: 1,
        readyReplicas: 1,
      },
    }, registryServers)).toBe("kubernetes");
    expect(resolveMcpServerBrand({
      name: "gitops-prod",
      selfHosted: {
        presetId: "argocd",
        image: "ghcr.io/argoproj-labs/mcp-for-argocd:v0.9.1",
        port: 3000,
        mcpPath: "/mcp",
        readOnly: true,
        config: {},
        secretRefs: {},
        phase: "RUNNING",
        desiredReplicas: 1,
        readyReplicas: 1,
      },
    }, registryServers)).toBe("argo");
    expect(resolveMcpServerBrand({
      name: "ml-notebooks",
      selfHosted: {
        presetId: "jupyter",
        image: "docker.io/datalayer/jupyter-mcp-server:2.2.7",
        port: 4040,
        mcpPath: "/mcp",
        readOnly: false,
        config: {},
        secretRefs: {},
        phase: "RUNNING",
        desiredReplicas: 1,
        readyReplicas: 1,
      },
    }, registryServers)).toBe("jupyter");
  });

  it("keeps unknown custom servers on the generic fallback", () => {
    expect(resolveMcpServerBrand({
      name: "Private tools",
      endpoint: "https://mcp.example.com",
    }, registryServers)).toBe("");
  });
});
