import { getRunnerConfig } from "./runner-config.js";
import {
  getAgentPlatformDefinition,
  isServiceServingMode,
  mapAgentPlatforms,
  type AgentMemoryConfiguration,
  type AgentPlatformId,
  type HarnessServingMode,
  type HttpEndpoint,
} from "@tali/contracts";

export type RuntimeMemoryConfiguration = AgentMemoryConfiguration;

export function endpointKindForPlatform(
  agentPlatform: AgentPlatformId,
  servingMode?: HarnessServingMode,
): HttpEndpoint["kind"] | undefined {
  if (agentPlatform === "hermes") return "hermes-dashboard";
  if (agentPlatform === "openclaw") return "openclaw-webui";
  if (agentPlatform === "codex" && isServiceServingMode(servingMode)) {
    return "codex-app-server";
  }
  return undefined;
}

export interface AgentPlatformRuntime {
  id: AgentPlatformId;
  instructionsPath: string;
  terminalCommand: string;
  headlessCommand?: string;
  inferenceBinaries: readonly string[];
  endpointKind?: HttpEndpoint["kind"];
  sandboxImage: () => string;
  bootstrapScript: (
    dashboardOrigin: string,
    dashboardPort: string,
    inferenceEndpoint: string,
    model: string,
    memory?: RuntimeMemoryConfiguration,
    projectRuntimeBridgeUrl?: string,
    coordinatorInstanceId?: string,
    runtimeBridgeEnabled?: boolean,
    durableMemoryEnabled?: boolean,
    servingMode?: HarnessServingMode,
    instanceName?: string,
    mcpGatewayEnabled?: boolean,
  ) => string;
  healthProbe: (dashboardPort: string) => string;
  healthProbeShell?: "/bin/bash";
  startupLogs: readonly string[];
}

const agentPlatformRuntimeRegistry = mapAgentPlatforms(({ id }) => ({
    id,
    instructionsPath: "/sandbox/tali/AGENTS.md",
    terminalCommand: "exec /usr/local/bin/tali-fabric terminal",
    headlessCommand: "/usr/local/bin/tali-fabric invoke",
    inferenceBinaries: ["/usr/local/bin/node", "/opt/fabric/bin/python", "/opt/fabric/**", "/opt/fabric-source/**"],
    ...(id === "hermes" ? { endpointKind: "hermes-dashboard" as const } : id === "openclaw" ? { endpointKind: "openclaw-webui" as const } : {}),
    sandboxImage: () => getRunnerConfig().openshell.sandbox.images[id] ?? getAgentPlatformDefinition(id).sandboxImage,
    bootstrapScript: (dashboardOrigin, dashboardPort, endpoint, model, memory, bridgeUrl, instanceId, bridgeEnabled, durableMemoryEnabled, servingMode, instanceName, mcpGatewayEnabled) => {
      if (durableMemoryEnabled && (!bridgeEnabled || !bridgeUrl || !instanceId))
        throw new Error("Durable Memory requires an Instance-scoped Runtime Bridge.");
      const payload = Buffer.from(JSON.stringify({ platform: id, dashboardOrigin, dashboardPort, endpoint, model, memory,
        ...(bridgeEnabled ? { bridgeUrl, instanceId } : {}),
        ...(instanceId && !bridgeEnabled ? { instanceId } : {}),
        ...(servingMode ? { servingMode } : {}),
        ...(instanceName ? { instanceName } : {}),
        durableMemoryEnabled: Boolean(durableMemoryEnabled),
        mcpGatewayEnabled: Boolean(mcpGatewayEnabled),
      })).toString("base64");
      return `#!/usr/bin/env bash
set -euo pipefail
exec /usr/local/bin/tali-fabric serve '${payload}'
`;
    },
    healthProbe: () => "/usr/local/bin/tali-fabric check",
    startupLogs: [`${getAgentPlatformDefinition(id).name} configured through NemoClaw Agent Configs and NeMo Fabric.`, "Fabric runtime readiness check: Ready"],
  } satisfies AgentPlatformRuntime));

export function getAgentPlatformRuntime(agentPlatform: AgentPlatformId): AgentPlatformRuntime {
  const runtime = agentPlatformRuntimeRegistry[agentPlatform];
  if (!runtime) throw new Error(`Unsupported Agent platform: ${agentPlatform}`);
  return runtime;
}
