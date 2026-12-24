import type { AgentGardenIntegrationType } from "@tali/contracts";
import {
  Bot,
  Braces,
  Bug,
  ChartNoAxesCombined,
  ClipboardPlus,
  FileLock2,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  HandCoins,
  Headphones,
  KeyRound,
  Landmark,
  LibraryBig,
  PackageCheck,
  Plane,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  ShoppingBasket,
  Tag,
  Waypoints,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import {
  siArgo,
  siJupyter,
  siKubernetes,
  siOpenapiinitiative,
  siPostgresql,
  siPrometheus,
  type SimpleIcon,
} from "simple-icons";
import { cn } from "@/lib/utils";
import { agentPlatformBrandAssets } from "@/lib/agent-platforms";

const icons: Partial<Record<AgentGardenIntegrationType, LucideIcon>> = {
  a2a: Waypoints,
};

const catalogIcons: Record<string, { icon: LucideIcon; colorClass?: string }> = {
  bug: { icon: Bug },
  chart: { icon: ChartNoAxesCombined },
  "clipboard-plus": { icon: ClipboardPlus },
  "dataset-profiler": { icon: ChartNoAxesCombined, colorClass: "text-sky-600 dark:text-sky-400" },
  "dependency-audit": { icon: PackageCheck, colorClass: "text-cyan-600 dark:text-cyan-400" },
  "finance-aml": { icon: ShieldAlert, colorClass: "text-amber-600 dark:text-amber-400" },
  "finance-recon": { icon: Landmark, colorClass: "text-emerald-600 dark:text-emerald-400" },
  "git-branch": { icon: GitBranch },
  "git-commit": { icon: GitCommitHorizontal },
  "git-pull-request": { icon: GitPullRequest },
  "git-tag": { icon: Tag },
  "hand-coins": { icon: HandCoins },
  headphones: { icon: Headphones },
  landmark: { icon: Landmark },
  "library-big": { icon: LibraryBig },
  "pii-redactor": { icon: FileLock2, colorClass: "text-teal-600 dark:text-teal-400" },
  plane: { icon: Plane },
  "scan-search": { icon: ScanSearch },
  "secret-scan": { icon: KeyRound, colorClass: "text-rose-600 dark:text-rose-400" },
  "shield-check": { icon: ShieldCheck },
  "shopping-basket": { icon: ShoppingBasket },
};

const catalogSimpleIcons: Record<string, SimpleIcon> = {
  "k8s-iac": siKubernetes,
  "argocd-ops": siArgo,
  "argo-workflows-ops": siArgo,
  "jupyter-analyst": siJupyter,
  openapi: siOpenapiinitiative,
  "sql-schema": siPostgresql,
  "log-rca": siPrometheus,
};

const catalogBrandAssets: Record<string, string> = {
  git: "/assets/brands/git-icon.png",
  "git-branch": "/assets/brands/git-icon.png",
  "git-commit": "/assets/brands/git-icon.png",
  "git-pull-request": "/assets/brands/git-icon.png",
  "git-tag": "/assets/brands/git-icon.png",
};

const brandAssets: Partial<Record<AgentGardenIntegrationType, string>> = {
  ...agentPlatformBrandAssets,
  a2a: "/assets/agent-providers/a2a-agent.png",
};

export function AgentGardenIcon({
  className,
  catalogIcon,
  iconClassName,
  type,
}: {
  className?: string;
  catalogIcon?: string | undefined;
  iconClassName?: string;
  type: AgentGardenIntegrationType;
}) {
  const catalogAsset = catalogIcon ? catalogBrandAssets[catalogIcon] : undefined;
  const asset = catalogAsset ?? (!catalogIcon ? brandAssets[type] : undefined);
  const simpleIcon = catalogIcon ? catalogSimpleIcons[catalogIcon] : undefined;
  const iconEntry = catalogIcon ? catalogIcons[catalogIcon] : undefined;
  const Icon = iconEntry?.icon ?? icons[type] ?? Bot;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-md border bg-background",
        className,
      )}
    >
      {asset ? (
        <img
          src={asset}
          alt=""
          className={cn("size-6 object-contain", iconClassName)}
        />
      ) : simpleIcon ? (
        <svg
          aria-hidden="true"
          className={cn("size-5", iconClassName)}
          role="img"
          style={{ color: `#${simpleIcon.hex}` }}
          viewBox="0 0 24 24"
        >
          <path d={simpleIcon.path} fill="currentColor" />
        </svg>
      ) : (
        <Icon className={cn("size-5", iconEntry?.colorClass ?? "text-link", iconClassName)} />
      )}
    </span>
  );
}

export function AgentCapabilityIcon({
  capability,
}: {
  capability: "interactive" | "delegate" | "callable";
}) {
  const Icon =
    capability === "interactive"
      ? Braces
      : capability === "delegate"
        ? Workflow
        : Waypoints;
  return <Icon aria-hidden="true" className="size-3" />;
}
