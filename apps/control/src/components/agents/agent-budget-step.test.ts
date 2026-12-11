import { describe, expect, it } from "vitest";
import { createPlatformI18n } from "@/i18n/create-i18n";
import { createLocaleFormatters } from "@/i18n/formatting";
import {
  AGENT_BUDGET_PRESETS,
  formatBudgetSummary,
  validateAgentBudgetDraft,
} from "./agent-budget-step";

describe("agent-budget-step", () => {
  it("formats preset summaries clearly", () => {
    const inherit = AGENT_BUDGET_PRESETS.find((p) => p.id === "inherit")!;
    const standard = AGENT_BUDGET_PRESETS.find((p) => p.id === "standard")!;
    const english = createPlatformI18n("en-US").getFixedT("en-US", "studio");
    const englishFormat = createLocaleFormatters("en-US", "UTC");
    const traditional = createPlatformI18n("zh-TW").getFixedT("zh-TW", "studio");
    const traditionalFormat = createLocaleFormatters("zh-TW", "UTC");
    expect(formatBudgetSummary(inherit.config, english, englishFormat)).toBe("Inherit Project quota");
    expect(formatBudgetSummary(standard.config, english, englishFormat)).toBe("$20 / 5h · $150 total · 120 RPM");
    expect(formatBudgetSummary(inherit.config, traditional, traditionalFormat)).toBe("繼承專案配額");
    expect(formatBudgetSummary(standard.config, traditional, traditionalFormat)).toContain(
      traditionalFormat.formatCurrency(150, "USD", { minimumFractionDigits: 0 }),
    );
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
