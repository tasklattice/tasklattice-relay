import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { AccessPolicy, ModelRouting, SandboxPolicy } from "@tali/contracts";
import { CircleAlert, CircleHelp, Route } from "lucide-react";
import { StatusBanner } from "@/components/shared/status";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

export function FooterAction({
  children,
  reason,
}: {
  children: ReactNode;
  reason: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 sm:items-end">
      {reason ? (
        <p
          id="create-instance-action-reason"
          role="status"
          className="max-w-sm text-xs leading-5 text-muted-foreground"
        >
          {reason}
        </p>
      ) : null}
      {children}
    </div>
  );
}

export function CreationReadinessNotice({
  accessPolicies,
  accessPoliciesError,
  accessPoliciesPending,
  modelRoutings,
  modelRoutingsError,
  modelRoutingsPending,
  onRetryAccessPolicies,
  onRetryModelRoutings,
  onRetryRuntimePolicies,
  projectId,
  runtimePolicies,
  runtimePoliciesError,
  runtimePoliciesPending,
}: {
  accessPolicies: readonly AccessPolicy[];
  accessPoliciesError: Error | null;
  accessPoliciesPending: boolean;
  modelRoutings: readonly ModelRouting[];
  modelRoutingsError: Error | null;
  modelRoutingsPending: boolean;
  onRetryAccessPolicies: () => void;
  onRetryModelRoutings: () => void;
  onRetryRuntimePolicies: () => void;
  projectId: string;
  runtimePolicies: readonly SandboxPolicy[];
  runtimePoliciesError: Error | null;
  runtimePoliciesPending: boolean;
}) {
  const pending = accessPoliciesPending
    || modelRoutingsPending
    || runtimePoliciesPending;
  const hasActiveAccessPolicy = accessPolicies.some(
    (policy) => policy.status === "ACTIVE",
  );
  const hasReadyRouting = modelRoutings.some(
    (routing) => routing.status === "READY",
  );
  const hasError = Boolean(
    accessPoliciesError || modelRoutingsError || runtimePoliciesError,
  );
  const hasMissingPrerequisite = !pending
    && (!hasActiveAccessPolicy || !runtimePolicies.length || !hasReadyRouting);

  if (!pending && !hasError && !hasMissingPrerequisite) return null;

  return (
    <section
      aria-labelledby="creation-readiness-heading"
      className="border-l-2 border-amber-500 bg-amber-500/5 px-4 py-3"
    >
      <div className="flex items-start gap-3">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
        <div className="min-w-0 flex-1">
          <h3 id="creation-readiness-heading" className="text-sm font-semibold">
            Creation readiness
          </h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Resolve these Project prerequisites before the final review. Your
            draft stays in this browser tab if you leave to configure them.
          </p>
          <ul className="mt-3 space-y-2 text-xs leading-5">
            {pending ? (
              <li role="status">Checking policies and routing…</li>
            ) : null}
            {accessPoliciesError ? (
              <li className="flex flex-wrap items-center gap-x-2">
                <span>Access Policies could not be loaded.</span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto min-h-0 p-0 text-current"
                  onClick={onRetryAccessPolicies}
                >
                  Try again
                </Button>
              </li>
            ) : !accessPoliciesPending && !hasActiveAccessPolicy ? (
              <li>
                <Button asChild variant="link" size="sm" className="h-auto min-h-0 p-0 text-current">
                  <Link to="/$projectId/access-policies" params={{ projectId }}>
                    Create or activate an Access Policy
                  </Link>
                </Button>
              </li>
            ) : null}
            {runtimePoliciesError ? (
              <li className="flex flex-wrap items-center gap-x-2">
                <span>Sandbox Policies could not be loaded.</span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto min-h-0 p-0 text-current"
                  onClick={onRetryRuntimePolicies}
                >
                  Try again
                </Button>
              </li>
            ) : !runtimePoliciesPending && !runtimePolicies.length ? (
              <li>
                <Button asChild variant="link" size="sm" className="h-auto min-h-0 p-0 text-current">
                  <Link to="/$projectId/runtime-policies" params={{ projectId }}>
                    Configure a Sandbox Policy
                  </Link>
                </Button>
              </li>
            ) : null}
            {modelRoutingsError ? (
              <li className="flex flex-wrap items-center gap-x-2">
                <span>Model Routing could not be loaded.</span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto min-h-0 p-0 text-current"
                  onClick={onRetryModelRoutings}
                >
                  Try again
                </Button>
              </li>
            ) : !modelRoutingsPending && !hasReadyRouting ? (
              <li>
                <Button asChild variant="link" size="sm" className="h-auto min-h-0 p-0 text-current">
                  <Link
                    to="/$projectId/setting"
                    params={{ projectId }}
                    search={{ section: "routing" }}
                  >
                    Configure a ready Model Routing
                  </Link>
                </Button>
              </li>
            ) : null}
          </ul>
        </div>
      </div>
    </section>
  );
}

export function ModelRoutingIdentity({
  routing,
  showDescription = false,
}: {
  routing: ModelRouting;
  showDescription?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3 text-left">
      <span className="grid size-8 shrink-0 place-items-center rounded-sm border border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400">
        <Route className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <strong className="text-sm">{routing.name}</strong>
          {routing.isDefault ? (
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Project default
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {routing.publicModelAlias} · {routing.status.replaceAll("_", " ")}
        </span>
        {showDescription && routing.description ? (
          <span className="mt-0.5 block max-w-lg truncate text-[11px] text-muted-foreground">
            {routing.description}
          </span>
        ) : null}
      </span>
    </span>
  );
}

export function FieldLabel({
  htmlFor,
  label,
  required = false,
  tip,
}: {
  htmlFor?: string;
  label: string;
  required?: boolean;
  tip: string;
}) {
  return (
    <div className="flex items-center gap-0.5">
      <Label htmlFor={htmlFor} required={required}>{label}</Label>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`About ${label}`}
            className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors after:absolute after:-inset-1.5 after:content-[''] hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <CircleHelp className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6} className="max-w-72 leading-5">
          {tip}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

export function ReviewAssessment({
  accessPolicyNames,
  incompleteMcpNames,
}: {
  accessPolicyNames: readonly string[];
  incompleteMcpNames: readonly string[];
}) {
  const warnings = [
    ...(!accessPolicyNames.length
      ? ["Select at least one active Access Policy before creating this Agent."]
      : []),
    ...(incompleteMcpNames.length
      ? [
          `Complete the connection or access request for ${incompleteMcpNames.join(", ")} before relying on those tools.`,
        ]
      : []),
  ];

  return (
    <StatusBanner
      tone={warnings.length ? "warning" : "success"}
      title={warnings.length ? "Ready with attention required" : "Ready to create"}
    >
      <p>
        Required deployment controls are complete: Agent definition, Memory,
        capabilities, Access Policies, Sandbox Policy, and Routing.
      </p>
      {accessPolicyNames.length ? (
        <p className="mt-2">
          <span>Effective Access Policies:</span>{" "}
          <strong className="font-semibold text-foreground">{accessPolicyNames.join(", ")}</strong>
        </p>
      ) : null}
      {warnings.length ? (
        <ul className="mt-2 space-y-1 text-foreground">
          {warnings.map((warning) => (
            <li key={warning}>• {warning}</li>
          ))}
        </ul>
      ) : null}
    </StatusBanner>
  );
}
