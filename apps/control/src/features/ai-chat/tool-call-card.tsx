import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Database,
  FileCode2,
  Globe,
  LoaderCircle,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface AiToolCall {
  id: string;
  tool: string;
  status: "running" | "completed" | "failed";
  preview?: string;
  startedAt: number;
  finishedAt?: number;
}

function toolIcon(tool: string) {
  const lower = tool.toLowerCase();
  if (lower.includes("term") || lower.includes("shell") || lower.includes("bash") || lower.includes("exec")) {
    return Terminal;
  }
  if (lower.includes("mem") || lower.includes("recall") || lower.includes("retain") || lower.includes("hindsight")) {
    return Database;
  }
  if (lower.includes("web") || lower.includes("search") || lower.includes("fetch") || lower.includes("http")) {
    return Globe;
  }
  if (lower.includes("file") || lower.includes("read") || lower.includes("write") || lower.includes("patch") || lower.includes("edit")) {
    return FileCode2;
  }
  if (lower.includes("skill")) {
    return Sparkles;
  }
  return Wrench;
}

function formatToolName(tool: string): string {
  return tool
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatDuration(startedAt: number, finishedAt?: number): string | null {
  if (!finishedAt || finishedAt < startedAt) return null;
  const ms = finishedAt - startedAt;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function ToolCallCard({ call }: { call: AiToolCall }) {
  const [expanded, setExpanded] = useState(false);
  const Icon = toolIcon(call.tool);
  const duration = formatDuration(call.startedAt, call.finishedAt);
  const hasPreview = Boolean(call.preview?.trim());

  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border bg-card text-xs transition-colors",
        call.status === "failed" ? "border-destructive/35" : "border-border",
      )}
    >
      <button
        type="button"
        disabled={!hasPreview}
        aria-expanded={hasPreview ? expanded : undefined}
        onClick={() => hasPreview && setExpanded((prev) => !prev)}
        className={cn(
          "flex w-full items-center gap-2 px-3 py-2 text-left",
          hasPreview && "hover:bg-muted/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        )}
      >
        <span className="grid size-5 shrink-0 place-items-center rounded bg-muted text-muted-foreground">
          <Icon className="size-3" aria-hidden="true" />
        </span>
        <span className="font-medium text-foreground">{formatToolName(call.tool)}</span>
        {hasPreview && !expanded && (
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{call.preview}</span>
        )}
        <span className="ms-auto flex shrink-0 items-center gap-2">
          {duration && (
            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{duration}</span>
          )}
          {call.status === "running" ? (
            <LoaderCircle className="size-3.5 animate-spin text-primary" aria-label="Running" />
          ) : call.status === "failed" ? (
            <AlertCircle className="size-3.5 text-destructive" aria-label="Failed" />
          ) : (
            <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-label="Completed" />
          )}
          {hasPreview && (
            <ChevronRight
              className={cn("size-3.5 text-muted-foreground transition-transform", expanded && "rotate-90")}
              aria-hidden="true"
            />
          )}
        </span>
      </button>
      {hasPreview && expanded && (
        <div className="border-t border-border bg-muted/30 px-3 py-2 font-mono text-[11px] leading-relaxed text-muted-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">
          {call.preview}
        </div>
      )}
    </div>
  );
}

export function ToolCallList({ calls }: { calls: readonly AiToolCall[] }) {
  if (!calls.length) return null;
  return (
    <div className="space-y-1.5" role="region" aria-label="Tool invocations">
      {calls.map((call) => (
        <ToolCallCard key={call.id} call={call} />
      ))}
    </div>
  );
}
