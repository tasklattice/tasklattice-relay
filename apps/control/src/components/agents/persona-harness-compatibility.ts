import { agentPlatformIds, type AgentPlatformId } from "@tali/contracts";

export interface PersonaCapabilityRequirements {
  skillCount: number;
  mcpServerCount: number;
  vectorDatabaseCount: number;
}

export interface HarnessCompatibility {
  platformId: AgentPlatformId;
  compatible: boolean;
  reason?: string;
}

/**
 * All 4 Harnesses (Hermes, OpenClaw, Codex, Claude Code) now receive
 * System Prompt, Skills, MCP Servers (via Control Plane MCP Gateway),
 * and Vector Databases (Hermes plugin / shared stdio Vector DB MCP Server).
 */
export function evaluateHarnessCompatibility(
  platformId: AgentPlatformId,
  _requirements: PersonaCapabilityRequirements,
): HarnessCompatibility {
  return { platformId, compatible: true };
}

export function evaluateAllHarnessCompatibility(
  requirements: PersonaCapabilityRequirements,
): Record<AgentPlatformId, HarnessCompatibility> {
  return Object.fromEntries(
    agentPlatformIds.map((platformId) => [
      platformId,
      evaluateHarnessCompatibility(platformId, requirements),
    ]),
  ) as Record<AgentPlatformId, HarnessCompatibility>;
}

export function resolveCompatibleHarness(
  current: AgentPlatformId,
  requirements: PersonaCapabilityRequirements,
): AgentPlatformId {
  const matrix = evaluateAllHarnessCompatibility(requirements);
  if (matrix[current]?.compatible) {
    return current;
  }
  const first = agentPlatformIds.find((id) => matrix[id].compatible);
  return first ?? "hermes";
}
