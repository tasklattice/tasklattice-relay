import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useState, type ReactElement, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Copy } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { getPlatformTimezone } from "@/lib/platform-preferences";
import { cn } from "@/lib/utils";

export type ResourceSortDirection = "asc" | "desc";

export const resourceTableHeaderRowClass = "border-b bg-transparent";
export const resourceTableHeaderCellClass =
  "px-3 py-2.5 text-xs font-medium text-muted-foreground whitespace-nowrap";
export const resourceTableBodyClass = "divide-y divide-border/70";
export const resourceTableRowClass = "transition-colors hover:bg-muted/35";
export const resourceTableCellClass = "px-3 py-2.5";

export function formatConsoleTimestamp(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const timeZone = getPlatformTimezone();
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone,
  }).formatToParts(date);
  const byType = new Map(parts.map((part) => [part.type, part.value]));
  const hour = byType.get("hour") === "24" ? "00" : (byType.get("hour") ?? "00");
  return `${byType.get("year")}-${byType.get("month")}-${byType.get("day")} ${hour}:${byType.get("minute")}:${byType.get("second")}`;
}

export function formatCompactRelativeAge(
  value: string | null | undefined,
  now = Date.now(),
): string {
  if (!value) return "";
  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return "";
  const elapsedMs = Math.max(0, now - timestamp);
  const seconds = Math.floor(elapsedMs / 1000);
  if (seconds < 60) return "<1m ago";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h ago`;
}

export function ResourceTableShell({
  toolbar,
  children,
  footer,
}: {
  toolbar?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <TooltipProvider>
      <Card variant="data">
        <CardHeader className="border-b py-3">
          <div className="flex flex-wrap items-center gap-2.5">{toolbar}</div>
        </CardHeader>
        <CardContent className="px-0">
          {children}
          {footer}
        </CardContent>
      </Card>
    </TooltipProvider>
  );
}

export function ResourceTable({
  children,
  minWidthClassName = "min-w-0",
}: {
  children: ReactNode;
  minWidthClassName?: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className={cn("w-full border-collapse text-left text-sm", minWidthClassName)}>
        {children}
      </table>
    </div>
  );
}

export function ResourceSortableHeader<TField extends string>({
  label,
  field,
  activeField,
  direction,
  onSort,
}: {
  label: string;
  field: TField;
  activeField: TField;
  direction: ResourceSortDirection;
  onSort: (field: TField) => void;
}) {
  const active = activeField === field;
  const Icon = !active ? ArrowUpDown : direction === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium transition-colors hover:text-foreground focus-visible:outline-2",
        active ? "text-foreground" : "text-muted-foreground",
      )}
    >
      <span>{label}</span>
      <Icon className={cn("size-3", active ? "opacity-100" : "opacity-50")} />
    </button>
  );
}

export function ResourceCopyableId({
  id,
  displayText,
  label = "ID",
}: {
  id: string;
  displayText?: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(id);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      <code className="truncate font-mono text-xs text-foreground/90" title={id}>
        {displayText ?? id}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy ${label} ${id}`}
        title={copied ? "Copied" : `Copy ${id}`}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-60 transition-opacity hover:bg-muted hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2"
      >
        {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  );
}

export function ResourceTimestamp({
  value,
  emptyLabel = "—",
}: {
  value: string | null | undefined;
  emptyLabel?: string;
}) {
  const { formatDateTime: formatPlatformDateTime } = usePlatformFormatting();
  if (!value) {
    return <span className="text-xs text-muted-foreground">{emptyLabel}</span>;
  }
  const formatted = formatConsoleTimestamp(value);
  if (formatted === "—") {
    return <span className="text-xs text-muted-foreground">{emptyLabel}</span>;
  }
  const age = formatCompactRelativeAge(value);
  const timezone = getPlatformTimezone();
  return (
    <time
      dateTime={value}
      title={`${formatPlatformDateTime(value)} (${timezone})`}
      className="block whitespace-nowrap"
    >
      <span className="block font-mono text-xs tabular-nums text-foreground">
        {formatted}
      </span>
      {age ? (
        <span className="block text-[11px] tabular-nums text-muted-foreground">
          {age}
        </span>
      ) : null}
    </time>
  );
}

export function ResourceActionTooltip({
  children,
  label,
}: {
  children: ReactElement;
  label: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{children}</span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}
