import type { PlatformAuditLogEvent } from "@tali/contracts";
import { cn } from "@/lib/utils";

const outcomeLabels: Record<PlatformAuditLogEvent["outcome"], string> = {
  success: "Success",
  denied: "Denied",
  failed: "Failed",
};

export function AuditLogOutcomeMark({
  outcome,
}: {
  outcome: PlatformAuditLogEvent["outcome"];
}) {
  const tone =
    outcome === "success"
      ? "border-success-border bg-success-surface text-success"
      : outcome === "denied"
        ? "border-warning-border bg-warning-surface text-warning"
        : "border-destructive-border bg-destructive-surface text-destructive";
  const dot =
    outcome === "success"
      ? "bg-success"
      : outcome === "denied"
        ? "bg-warning"
        : "bg-destructive";

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs font-medium",
        tone,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", dot)} />
      {outcomeLabels[outcome] ?? outcome}
    </span>
  );
}
