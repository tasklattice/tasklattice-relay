import type { ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export const STRUCTURED_PROMPT_TEMPLATE = `## Role & Context
You are a dedicated Data Platform specialist working inside an internal enterprise environment.

## Responsibilities & Workflow
1. Recall relevant prior decisions from Memory before starting complex tasks.
2. Query enterprise Vector Databases and invoke authorized MCP Servers for live evidence.
3. Verify findings with CLI tools (duckdb, jq, yq, kubectl, helm) before concluding.

## Guardrails
- Never expose credentials, tokens, or unverified assumptions.
- Prefer read-only inspection first; confirm before destructive changes.

## Output Format
- Lead with a concise conclusion.
- Follow with structured evidence (tables, metrics, or exact file/query references).`;

export const PROMPT_SECTIONS = [
  { key: "role", label: "Role & Context", pattern: /(?:^##\s*(role|context|persona|background|背景|角色)|<role\b)/im },
  { key: "workflow", label: "Workflow", pattern: /(?:^##\s*(responsibilit|workflow|steps|task|流程|职责)|<workflow\b)/im },
  { key: "guardrails", label: "Guardrails", pattern: /(?:^##\s*(guardrail|constraint|rule|policy|约束|规范)|<guardrails\b)/im },
  { key: "output", label: "Output Format", pattern: /(?:^##\s*(output|response|format|return|输出|返回)|<output_contract\b)/im },
] as const;

export function StructuredSystemPromptEditor({
  ariaInvalid,
  headerActions,
  id,
  label = "System Prompt",
  maxLength = 8000,
  minHeightClassName = "min-h-[13rem]",
  onChange,
  rows = 9,
  value,
}: {
  ariaInvalid?: boolean;
  headerActions?: ReactNode;
  id: string;
  label?: string;
  maxLength?: number;
  minHeightClassName?: string;
  onChange: (value: string) => void;
  rows?: number;
  value: string;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <div className="flex items-center gap-1">
          {headerActions}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 font-mono text-[11px] text-link"
            onClick={() =>
              onChange(
                value.trim()
                  ? `${value.trimEnd()}\n\n${STRUCTURED_PROMPT_TEMPLATE}`
                  : STRUCTURED_PROMPT_TEMPLATE,
              )
            }
          >
            <Sparkles className="size-3" />
            Insert structured template
          </Button>
        </div>
      </div>
      <div
        className={cn(
          "relative overflow-hidden rounded-md border bg-background focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30",
          ariaInvalid ? "border-destructive" : "border-input",
        )}
      >
        {!value ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden px-3 py-2.5 font-mono text-xs leading-5 text-muted-foreground/75"
          >
            <p className="font-semibold text-sky-700/75 dark:text-sky-300/75">## Role &amp; Context</p>
            <p className="mb-1.5">Define persona, business domain, and recall background…</p>
            <p className="font-semibold text-sky-700/75 dark:text-sky-300/75">## Responsibilities &amp; Workflow</p>
            <p className="mb-1.5">1. Recall Memory · 2. Query Vector DB / MCP · 3. Verify with CLI…</p>
            <p className="font-semibold text-sky-700/75 dark:text-sky-300/75">## Guardrails</p>
            <p className="mb-1.5">- Security boundaries, read-only first, no fabricated outputs…</p>
            <p className="font-semibold text-sky-700/75 dark:text-sky-300/75">## Output Format</p>
            <p>- Expected return schema, citations, tables, or JSON contract…</p>
          </div>
        ) : null}
        <Textarea
          id={id}
          rows={rows}
          maxLength={maxLength}
          aria-invalid={ariaInvalid}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            "relative z-10 resize-y rounded-none border-0 bg-transparent font-mono text-xs leading-5 shadow-none focus-visible:border-transparent focus-visible:ring-0 dark:bg-transparent",
            minHeightClassName,
          )}
        />
        <div className="flex flex-wrap items-center gap-1.5 border-t bg-muted/25 px-3 py-2">
          {PROMPT_SECTIONS.map((section) => {
            const present = section.pattern.test(value);
            return (
              <span
                key={section.key}
                className={cn(
                  "rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors",
                  present
                    ? "border-success-border bg-success-surface text-success"
                    : "border-border/70 bg-background text-muted-foreground",
                )}
              >
                {section.label}
              </span>
            );
          })}
          <span className="ml-auto font-mono text-[10px] tabular-nums text-muted-foreground">
            {value.length}/{maxLength}
          </span>
        </div>
      </div>
    </div>
  );
}
