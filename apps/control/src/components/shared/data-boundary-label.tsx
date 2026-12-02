import {
  complianceDomainCatalog,
  type ComplianceDomain,
} from "@tali/contracts";
import { Globe, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";

const dataBoundaryCodes: Record<ComplianceDomain, string> = {
  GLOBAL: "GLB",
  CN_MAINLAND: "CN",
  EU_EEA: "EU",
  US: "US",
  UK: "UK",
  APAC_EX_CN: "APAC",
};

export function dataBoundaryLabel(domain: ComplianceDomain): string {
  return (
    complianceDomainCatalog.find((item) => item.id === domain)?.label ?? domain
  );
}

export function dataBoundaryOptionLabel(domain: ComplianceDomain): string {
  return `[${dataBoundaryCodes[domain]}] ${dataBoundaryLabel(domain)}`;
}

export function DataBoundaryLabel({
  className,
  domain,
}: {
  className?: string;
  domain: ComplianceDomain;
}) {
  const Icon = domain === "GLOBAL" ? Globe : MapPin;
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
      <span>{dataBoundaryLabel(domain)}</span>
    </span>
  );
}
