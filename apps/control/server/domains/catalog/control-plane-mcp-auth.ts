import { createHmac, timingSafeEqual } from "node:crypto";
import { getControlConfig } from "../../infra/config/control-config";
import type { PrismaClient } from "../../infra/generated/prisma/client";
import { loadPlatformRuntimeConfiguration } from "../platform/platform-runtime-config";

export const BUILT_IN_CONTROL_PLANE_MCP_ID = "tali-control-plane-mcp";
export const BUILT_IN_CONTROL_PLANE_MCP_ALIAS = "control_plane";
export const BUILT_IN_CONTROL_PLANE_MCP_NAME = "TaskLattice Relay Control Plane";
export const CONTROL_PLANE_MCP_AUTH_REF_PREFIX = "internal://control-plane-mcp/";

const tokenPurpose = "tali:control-plane-mcp:v1";

export function controlPlaneMcpAuthReference(projectId: string): string {
  return `${CONTROL_PLANE_MCP_AUTH_REF_PREFIX}${encodeURIComponent(projectId)}`;
}

export function controlPlaneMcpBearerToken(projectId: string): string {
  return createHmac("sha256", getControlConfig().auth.secret)
    .update(`${tokenPurpose}:${projectId}`)
    .digest("hex");
}

export async function controlPlaneMcpEndpointUrl(
  projectId: string,
  db?: PrismaClient,
): Promise<string> {
  const controlUrl = (await loadPlatformRuntimeConfiguration(db)).controlInternalUrl;
  if (!controlUrl) {
    throw new Error(
      "The built-in Control Plane MCP server requires a Control internal URL in Platform Infrastructure settings.",
    );
  }
  return `${controlUrl.replace(/\/+$/, "")}/api/internal/mcp/${encodeURIComponent(projectId)}`;
}

export function isControlPlaneMcpAuthorized(
  projectId: string,
  authorization: string | null,
): boolean {
  const expected = Buffer.from(`Bearer ${controlPlaneMcpBearerToken(projectId)}`);
  const actual = Buffer.from(authorization ?? "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
