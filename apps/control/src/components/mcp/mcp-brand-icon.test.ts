import { describe, expect, it } from "vitest";
import type { McpRegistryServerResponse } from "@tali/contracts";
import { resolveMcpServerBrand } from "./mcp-brand-icon";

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

  it("keeps unknown custom servers on the generic fallback", () => {
    expect(resolveMcpServerBrand({
      name: "Private tools",
      endpoint: "https://mcp.example.com",
    }, registryServers)).toBe("");
  });
});
