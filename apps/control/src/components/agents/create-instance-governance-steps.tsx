import { Link } from "@tanstack/react-router";
import type {
  AccessPolicy,
  AgentBudgetConfiguration,
  ModelRouting,
  SandboxPolicyCatalog,
} from "@tali/contracts";
import { KeyRound, Route, ShieldCheck } from "lucide-react";
import { AgentBudgetFields } from "@/components/agents/agent-budget-step";
import {
  FieldLabel,
  ModelRoutingIdentity,
} from "@/components/agents/create-instance-helpers";
import { GuardrailsPolicyPicker } from "@/components/agents/guardrails-policy-picker";
import { OpenShellRuntimePolicySelect } from "@/components/agents/openshell-runtime-policy-select";
import { SpiffeIcon } from "@/components/shared/spiffe-icon";
import { StatusBadge } from "@/components/shared/status";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  MultiSelectCombobox,
  type MultiSelectOption,
} from "@/components/ui/multi-select-combobox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface QuerySlice<T> {
  data?: T | undefined;
  error: Error | null;
  isError: boolean;
  isPending: boolean;
  refetch: () => Promise<unknown>;
}

interface WorkloadIdentitySummary {
  enabled: boolean;
  trustDomain: string;
  attestationRules: ReadonlyArray<{ name: string; ttl?: string }>;
}

export function SecurityBoundariesStep({
  projectId,
  accessPolicyIds,
  onAccessPolicyIdsChange,
  accessPolicyOptions,
  accessPolicies,
  policyId,
  onPolicyIdChange,
  policies,
  workloadIdentity,
  selectedGuardrailIds,
  onGuardrailIdsChange,
}: {
  projectId: string;
  accessPolicyIds: string[];
  onAccessPolicyIdsChange: (ids: string[]) => void;
  accessPolicyOptions: MultiSelectOption[];
  accessPolicies: QuerySlice<AccessPolicy[]>;
  policyId: string;
  onPolicyIdChange: (policyId: string) => void;
  policies: QuerySlice<SandboxPolicyCatalog>;
  workloadIdentity: { data?: WorkloadIdentitySummary | undefined; isPending: boolean };
  selectedGuardrailIds: string[];
  onGuardrailIdsChange: (ids: string[]) => void;
}) {
  const invalidIds = accessPolicyIds.filter(
    (id) => !accessPolicies.data?.some((policy) => policy.id === id && policy.status === "ACTIVE"),
  );
  const missingIds = accessPolicyIds.filter(
    (id) => !accessPolicies.data?.some((policy) => policy.id === id),
  );
  const activeCount = (accessPolicies.data ?? []).filter(
    (policy) => policy.status === "ACTIVE",
  ).length;

  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle>Security Boundaries</CardTitle>
        <CardDescription>
          Configure Access Policies, OpenShell Runtime Policy, and SPIFFE Workload Identity for this Agent.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <section className="space-y-2" aria-label="Access Policies">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5">
              <KeyRound className="size-3.5 text-amber-600 dark:text-amber-400" />
              <FieldLabel
                htmlFor="instance-access-policies"
                label="Access Policies"
                required
                tip="Active policies define the MCP tools this Agent may invoke. Deny overrides allow when policies overlap."
              />
            </span>
            <Link
              to="/$projectId/access-policies"
              params={{ projectId }}
              className="text-xs font-medium text-link hover:underline"
            >
              Manage Access Policies
            </Link>
          </div>
          <MultiSelectCombobox
            id="instance-access-policies"
            ariaLabel="Select Access Policies"
            required
            value={accessPolicyIds}
            options={accessPolicyOptions}
            maxSelected={64}
            disabled={accessPolicies.isPending || accessPolicies.isError || !activeCount}
            placeholder={
              accessPolicies.isPending
                ? "Loading Access Policies…"
                : "Select one or more active policies…"
            }
            searchPlaceholder="Search Access Policies…"
            emptyMessage="No Access Policies match"
            onValueChange={onAccessPolicyIdsChange}
          />
          {accessPolicies.isError ? (
            <div
              className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive"
              role="alert"
            >
              <p>{accessPolicies.error?.message}</p>
              <Button
                className="mt-2"
                size="sm"
                variant="outline"
                onClick={() => void accessPolicies.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : !accessPolicies.isPending && !accessPolicies.data?.length ? (
            <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
              <Link
                to="/$projectId/access-policies"
                params={{ projectId }}
                className="font-semibold underline underline-offset-4"
              >
                Create an Access Policy
              </Link>{" "}
              to continue.
            </p>
          ) : !accessPolicies.isPending && !activeCount ? (
            <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
              <Link
                to="/$projectId/access-policies"
                params={{ projectId }}
                className="font-semibold underline underline-offset-4"
              >
                Activate an Access Policy
              </Link>{" "}
              to continue. Draft policies are not enforced.
            </p>
          ) : invalidIds.length ? (
            <div
              className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive"
              role="alert"
            >
              <p>
                A selected policy is missing or no longer active. Remove it or choose an active replacement.
              </p>
              {missingIds.length ? (
                <Button
                  type="button"
                  className="mt-2"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    onAccessPolicyIdsChange(
                      accessPolicyIds.filter((id) => !missingIds.includes(id)),
                    )
                  }
                >
                  Remove unavailable references ({missingIds.length})
                </Button>
              ) : null}
            </div>
          ) : !accessPolicyIds.length ? (
            <p className="text-xs text-muted-foreground">
              At least one active Access Policy is required.
            </p>
          ) : accessPolicyIds.length >= 64 ? (
            <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
              Maximum of 64 Access Policies reached.
            </p>
          ) : null}
        </section>

        <section className="space-y-2 border-t pt-5" aria-label="Runtime Policy">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-3.5 text-indigo-600 dark:text-indigo-400" />
              <FieldLabel
                htmlFor="instance-sandbox-policy"
                label="Runtime Policy"
                required
                tip="Controls filesystem, network egress, and process boundaries inside the OpenShell sandbox."
              />
            </span>
            <Link
              to="/$projectId/runtime-policies"
              params={{ projectId }}
              className="text-xs font-medium text-link hover:underline"
            >
              Manage Runtime Policies
            </Link>
          </div>
          <OpenShellRuntimePolicySelect
            id="instance-sandbox-policy"
            ariaLabel="Runtime Policy"
            required
            value={policyId}
            policies={policies.data?.policies ?? []}
            defaultPolicyId={policies.data?.defaultPolicyId}
            disabled={policies.isPending || Boolean(policies.error)}
            placeholder={
              policies.isPending ? "Loading Runtime Policies…" : "Select a Runtime Policy"
            }
            onChange={onPolicyIdChange}
          />
          {policies.error ? (
            <p role="alert" className="text-xs text-destructive">
              {policies.error.message}
            </p>
          ) : null}
        </section>

        <section className="space-y-3 border-t pt-5" aria-label="Workload Identity (SPIFFE / SVID)">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <SpiffeIcon className="size-4" />
              <span className="text-sm font-medium">Workload Identity (SPIFFE / SVID)</span>
              {workloadIdentity.isPending ? null : (
                <StatusBadge
                  label={workloadIdentity.data?.enabled ? "Auto-issued" : "Unavailable"}
                  tone={workloadIdentity.data?.enabled ? "success" : "danger"}
                />
              )}
            </span>
            <Link
              to="/$projectId/workload-identity"
              params={{ projectId }}
              className="text-xs font-medium text-link hover:underline"
            >
              Manage Workload Identity
            </Link>
          </div>

          {workloadIdentity.isPending ? (
            <p className="text-xs text-muted-foreground">
              Checking SPIRE trust domain status…
            </p>
          ) : workloadIdentity.data?.enabled ? (
            <div className="space-y-2.5 rounded-lg border bg-muted/20 p-3.5 text-xs">
              <p className="leading-5 text-muted-foreground">
                Creating this Agent automatically attests its Pod UID via SPIRE and mounts a dedicated, short-lived{" "}
                <strong className="font-medium text-foreground">X.509 &amp; JWT SVID</strong> at{" "}
                <code className="font-mono text-[11px] text-foreground">
                  /run/spire/sockets/spire-agent.sock
                </code>
                .
              </p>
              <dl className="grid gap-2 border-t pt-2.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <dt className="text-[11px] text-muted-foreground">
                    SPIFFE ID (assigned on creation)
                  </dt>
                  <dd className="mt-0.5 break-all font-mono text-[11px] font-medium text-foreground">
                    spiffe://{workloadIdentity.data.trustDomain}/ns/
                    {projectId}/sandbox/{projectId}--&lt;instance-id&gt;
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">Attestation rule</dt>
                  <dd className="mt-0.5 font-mono text-[11px] text-foreground">
                    relay-openshell-sandbox-agents · TTL{" "}
                    {workloadIdentity.data.attestationRules.find(
                      (rule) => rule.name === "relay-openshell-sandbox-agents",
                    )?.ttl ?? "1h"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] text-muted-foreground">SVID delivery</dt>
                  <dd className="mt-0.5 font-mono text-[11px] text-foreground">
                    csi.spiffe.io · Control Plane Webhook
                  </dd>
                </div>
              </dl>
            </div>
          ) : (
            <p className="rounded-md border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
              SPIRE is not active in this cluster. This Agent will still start without a Workload SVID.
            </p>
          )}
        </section>

        <section className="border-t pt-5" aria-label="Tali Guardrails">
          <GuardrailsPolicyPicker
            value={selectedGuardrailIds}
            onChange={onGuardrailIdsChange}
          />
        </section>
      </CardContent>
    </Card>
  );
}

export function ModelBudgetStep({
  projectId,
  modelRoutingId,
  onModelRoutingIdChange,
  modelRoutings,
  budget,
  onBudgetChange,
}: {
  projectId: string;
  modelRoutingId: string;
  onModelRoutingIdChange: (id: string) => void;
  modelRoutings: QuerySlice<ModelRouting[]>;
  budget: AgentBudgetConfiguration;
  onBudgetChange: (next: AgentBudgetConfiguration) => void;
}) {
  const selectedRouting = modelRoutings.data?.find(
    (routing) => routing.id === modelRoutingId,
  );
  const hasReadyRouting = modelRoutings.data?.some(
    (routing) => routing.status === "READY",
  );

  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle>Model &amp; Budget</CardTitle>
        <CardDescription>
          Select Model Routing and configure rolling window and lifetime spend quotas for this Agent.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <section className="space-y-2" aria-label="Model Routing">
          <div className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5">
              <Route className="size-3.5 text-sky-600 dark:text-sky-400" />
              <FieldLabel
                htmlFor="instance-model-routing"
                label="Model Routing"
                required
                tip="LiteLLM-managed routing configuration for this Agent. An isolated key is provisioned automatically."
              />
            </span>
            <nav aria-label="Manage routing settings" className="flex items-center gap-4">
              <Link
                to="/$projectId/setting"
                params={{ projectId }}
                search={{ section: "models" }}
                className="text-xs font-medium text-link hover:underline"
              >
                Manage Models
              </Link>
              <Link
                to="/$projectId/setting"
                params={{ projectId }}
                search={{ section: "routing" }}
                className="text-xs font-medium text-link hover:underline"
              >
                Manage Routing
              </Link>
            </nav>
          </div>
          <Select
            required
            value={modelRoutingId}
            disabled={
              modelRoutings.isPending
              || modelRoutings.isError
              || !modelRoutings.data?.length
            }
            onValueChange={onModelRoutingIdChange}
          >
            <SelectTrigger
              id="instance-model-routing"
              aria-label="Model Routing"
              className="h-auto min-h-11 w-full py-2"
            >
              <SelectValue
                placeholder={
                  modelRoutings.isPending
                    ? "Loading routing…"
                    : "Select a ready routing"
                }
              >
                {selectedRouting ? <ModelRoutingIdentity routing={selectedRouting} /> : null}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {modelRoutings.data?.map((routing) => (
                <SelectItem
                  key={routing.id}
                  value={routing.id}
                  disabled={routing.status !== "READY"}
                  className="py-2.5"
                >
                  <ModelRoutingIdentity routing={routing} showDescription />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {modelRoutings.isError ? (
            <div className="text-xs text-destructive" role="alert">
              <p>{modelRoutings.error?.message}</p>
              <Button
                className="mt-2"
                size="sm"
                variant="outline"
                onClick={() => void modelRoutings.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : !modelRoutings.isPending && !modelRoutings.data?.length ? (
            <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
              Configure routing before creating an Agent.
            </p>
          ) : !modelRoutings.isPending && !hasReadyRouting ? (
            <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
              No ready routing is available. Resolve validation before creating an Agent.
            </p>
          ) : selectedRouting?.status !== "READY" ? (
            <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
              Select a ready routing to continue.
            </p>
          ) : null}
        </section>

        <section className="border-t pt-5" aria-label="Budget & Quotas">
          <AgentBudgetFields value={budget} onChange={onBudgetChange} />
        </section>
      </CardContent>
    </Card>
  );
}
