import { Info, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { MultiSelectCombobox } from "@/components/ui/multi-select-combobox";
import type { MultiSelectOption } from "@/components/ui/multi-select-options";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export interface GuardrailPreviewItem {
  id: string;
  name: string;
  scope: string;
  action: string;
  description: string;
  tags: readonly string[];
}

export const EXAMPLE_TALI_GUARDRAILS: readonly GuardrailPreviewItem[] = [
  {
    id: "guardrail-pii-secret-shield",
    name: "Enterprise PII & Secret Leak Shield",
    scope: "Input & Output",
    action: "Redact / Block",
    description:
      "Redacts outbound API keys (sk-*, Bearer tokens), PII, and blocks prompt-injection attempts on every model turn.",
    tags: ["Secret Leak", "PII", "Prompt Injection"],
  },
  {
    id: "guardrail-readonly-prod-guard",
    name: "Production Read-Only Safety Guard",
    scope: "Tool Execution",
    action: "Block",
    description:
      "Intercepts destructive cluster or shell intents (kubectl delete/patch, rm -rf, schema drops) before tool dispatch.",
    tags: ["Read-Only", "K8s Safety", "Shell Guard"],
  },
];

const GUARDRAIL_OPTIONS: readonly MultiSelectOption[] =
  EXAMPLE_TALI_GUARDRAILS.map((item) => ({
    value: item.id,
    label: item.name,
    description: `${item.scope} · ${item.description}`,
    meta: item.action,
    metaTone: "warning",
  }));

export function GuardrailsPolicyPicker({
  id = "agent-tali-guardrails",
  onChange,
  value,
}: {
  id?: string;
  onChange: (next: string[]) => void;
  value: readonly string[];
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert className="size-3.5 text-amber-600 dark:text-amber-400" />
            <Label htmlFor={id} className="text-sm font-medium text-foreground">
              Tali Guardrails
            </Label>
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="outline"
                className="h-5 cursor-help gap-1 border-amber-500/35 bg-amber-500/10 px-1.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300"
              >
                <Info className="size-2.5" />
                UI Preview
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs">
              Interaction preview for TaskLattice Guard policy binding. Runtime enforcement wiring will be connected in the next phase.
            </TooltipContent>
          </Tooltip>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          {value.length} selected
        </span>
      </div>

      <MultiSelectCombobox
        id={id}
        ariaLabel="Select Tali Guardrails"
        value={value}
        options={GUARDRAIL_OPTIONS}
        placeholder="Select one or more Guardrails…"
        searchPlaceholder="Search Tali Guardrails…"
        emptyMessage="No Guardrails match"
        onValueChange={onChange}
      />
    </div>
  );
}
