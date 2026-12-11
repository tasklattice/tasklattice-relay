import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import type {
  AgentBudgetConfiguration,
  AgentBudgetPresetId,
  AgentBudgetWindowDuration,
} from "@tali/contracts";
import { CircleDollarSign, DollarSign } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export const DEFAULT_AGENT_BUDGET: AgentBudgetConfiguration = {
  preset: "inherit",
  windowBudgetUsd: null,
  windowDuration: null,
  totalBudgetUsd: null,
  rpmLimit: null,
  tpmLimit: null,
  alertThresholdPercent: 80,
};

export const AGENT_BUDGET_PRESETS: ReadonlyArray<{
  id: AgentBudgetPresetId;
  title: string;
  summary: string;
  config: AgentBudgetConfiguration;
}> = [
  {
    id: "inherit",
    title: "Inherit Project",
    summary: "Project quota only",
    config: { ...DEFAULT_AGENT_BUDGET },
  },
  {
    id: "light",
    title: "Light",
    summary: "$5 / 5h · $30 total",
    config: {
      preset: "light",
      windowBudgetUsd: 5,
      windowDuration: "5h",
      totalBudgetUsd: 30,
      rpmLimit: 60,
      tpmLimit: null,
      alertThresholdPercent: 80,
    },
  },
  {
    id: "standard",
    title: "Standard",
    summary: "$20 / 5h · $150 total",
    config: {
      preset: "standard",
      windowBudgetUsd: 20,
      windowDuration: "5h",
      totalBudgetUsd: 150,
      rpmLimit: 120,
      tpmLimit: null,
      alertThresholdPercent: 80,
    },
  },
  {
    id: "custom",
    title: "Custom",
    summary: "Manual limits",
    config: {
      preset: "custom",
      windowBudgetUsd: 10,
      windowDuration: "5h",
      totalBudgetUsd: 100,
      rpmLimit: 120,
      tpmLimit: null,
      alertThresholdPercent: 80,
    },
  },
];

const WINDOW_DURATION_OPTIONS: ReadonlyArray<{
  value: AgentBudgetWindowDuration;
  label: string;
}> = [
  { value: "5h", label: "5 hours (rolling)" },
  { value: "1d", label: "24 hours (daily)" },
  { value: "7d", label: "7 days (weekly)" },
  { value: "30d", label: "30 days (monthly)" },
];

export function formatBudgetSummary(
  budget: AgentBudgetConfiguration,
  t: TFunction<"studio">,
  { formatCurrency, formatNumber }: ReturnType<typeof usePlatformFormatting>,
): string {
  if (budget.preset === "inherit") return t("inheritBudget");
  const parts: string[] = [];
  const budgetAmount = (value: number) => formatCurrency(value, "USD", { minimumFractionDigits: 0 });
  if (budget.windowBudgetUsd && budget.windowDuration) {
    parts.push(t("windowBudget", { amount: budgetAmount(budget.windowBudgetUsd), window: budget.windowDuration }));
  }
  if (budget.totalBudgetUsd) parts.push(t("totalBudget", { amount: budgetAmount(budget.totalBudgetUsd) }));
  if (budget.rpmLimit) parts.push(`${formatNumber(budget.rpmLimit)} RPM`);
  if (budget.tpmLimit) parts.push(`${formatNumber(budget.tpmLimit)} TPM`);
  return parts.length ? parts.join(" · ") : t("noBudgetLimit");
}

export function validateAgentBudgetDraft(budget: AgentBudgetConfiguration): string {
  if (budget.preset === "inherit") return "";
  if (
    budget.windowBudgetUsd !== undefined &&
    budget.windowBudgetUsd !== null &&
    budget.windowBudgetUsd <= 0
  ) {
    return "Window quota must be greater than $0.";
  }
  if (
    budget.totalBudgetUsd !== undefined &&
    budget.totalBudgetUsd !== null &&
    budget.totalBudgetUsd <= 0
  ) {
    return "Total quota must be greater than $0.";
  }
  if (
    budget.windowBudgetUsd !== undefined &&
    budget.windowBudgetUsd !== null &&
    budget.totalBudgetUsd !== undefined &&
    budget.totalBudgetUsd !== null &&
    budget.totalBudgetUsd < budget.windowBudgetUsd
  ) {
    return "Total quota must be greater than or equal to the window quota.";
  }
  return "";
}

function parsePositiveNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

function parsePositiveInt(raw: string): number | null {
  const parsed = parsePositiveNumber(raw);
  return parsed === null ? null : Math.floor(parsed);
}

export function AgentBudgetFields({
  onChange,
  value,
}: {
  onChange: (next: AgentBudgetConfiguration) => void;
  value: AgentBudgetConfiguration;
}) {
  const { t } = useTranslation("studio");
  const formatting = usePlatformFormatting();
  const validationError = validateAgentBudgetDraft(value);

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label id="agent-budget-preset-label" className="inline-flex items-center gap-1.5">
          <CircleDollarSign className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          Budget &amp; Quotas
        </Label>
        <div
          role="radiogroup"
          aria-labelledby="agent-budget-preset-label"
          className="grid grid-cols-2 gap-2 lg:grid-cols-4"
        >
          {AGENT_BUDGET_PRESETS.map((preset) => {
            const selected = value.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() =>
                  onChange(
                    preset.id === "custom"
                      ? {
                          ...preset.config,
                          windowBudgetUsd: value.windowBudgetUsd ?? preset.config.windowBudgetUsd,
                          windowDuration: value.windowDuration ?? "5h",
                          totalBudgetUsd: value.totalBudgetUsd ?? preset.config.totalBudgetUsd,
                          rpmLimit: value.rpmLimit ?? preset.config.rpmLimit,
                          tpmLimit: value.tpmLimit ?? null,
                        }
                      : { ...preset.config },
                  )
                }
                className={cn(
                  "rounded-md border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                  selected
                    ? "border-primary bg-primary/[0.06]"
                    : "bg-card hover:border-foreground/20 hover:bg-muted/35",
                )}
              >
                <span className="block text-xs font-semibold text-foreground">
                  {preset.title}
                </span>
                <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground">
                  {preset.summary}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {value.preset === "custom" ? (
        <div className="space-y-4 rounded-md border bg-muted/20 p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="budget-window-usd">Window quota (USD)</Label>
              <div className="relative">
                <DollarSign className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="budget-window-usd"
                  type="number"
                  min={0.5}
                  step="0.5"
                  placeholder="20"
                  className="h-9 pl-7 font-mono text-xs"
                  value={value.windowBudgetUsd ?? ""}
                  onChange={(event) => {
                    const nextWindow = parsePositiveNumber(event.target.value);
                    onChange({
                      ...value,
                      windowBudgetUsd: nextWindow,
                      windowDuration: nextWindow ? (value.windowDuration ?? "5h") : null,
                    });
                  }}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="budget-window-duration">Reset window</Label>
              <Select
                value={value.windowDuration ?? "5h"}
                disabled={!value.windowBudgetUsd}
                onValueChange={(duration) =>
                  onChange({
                    ...value,
                    windowDuration: duration as AgentBudgetWindowDuration,
                  })
                }
              >
                <SelectTrigger id="budget-window-duration" className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WINDOW_DURATION_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="budget-total-usd">Total quota (USD)</Label>
              <div className="relative">
                <DollarSign className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="budget-total-usd"
                  type="number"
                  min={1}
                  step="1"
                  placeholder="Optional cap"
                  className="h-9 pl-7 font-mono text-xs"
                  value={value.totalBudgetUsd ?? ""}
                  onChange={(event) =>
                    onChange({
                      ...value,
                      totalBudgetUsd: parsePositiveNumber(event.target.value),
                    })
                  }
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="budget-rpm">RPM limit</Label>
              <Input
                id="budget-rpm"
                type="number"
                min={1}
                step="1"
                placeholder="e.g. 120"
                className="h-9 font-mono text-xs"
                value={value.rpmLimit ?? ""}
                onChange={(event) =>
                  onChange({
                    ...value,
                    rpmLimit: parsePositiveInt(event.target.value),
                  })
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="budget-tpm">TPM limit</Label>
              <Input
                id="budget-tpm"
                type="number"
                min={1000}
                step="1000"
                placeholder="Optional"
                className="h-9 font-mono text-xs"
                value={value.tpmLimit ?? ""}
                onChange={(event) =>
                  onChange({
                    ...value,
                    tpmLimit: parsePositiveInt(event.target.value),
                  })
                }
              />
            </div>
          </div>
        </div>
      ) : value.preset !== "inherit" ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/20 px-3.5 py-2.5 text-xs">
          <span className="font-mono text-foreground">{formatBudgetSummary(value, t, formatting)}</span>
          <span className="text-muted-foreground">Enforced on this Agent&apos;s LiteLLM key</span>
        </div>
      ) : null}

      {validationError ? (
        <p role="alert" className="text-xs text-destructive">
          {validationError}
        </p>
      ) : null}
    </div>
  );
}
