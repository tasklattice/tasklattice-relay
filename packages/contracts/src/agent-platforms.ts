import type { AgentProductForm } from "./agent-domain.js";

export const agentPlatformIds = ["hermes", "openclaw", "codex", "claude"] as const;

export type AgentPlatformId = (typeof agentPlatformIds)[number];

export const harnessServingModes = ["interactive", "service", "hybrid"] as const;

export type HarnessServingMode = (typeof harnessServingModes)[number];

export interface AgentPlatformCapabilities {
  acceptsDelegation: boolean;
  canDelegate: boolean;
  defaultMode: HarnessServingMode;
  embeddedRunTelemetry: boolean;
  interactive: boolean;
  memory: "native" | "none";
  supportedModes: readonly HarnessServingMode[];
}

export interface AgentPlatformDefinition {
  capabilities: AgentPlatformCapabilities;
  catalog: {
    category: string;
    description: string;
    id: string;
    name: string;
    specializationId: string | null;
    tags: readonly string[];
  };
  description: string;
  endpointLabel: string;
  id: AgentPlatformId;
  interactionSurface: "web-ui" | "terminal";
  isDefault: boolean;
  name: string;
  sandboxImage: string;
  terminalLabel: string;
}

export const agentPlatforms = [
  {
    id: "hermes",
    name: "Hermes",
    description: "Self-improving Agent with durable memory and a learning loop.",
    terminalLabel: "Hermes TUI",
    endpointLabel: "Hermes dashboard",
    interactionSurface: "web-ui",
    isDefault: true,
    sandboxImage: "ghcr.io/tasklattice/tali-agent-hermes:dev",
    capabilities: {
      interactive: true,
      canDelegate: true,
      acceptsDelegation: false,
      embeddedRunTelemetry: true,
      memory: "native",
      supportedModes: ["interactive"],
      defaultMode: "interactive",
    },
    catalog: {
      id: "hermes-deep-researcher",
      name: "Hermes Deep Researcher",
      description:
        "Investigates complex questions with durable memory, evidence gathering, and synthesis.",
      category: "Research",
      tags: ["Research", "RAG", "Memory"],
      specializationId: "research-analyst",
    },
  },
  {
    id: "openclaw",
    name: "OpenClaw",
    description: "Gateway-based Agent with native Control Web UI and TUI through NeMo Fabric.",
    terminalLabel: "OpenClaw TUI",
    endpointLabel: "OpenClaw Web UI",
    interactionSurface: "web-ui",
    isDefault: false,
    sandboxImage: "ghcr.io/tasklattice/tali-agent-openclaw:dev",
    capabilities: {
      interactive: true,
      canDelegate: true,
      acceptsDelegation: false,
      embeddedRunTelemetry: false,
      memory: "native",
      supportedModes: ["interactive"],
      defaultMode: "interactive",
    },
    catalog: {
      id: "openclaw-assistant",
      name: "OpenClaw Assistant",
      description: "A browser-native OpenClaw Agent with Control Web UI, TUI, and persistent workspace.",
      category: "Assistants",
      tags: ["Web UI", "Terminal", "Memory"],
      specializationId: null,
    },
  },
  {
    id: "codex",
    name: "Codex",
    description: "Coding Agent with a shared Fabric console and persistent workspace files.",
    terminalLabel: "Codex console",
    endpointLabel: "No Web UI",
    interactionSurface: "terminal",
    isDefault: false,
    sandboxImage: "ghcr.io/tasklattice/tali-agent-codex:dev",
    capabilities: {
      interactive: true,
      canDelegate: false,
      acceptsDelegation: false,
      embeddedRunTelemetry: false,
      memory: "native",
      supportedModes: ["interactive", "service", "hybrid"],
      defaultMode: "interactive",
    },
    catalog: {
      id: "codex-coding-agent",
      name: "Codex Coding Agent",
      description: "A coding Agent with a persistent workspace and model routing managed by Relay.",
      category: "Developer Tools",
      tags: ["Coding", "Repository", "Terminal"],
      specializationId: null,
    },
  },
  {
    id: "claude",
    name: "Claude Code",
    description: "Coding Agent powered by Claude Code through the NeMo Fabric Claude adapter.",
    terminalLabel: "Claude Code TUI",
    endpointLabel: "No Web UI",
    interactionSurface: "terminal",
    isDefault: false,
    sandboxImage: "ghcr.io/tasklattice/tali-agent-claude:dev",
    capabilities: {
      interactive: true,
      canDelegate: false,
      acceptsDelegation: false,
      embeddedRunTelemetry: false,
      memory: "native",
      supportedModes: ["interactive"],
      defaultMode: "interactive",
    },
    catalog: {
      id: "claude-coding-agent",
      name: "Claude Code Agent",
      description: "A Claude Code Agent with a persistent workspace and model routing managed by Relay.",
      category: "Developer Tools",
      tags: ["Coding", "Repository", "Terminal"],
      specializationId: null,
    },
  },
] as const satisfies readonly AgentPlatformDefinition[];

export type AgentPlatform = (typeof agentPlatforms)[number];

export const defaultAgentPlatformId = agentPlatforms.find(
  (platform) => platform.isDefault,
)!.id;

export function getAgentPlatformDefinition(
  id: AgentPlatformId,
): AgentPlatformDefinition {
  return agentPlatforms.find((platform) => platform.id === id)!;
}

export function isAgentPlatformId(value: string): value is AgentPlatformId {
  return (agentPlatformIds as readonly string[]).includes(value);
}

export function mapAgentPlatforms<Value>(
  select: (platform: AgentPlatformDefinition) => Value,
): Record<AgentPlatformId, Value> {
  return Object.fromEntries(
    agentPlatforms.map((platform) => [platform.id, select(platform)]),
  ) as Record<AgentPlatformId, Value>;
}

export function supportsHarnessServingMode(
  id: AgentPlatformId,
  mode: HarnessServingMode,
): boolean {
  return getAgentPlatformDefinition(id).capabilities.supportedModes.includes(mode);
}

export function resolveHarnessServingMode(
  id: AgentPlatformId,
  requested?: HarnessServingMode,
): HarnessServingMode {
  const platform = getAgentPlatformDefinition(id);
  if (!requested) return platform.capabilities.defaultMode;
  if (!platform.capabilities.supportedModes.includes(requested)) {
    throw new Error(`${platform.name} does not support "${requested}" serving mode.`);
  }
  return requested;
}

export function isServiceServingMode(mode?: HarnessServingMode): boolean {
  return mode === "service" || mode === "hybrid";
}

export function harnessServingModeToProductForm(
  mode?: HarnessServingMode,
): AgentProductForm {
  if (mode === "service") return "SERVICE";
  if (mode === "hybrid") return "HYBRID";
  return "INTERACTIVE";
}
