import { describe, expect, it } from "vitest";
import {
  AGENT_BUDGET_PRESETS,
  formatBudgetSummary,
  validateAgentBudgetDraft,
} from "./agent-budget-step";

describe("agent-budget-step", () => {
  it("formats preset summaries clearly", () => {
    const inherit = AGENT_BUDGET_PRESETS.find((p) => p.id === "inherit")!;
    const standard = AGENT_BUDGET_PRESETS.find((p) => p.id === "standard")!;
    expect(formatBudgetSummary(inherit.config)).toBe("Inherit Project Quota");
    expect(formatBudgetSummary(standard.config)).toBe("$20 / 5h · $150 total · 120 RPM");
  });

  it("rejects total quota smaller than window quota", () => {
    expect(
      validateAgentBudgetDraft({
        preset: "custom",
        windowBudgetUsd: 50,
        windowDuration: "5h",
        totalBudgetUsd: 20,
        rpmLimit: null,
        tpmLimit: null,
        alertThresholdPercent: 80,
      }),
    ).toContain("Total quota must be greater than or equal to the window quota");
  });
});
