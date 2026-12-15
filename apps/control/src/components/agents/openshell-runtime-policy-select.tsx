import type { SandboxPolicy } from "@tali/contracts";
import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const DEFAULT_SENTINEL = "__default__";

export function SandboxPolicyIdentity({
  policy,
  isDefault = false,
  defaultLabel = "Default",
  showDescription = false,
}: {
  policy: SandboxPolicy;
  isDefault?: boolean;
  defaultLabel?: string;
  showDescription?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3 text-left">
      <span className="grid size-8 shrink-0 place-items-center rounded-sm border border-indigo-500/25 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
        <ShieldCheck className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="inline-flex items-center gap-1.5">
          <strong className="block text-sm">{policy.name}</strong>
          {isDefault ? (
            <Badge
              variant="secondary"
              className="h-4 px-1.5 font-mono text-[10px] font-normal"
            >
              {defaultLabel}
            </Badge>
          ) : null}
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {policy.networkAccess}
        </span>
        {showDescription && policy.description ? (
          <span className="mt-0.5 block max-w-lg truncate text-[11px] text-muted-foreground">
            {policy.description}
          </span>
        ) : null}
      </span>
    </span>
  );
}

export function OpenShellRuntimePolicySelect({
  id,
  ariaLabel,
  value,
  policies,
  defaultPolicyId,
  allowInheritDefault = false,
  inheritDefaultLabel = "Project default Runtime Policy",
  defaultBadgeLabel = "Default",
  placeholder = "Select a Runtime Policy",
  disabled = false,
  required = false,
  onChange,
}: {
  id: string;
  ariaLabel: string;
  value: string;
  policies: readonly SandboxPolicy[];
  defaultPolicyId?: string | undefined;
  allowInheritDefault?: boolean;
  inheritDefaultLabel?: string;
  defaultBadgeLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  onChange: (policyId: string) => void;
}) {
  const selectedPolicy = policies.find((policy) => policy.id === value);
  const selectValue = allowInheritDefault ? (value || DEFAULT_SENTINEL) : value;

  return (
    <Select
      required={required}
      value={selectValue}
      disabled={disabled}
      onValueChange={(next) =>
        onChange(allowInheritDefault && next === DEFAULT_SENTINEL ? "" : next)
      }
    >
      <SelectTrigger
        id={id}
        aria-label={ariaLabel}
        className="h-auto min-h-11 w-full py-2"
      >
        <SelectValue placeholder={placeholder}>
          {selectedPolicy ? (
            <SandboxPolicyIdentity
              policy={selectedPolicy}
              isDefault={selectedPolicy.id === defaultPolicyId}
              defaultLabel={defaultBadgeLabel}
            />
          ) : allowInheritDefault ? (
            inheritDefaultLabel
          ) : null}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {allowInheritDefault ? (
          <SelectItem value={DEFAULT_SENTINEL}>{inheritDefaultLabel}</SelectItem>
        ) : null}
        {policies.map((policy) => (
          <SelectItem key={policy.id} value={policy.id} className="py-2.5">
            <SandboxPolicyIdentity
              policy={policy}
              isDefault={policy.id === defaultPolicyId}
              defaultLabel={defaultBadgeLabel}
              showDescription
            />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
