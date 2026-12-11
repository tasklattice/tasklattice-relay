import type { TFunction } from "i18next";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CreditCard } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { getProjectQuota } from "@/services/project";

function formatResetCountdown(resetsAt: string | null, t: TFunction<"cost">): string | null {
  if (!resetsAt) return null;
  const ms = Date.parse(resetsAt) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 24) return t("hoursLeft", { count: Math.max(1, hours) });
  return t("daysLeft", { count: Math.ceil(hours / 24) });
}

export function SidebarBudgetCard({
  projectId,
  collapsed,
  enabled,
  onNavigate,
}: {
  projectId: string;
  collapsed: boolean;
  enabled: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useTranslation("cost");
  const { formatCurrency, formatNumber } = usePlatformFormatting();
  const quotaQuery = useQuery({
    queryKey: ["sidebar-project-quota", projectId],
    queryFn: () => getProjectQuota(projectId),
    enabled: Boolean(projectId) && enabled,
    staleTime: 60_000,
    retry: false,
  });

  if (!enabled || quotaQuery.isError) return null;

  const quota = quotaQuery.data;
  const spend = quota?.usage.spendUsd ?? 0;
  const hardBudget = quota?.hardBudgetUsd ?? null;
  const tokens = quota?.usage.totalTokens ?? 0;
  const pct =
    hardBudget !== null && hardBudget > 0
      ? Math.min(100, Math.round((spend / hardBudget) * 1000) / 10)
      : null;

  const toneBar =
    pct !== null && pct >= 100
      ? "bg-destructive"
      : pct !== null && pct >= 80
        ? "bg-amber-500"
        : "bg-emerald-500";
  const toneDot =
    pct !== null && pct >= 100
      ? "bg-destructive"
      : pct !== null && pct >= 80
        ? "bg-amber-500"
        : "bg-emerald-500";

  const targetRange = quota?.budgetDuration ?? "30d";
  const resetText = formatResetCountdown(quota?.budgetResetsAt ?? null, t);
  const formatUsd = (value: number) => value > 0 && value < 0.01
    ? t("belowAmount", { amount: formatCurrency(0.01) })
    : formatCurrency(value);
  const formatCompactTokens = (value: number) => formatNumber(value, { notation: "compact", maximumFractionDigits: 1 });
  const spendLabel = hardBudget !== null
    ? `${formatUsd(spend)} / ${formatUsd(hardBudget)}`
    : formatUsd(spend);

  if (collapsed) {
    return (
      <div className="shrink-0 px-2 pb-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              to="/$projectId/cost"
              params={{ projectId }}
              search={{ range: targetRange }}
              onClick={onNavigate}
              aria-label={t("projectBudget", { value1: spendLabel })}
              className="relative mx-auto grid size-9 place-items-center rounded-lg bg-muted/45 text-sidebar-foreground/80 transition-colors hover:bg-muted/80 hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring"
            >
              <CreditCard className="size-4 text-primary" aria-hidden="true" />
              {quota && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-1.5 right-1.5 size-1.5 rounded-full ring-2 ring-sidebar",
                    toneDot,
                  )}
                />
              )}
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={8}>
            <div className="space-y-0.5 text-xs">
              <div className="font-medium">
                {t("budget")}{quota?.budgetDuration ? t("value", { value1: quota.budgetDuration }) : ""}
              </div>
              <div className="font-mono tabular-nums">{spendLabel}</div>
              <div className="text-[11px] text-muted-foreground">
                {formatCompactTokens(tokens)} {t("tok")}{resetText ? t("value", { value1: resetText }) : ""}
              </div>
            </div>
          </TooltipContent>
        </Tooltip>
      </div>
    );
  }

  return (
    <div className="shrink-0 px-2.5 pb-2 pt-1">
      <Link
        to="/$projectId/cost"
        params={{ projectId }}
        search={{ range: targetRange }}
        onClick={onNavigate}
        className="block rounded-lg bg-muted/45 px-2.5 py-2 text-left transition-colors hover:bg-muted/75 focus-visible:outline-2 focus-visible:outline-sidebar-ring"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-sidebar-foreground/85">
            <CreditCard className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>{t("budget")}</span>
            {quota?.budgetDuration ? (
              <span className="rounded bg-sidebar-border/60 px-1 py-0.5 font-mono text-[9px] leading-none text-muted-foreground">
                {quota.budgetDuration}
              </span>
            ) : null}
          </span>
          <span className="font-mono text-[11px] font-medium tabular-nums text-sidebar-foreground">
            {quotaQuery.isPending ? "…" : spendLabel}
          </span>
        </div>

        {pct !== null ? (
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-sidebar-border">
            <div
              className={cn("h-full rounded-full transition-[width]", toneBar)}
              style={{ width: `${Math.max(2, Math.min(100, pct))}%` }}
            />
          </div>
        ) : null}

        <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
          <span>
            {quotaQuery.isPending ? t("loadingUsage") : t("tok2", { value1: formatCompactTokens(tokens) })}
          </span>
          <span>
            {resetText
              ?? (quota?.maxInstances !== null && quota?.maxInstances !== undefined
                ? t("agents", { value1: quota.usage.instances, value2: quota.maxInstances })
                : quota
                  ? t("agents2", { value1: quota.usage.instances })
                  : "")}
          </span>
        </div>
      </Link>
    </div>
  );
}
