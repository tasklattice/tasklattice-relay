import {
  harnessServingModes,
  type AgentBudgetConfiguration,
  type AgentGardenEntry,
  type HarnessServingMode,
} from "@tali/contracts";
import { DEFAULT_AGENT_BUDGET } from "./agent-budget-step";

export function parseJsonStringArray(raw?: string): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === "string")
      : [];
  } catch {
    return [];
  }
}

export function parseBlueprintBudget(raw?: string): AgentBudgetConfiguration | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<AgentBudgetConfiguration> | null;
    if (parsed && typeof parsed === "object" && parsed.preset) {
      return { ...DEFAULT_AGENT_BUDGET, ...parsed };
    }
  } catch {
    // Ignore malformed budget payload and fall back to default.
  }
  return undefined;
}

export interface ParsedAgentBlueprintConfiguration {
  skillIds: string[];
  mcpServerIds: string[];
  knowledgeSourceIds: string[];
  accessPolicyIds: string[];
  guardrailIds: string[];
  budget?: AgentBudgetConfiguration | undefined;
  servingMode?: HarnessServingMode | undefined;
  policyId?: string | undefined;
  modelRoutingId?: string | undefined;
  durableMemoryId?: string | undefined;
  evaluationSuiteId?: string | undefined;
  systemPrompt?: string | undefined;
}

/**
 * Shared decoder for Agent Garden card `configuration` JSON fields.
 * Used by both Agent Studio (`builder.tsx`) and Instance creation (`create-instance-sheet.tsx`)
 * so Card authoring and Instance hydration share one contract.
 */
export function parseAgentBlueprintConfiguration(
  configuration: AgentGardenEntry["configuration"],
): ParsedAgentBlueprintConfiguration {
  const servingMode =
    configuration.servingMode &&
    (harnessServingModes as readonly string[]).includes(configuration.servingMode)
      ? (configuration.servingMode as HarnessServingMode)
      : undefined;

  return {
    skillIds: parseJsonStringArray(configuration.defaultSkillIds),
    mcpServerIds: parseJsonStringArray(configuration.defaultMcpServerIds),
    knowledgeSourceIds: parseJsonStringArray(configuration.defaultKnowledgeSourceIds),
    accessPolicyIds: parseJsonStringArray(configuration.defaultAccessPolicyIds),
    guardrailIds: parseJsonStringArray(configuration.defaultGuardrailIds),
    budget: parseBlueprintBudget(configuration.defaultBudget),
    servingMode,
    policyId: configuration.defaultPolicyId || undefined,
    modelRoutingId: configuration.defaultModelRoutingId || undefined,
    durableMemoryId: configuration.defaultDurableMemoryId || undefined,
    evaluationSuiteId: configuration.evaluationSuiteId || undefined,
    systemPrompt: configuration.defaultSystemPrompt?.trim()
      ? configuration.defaultSystemPrompt
      : undefined,
  };
}
