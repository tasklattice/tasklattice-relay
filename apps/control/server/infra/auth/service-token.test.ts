import { afterEach, describe, expect, it } from "vitest";
import {
  developmentControlConfig,
  setControlConfigForTests,
} from "../config/control-config";
import {
  CONTROL_PLANE_MCP_ACTOR_ID,
  resolveServiceTokenPrincipal,
} from "./service-token";

afterEach(() => {
  setControlConfigForTests(undefined);
});

describe("Control Plane service token authentication", () => {
  it("fails closed when no control_plane_mcp_token is configured", () => {
    setControlConfigForTests(developmentControlConfig());
    const request = new Request("http://control.local/api/v1/projects/p1/instances", {
      headers: { authorization: "Bearer some-token" },
    });
    expect(resolveServiceTokenPrincipal(request)).toBeUndefined();
  });

  it("authenticates matching Bearer tokens as a project-scoped service principal", () => {
    const config = developmentControlConfig();
    config.service_api.control_plane_mcp_token = "super-secret-control-plane-token";
    setControlConfigForTests(config);

    const request = new Request("http://control.local/api/v1/projects/p1/instances", {
      headers: { authorization: "Bearer super-secret-control-plane-token" },
    });
    const principal = resolveServiceTokenPrincipal(request);
    expect(principal).toMatchObject({
      userId: CONTROL_PLANE_MCP_ACTOR_ID,
      username: CONTROL_PLANE_MCP_ACTOR_ID,
    });
    expect(principal?.projectRoleIds).toContain("ROLE_PROJECT_ADMIN");
  });

  it("rejects mismatched or non-Bearer authorization headers", () => {
    const config = developmentControlConfig();
    config.service_api.control_plane_mcp_token = "expected-token";
    setControlConfigForTests(config);

    expect(resolveServiceTokenPrincipal(new Request("http://control.local/api/v1/projects/p1/instances", {
      headers: { authorization: "Bearer wrong-token" },
    }))).toBeUndefined();
    expect(resolveServiceTokenPrincipal(new Request("http://control.local/api/v1/projects/p1/instances", {
      headers: { authorization: "Basic dXNlcjpwYXNz" },
    }))).toBeUndefined();
  });
});
