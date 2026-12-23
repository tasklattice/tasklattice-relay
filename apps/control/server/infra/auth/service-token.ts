import { timingSafeEqual } from "node:crypto";
import type { BuiltinProjectRoleId } from "@tali/contracts";
import { getControlConfig } from "../config/control-config";

export const CONTROL_PLANE_MCP_ACTOR_ID = "control-plane-mcp";

const CONTROL_PLANE_MCP_PROJECT_ROLES: readonly BuiltinProjectRoleId[] = [
  "ROLE_PROJECT_ADMIN",
  "ROLE_AGENT_DEVELOPER",
  "ROLE_USER",
  "ROLE_REVIEWER",
  "ROLE_AUDITOR",
];

function constantTimeMatch(expected: string, actual: string): boolean {
  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(actual, "utf8");
  if (expectedBuf.length !== actualBuf.length) return false;
  return timingSafeEqual(expectedBuf, actualBuf);
}

export interface ResolvedServicePrincipal {
  userId: string;
  username: string;
  displayName: string;
  email: string;
  projectRoleIds: readonly BuiltinProjectRoleId[];
}

/**
 * Authenticates machine-to-machine Bearer tokens for standalone external
 * control-plane MCP servers calling `/api/v1/projects/:projectId/...`.
 *
 * Fail-closed when `service_api.control_plane_mcp_token` is unset and never
 * grants platform-administrator system authority.
 */
export function resolveServiceTokenPrincipal(
  request: Request,
): ResolvedServicePrincipal | undefined {
  const header = request.headers.get("authorization");
  if (!header) return undefined;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return undefined;
  const provided = match[1]!.trim();
  const configured = getControlConfig().service_api.control_plane_mcp_token;
  if (!configured || !provided) return undefined;
  if (!constantTimeMatch(configured, provided)) return undefined;
  return {
    userId: CONTROL_PLANE_MCP_ACTOR_ID,
    username: CONTROL_PLANE_MCP_ACTOR_ID,
    displayName: "Control Plane MCP",
    email: "control-plane-mcp@tasklattice.local",
    projectRoleIds: CONTROL_PLANE_MCP_PROJECT_ROLES,
  };
}
