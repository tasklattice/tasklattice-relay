import { useTranslation } from "react-i18next";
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

export function GuardrailsPolicyPicker({
  id = "agent-tali-guardrails",
  onChange,
  value,
}: {
  id?: string;
  onChange: (next: string[]) => void;
  value: readonly string[];
}) {
  const { t } = useTranslation("studio");

  const options: readonly MultiSelectOption[] = [
    {
      value: "guardrail-pii-secret-shield",
      label: t("piiGuardrail"),
      description: t("value", { value1: t("inputOutput"), value2: t("redactsOutboundApiKeysSkBearer") }),
      meta: t("redactBlock"),
      metaTone: "warning",
    },
    {
      value: "guardrail-readonly-prod-guard",
      label: t("readonlyGuardrail"),
      description: t("value", { value1: t("toolExecution"), value2: t("interceptsDestructiveClusterOrShellIntents") }),
      meta: t("block"),
      metaTone: "warning",
    },
  ];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert className="size-3.5 text-amber-600 dark:text-amber-400" />
            <Label htmlFor={id} className="text-sm font-medium text-foreground">
              {t("taliGuardrails")}
            </Label>
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge
                variant="outline"
                className="h-5 cursor-help gap-1 border-amber-500/35 bg-amber-500/10 px-1.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300"
              >
                <Info className="size-2.5" />
                {t("uiPreview")}
              </Badge>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs">
              {t("interactionPreviewForTasklatticeGuardPolicy")}
            </TooltipContent>
          </Tooltip>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground">
          {value.length} {t("selected")}
        </span>
      </div>

      <MultiSelectCombobox
        id={id}
        ariaLabel="Select Tali Guardrails"
        value={value}
        options={options}
        placeholder={t("selectOneOrMoreGuardrails")}
        searchPlaceholder="Search Tali Guardrails…"
        emptyMessage={t("noGuardrailsMatch")}
        onValueChange={onChange}
      />
    </div>
  );
}
