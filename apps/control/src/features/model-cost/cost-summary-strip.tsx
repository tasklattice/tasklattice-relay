import { useCostFormatting } from "./use-cost-formatting";
import { useTranslation } from "react-i18next";
import type { CostSummary } from "@tali/contracts";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

function Trend({ value, label }: { value: number | undefined; label: string }) {
  const { t } = useTranslation("cost");
  if (value === undefined || !Number.isFinite(value)) {
    return <span className="inline-flex items-center gap-1 text-muted-foreground"><Minus className="size-3" />{t("noPriorData")}</span>;
  }
  const normalized = Math.abs(value) < 0.05 ? 0 : value;
  const Icon = normalized > 0 ? ArrowUpRight : normalized < 0 ? ArrowDownRight : Minus;
  return (
    <span className={normalized > 0 ? "inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400" : normalized < 0 ? "inline-flex items-center gap-1 text-rose-700 dark:text-rose-400" : "inline-flex items-center gap-1 text-muted-foreground"}>
      <Icon className="size-3" />
      {Math.abs(normalized).toFixed(1)}{t("vsPrior")} {label}
    </span>
  );
}

function IdentityValue({ item }: { item: CostSummary["highestCostInstance"] }) {
  const { t } = useTranslation("cost");
  const { usd, formatNumber } = useCostFormatting();
  if (!item) return <span className="text-muted-foreground">{t("noSpend")}</span>;
  return (
    <span className="block min-w-0">
      <span className="block truncate">{item.label}</span>
      <span className="mt-1 block text-xs font-normal text-muted-foreground">
        {usd(item.spend)} ({formatNumber(item.share, { style: "percent", maximumFractionDigits: 1 })})
      </span>
    </span>
  );
}

export function CostSummaryStrip({
  summary,
  priorLabel,
}: {
  summary: CostSummary;
  priorLabel: string;
}) {
  const { t } = useTranslation("cost");
  const { usd, compactNumber } = useCostFormatting();
  const items = [
    {
      label: t("totalSpend"),
      value: usd(summary.totalSpend.current),
      trend: <Trend value={summary.totalSpend.changePercent} label={priorLabel} />,
    },
    {
      label: t("totalTokens"),
      value: compactNumber(summary.totalTokens.current),
      trend: <Trend value={summary.totalTokens.changePercent} label={priorLabel} />,
    },
    {
      label: t("requests"),
      value: compactNumber(summary.requests.current),
      trend: <Trend value={summary.requests.changePercent} label={priorLabel} />,
    },
    {
      label: t("highestCostInstance"),
      value: <IdentityValue item={summary.highestCostInstance} />,
      trend: null,
    },
    {
      label: t("highestCostModel"),
      value: <IdentityValue item={summary.highestCostModel} />,
      trend: null,
    },
  ];
  return (
    <section aria-label={t("costSummary")} className="overflow-x-auto rounded-lg border border-border/70 bg-card">
      <div className="grid min-w-[900px] grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.15fr)_minmax(0,1.15fr)]">
        {items.map((item) => (
          <div key={item.label} className="min-w-0 border-l border-border/70 px-5 py-4 first:border-l-0">
            <p className="text-xs text-muted-foreground">{item.label}</p>
            <div className="mt-1 truncate text-lg font-semibold tabular-nums">{item.value}</div>
            <div className="mt-1 min-h-4 text-[11px]">{item.trend}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
