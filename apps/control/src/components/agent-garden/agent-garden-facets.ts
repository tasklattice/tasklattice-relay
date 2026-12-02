import {
  getAgentPlatformDefinition,
  isAgentPlatformId,
  type AgentGardenEntry,
} from "@tali/contracts";

export type AgentModeFacet = "interactive" | "service";
export type AgentExposureFacet = "web-ui" | "terminal" | "a2a";
export type AgentDomainFacet =
  | "coding"
  | "security"
  | "git"
  | "finance"
  | "data"
  | "research"
  | "project";

export interface AgentFacetOption<T extends string> {
  id: T;
  label: string;
}

/** Fixed, closed filter dimensions — never grows dynamically with free-form tags. */
export const AGENT_MODE_FACETS: readonly AgentFacetOption<AgentModeFacet>[] = [
  { id: "interactive", label: "Interactive" },
  { id: "service", label: "Service" },
];

export const AGENT_EXPOSURE_FACETS: readonly AgentFacetOption<AgentExposureFacet>[] = [
  { id: "web-ui", label: "Web UI" },
  { id: "terminal", label: "Terminal" },
  { id: "a2a", label: "A2A 1.0" },
];

export const AGENT_DOMAIN_FACETS: readonly AgentFacetOption<AgentDomainFacet>[] = [
  { id: "coding", label: "Coding" },
  { id: "security", label: "Security" },
  { id: "git", label: "Git" },
  { id: "finance", label: "Finance" },
  { id: "data", label: "Data" },
  { id: "research", label: "Research & Assistant" },
  { id: "project", label: "Project" },
];

export interface AgentClassification {
  modes: AgentModeFacet[];
  exposures: AgentExposureFacet[];
  domain: AgentDomainFacet;
  modeKind: "interactive" | "service" | "hybrid";
  modeLabel: string;
  exposureKind: AgentExposureFacet;
  exposureLabel: string;
  domainLabel: string;
}

export function classifyAgentEntry(agent: AgentGardenEntry): AgentClassification {
  const interactive = agent.usageCapabilities.interactive || agent.usageMode === "INTERACTIVE";
  const service = agent.usageCapabilities.acceptsDelegation || agent.usageMode === "CALLABLE";

  const modes: AgentModeFacet[] = [];
  if (interactive) modes.push("interactive");
  if (service) modes.push("service");
  if (!modes.length) modes.push("service");

  const modeKind = interactive && service
    ? "hybrid"
    : interactive
      ? "interactive"
      : "service";
  const modeLabel = modeKind === "hybrid"
    ? "Hybrid"
    : modeKind === "interactive"
      ? "Interactive"
      : "Service";

  const exposures: AgentExposureFacet[] = [];
  let exposureKind: AgentExposureFacet = "a2a";
  let exposureLabel = agent.a2a?.protocolVersion
    ? `A2A ${agent.a2a.protocolVersion}`
    : "A2A 1.0";

  if (agent.integrationType === "a2a") {
    exposures.push("a2a");
    exposureKind = "a2a";
  } else if (isAgentPlatformId(agent.integrationType)) {
    const platform = getAgentPlatformDefinition(agent.integrationType);
    if (platform.interactionSurface === "web-ui") {
      exposures.push("web-ui");
      exposureKind = "web-ui";
      exposureLabel = "Web UI";
    } else {
      exposures.push("terminal");
      exposureKind = "terminal";
      exposureLabel = "Terminal";
    }
  } else {
    exposures.push("web-ui");
    exposureKind = "web-ui";
    exposureLabel = "Web UI";
  }

  let domain: AgentDomainFacet = "project";
  let domainLabel = agent.category;

  if (agent.source === "PROJECT_REGISTERED" || agent.source === "PROJECT_DEVELOPED") {
    domain = "project";
    domainLabel = agent.source === "PROJECT_DEVELOPED" ? "Developed" : "Registered";
  } else if (agent.category === "Finance" || agent.tags.includes("Finance")) {
    domain = "finance";
    domainLabel = agent.tags.find((t) => t !== "Finance") ?? "Finance";
  } else if (agent.category === "Security" || agent.tags.includes("Security")) {
    domain = "security";
    domainLabel = agent.tags.find((t) => t !== "Security") ?? "Security";
  } else if (agent.category === "Data" || agent.tags.includes("Data")) {
    domain = "data";
    domainLabel = agent.tags.find((t) => t !== "Data") ?? "Data";
  } else if (agent.category === "Git" || agent.tags.includes("Git")) {
    domain = "git";
    domainLabel = agent.tags.find((t) => t !== "Git") ?? "Git";
  } else if (agent.tags.includes("Coding") || agent.integrationType === "codex" || agent.integrationType === "claude") {
    domain = "coding";
    domainLabel = agent.tags.find((t) => t !== "Coding" && t !== "Memory") ?? "Coding";
  } else {
    domain = "research";
    domainLabel = agent.tags[0] ?? "Assistant";
  }

  return {
    modes,
    exposures,
    domain,
    modeKind,
    modeLabel,
    exposureKind,
    exposureLabel,
    domainLabel,
  };
}
