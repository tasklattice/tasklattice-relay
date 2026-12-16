import { describe, expect, it } from "vitest";
import { DEFAULT_AGENT_BUDGET } from "./agent-budget-step";
import {
  parseAgentBlueprintConfiguration,
  parseBlueprintBudget,
  parseJsonStringArray,
} from "./agent-blueprint-config";

describe("agent-blueprint-config", () => {
  it("filters non-strings and handles malformed JSON arrays safely", () => {
    expect(parseJsonStringArray('["a", 123, "b", null]')).toEqual(["a", "b"]);
    expect(parseJsonStringArray("{bad-json")).toEqual([]);
    expect(parseJsonStringArray(undefined)).toEqual([]);
  });

  it("merges valid budget presets with defaults and ignores invalid JSON", () => {
    expect(parseBlueprintBudget('{"preset":"standard","maxUsdPerDay":25}')).toEqual({
      ...DEFAULT_AGENT_BUDGET,
      preset: "standard",
      maxUsdPerDay: 25,
    });
    expect(parseBlueprintBudget('{"maxUsdPerDay":25}')).toBeUndefined();
    expect(parseBlueprintBudget("not-json")).toBeUndefined();
  });

  it("decodes full Agent Garden blueprint configuration consistently", () => {
    const parsed = parseAgentBlueprintConfiguration({
      defaultSkillIds: '["kubernetes-expert","incident-triage"]',
      defaultMcpServerIds: '["k8s-readonly-mcp"]',
      defaultKnowledgeSourceIds: '["vdb-1"]',
      defaultAccessPolicyIds: '["11111111-1111-4111-8111-111111111111"]',
      defaultGuardrailIds: '["guardrail-pii-secret-shield"]',
      defaultBudget: '{"preset":"strict"}',
      servingMode: "hybrid",
      defaultPolicyId: "managed-runtime",
      defaultModelRoutingId: "mr-1",
      defaultDurableMemoryId: "mem-1",
      evaluationSuiteId: "eval-1",
      defaultSystemPrompt: "Diagnose clusters.",
    });

    expect(parsed).toEqual({
      skillIds: ["kubernetes-expert", "incident-triage"],
      mcpServerIds: ["k8s-readonly-mcp"],
      knowledgeSourceIds: ["vdb-1"],
      accessPolicyIds: ["11111111-1111-4111-8111-111111111111"],
      guardrailIds: ["guardrail-pii-secret-shield"],
      budget: { ...DEFAULT_AGENT_BUDGET, preset: "strict" },
      servingMode: "hybrid",
      policyId: "managed-runtime",
      modelRoutingId: "mr-1",
      durableMemoryId: "mem-1",
      evaluationSuiteId: "eval-1",
      systemPrompt: "Diagnose clusters.",
    });
  });
});
