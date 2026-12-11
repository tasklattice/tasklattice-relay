import { useEffect, useState } from "react";
import { complianceDomainCatalog } from "@tali/contracts";
import type {
  AgentInstanceRole,
  AgentProductForm,
  AgentProtocolView,
  Instance as Agent,
} from "@tali/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Eye,
  FileLock2,
  Pencil,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { RuntimePolicyViewer } from "@/components/runtime-policies/runtime-policy-viewer";
import { EntitySheet } from "@/components/shared/entity-sheet";
import { SpiffeIcon } from "@/components/shared/spiffe-icon";
import { StatusBadge, type StatusTone } from "@/components/shared/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  MultiSelectCombobox,
  type MultiSelectOption,
} from "@/components/ui/multi-select-combobox";
import { api } from "@/lib/api";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { useCurrentProjectId, useProject } from "@/hooks/use-project";
import {
  CopyableValue,
  DefinitionList,
  DetailCardHeader,
} from "./instance-detail-shared";

const CARD_ACTION_BUTTON_CLASS = "min-w-[8rem]";

function workloadIdentityStatusMeta(
  status: "ISSUED" | "REGISTERED" | "PENDING" | "UNAVAILABLE",
  probeError?: string,
): { label: string; tone: StatusTone; pulse?: boolean } {
  if (probeError) {
    return { label: "Error", tone: "danger" };
  }
  switch (status) {
    case "ISSUED":
      return { label: "SVID Issued", tone: "success" };
    case "REGISTERED":
      return { label: "CSI Pending", tone: "warning" };
    case "PENDING":
      return { label: "Pending", tone: "info", pulse: true };
    default:
      return { label: "Unavailable", tone: "danger" };
  }
}

export function InstanceConfigurationTab({
  agent,
}: {
  agent: Agent;
  form?: AgentProductForm;
  protocol?: AgentProtocolView;
  role?: AgentInstanceRole;
}) {
  const projectId = useCurrentProjectId();
  const { currentProject } = useProject();
  const canEditPolicies =
    currentProject?.effectiveCapabilities.includes(
      "CAP_AGENT_INSTANCE_ACCESS_POLICY_ASSIGN",
    ) ?? false;
  const [policiesOpen, setPoliciesOpen] = useState(false);
  const [runtimePolicyOpen, setRuntimePolicyOpen] = useState(false);
  const [runtimePolicyView, setRuntimePolicyView] = useState<"visual" | "yaml">("visual");
  const [selectedAccessPolicyIds, setSelectedAccessPolicyIds] = useState(
    agent.accessPolicyIds,
  );
  const scope = useProjectQueryScope();
  const queryClient = useQueryClient();
  const accessPolicies = useQuery({
    queryKey: scope.key("access-policies"),
    queryFn: api.listAccessPolicies,
  });
  const runtimePolicies = useQuery({
    queryKey: scope.key("runtime-policies"),
    queryFn: api.listRuntimePolicies,
  });
  const workloadIdentity = useQuery({
    queryKey: scope.key("agent-identity", agent.id),
    queryFn: () => api.getAgentIdentity(agent.id),
    refetchInterval: 60_000,
  });
  const currentRuntimePolicy = runtimePolicies.data?.policies.find(
    (policy) => policy.id === agent.policyId,
  );
  const currentAccessPolicies = agent.accessPolicyIds.map(
    (id) =>
      accessPolicies.data?.find((policy) => policy.id === id) ?? {
        id,
        name: id,
        status: undefined,
      },
  );
  const accessPolicyOptions: MultiSelectOption[] = (
    accessPolicies.data ?? []
  ).map((policy) => ({
    value: policy.id,
    label: policy.name,
    description: `${policy.serverRules.length} MCP server${policy.serverRules.length === 1 ? "" : "s"}`,
    meta: policy.status === "ACTIVE" ? "Active" : "Draft · not enforced",
    metaTone: policy.status === "ACTIVE" ? "success" : "warning",
    disabled: policy.status !== "ACTIVE",
  }));
  const invalidSelectedPolicyIds = selectedAccessPolicyIds.filter(
    (id) =>
      !accessPolicies.data?.some(
        (policy) => policy.id === id && policy.status === "ACTIVE",
      ),
  );
  const missingSelectedPolicyIds = selectedAccessPolicyIds.filter(
    (id) => !accessPolicies.data?.some((policy) => policy.id === id),
  );
  const selectionChanged =
    selectedAccessPolicyIds.length !== agent.accessPolicyIds.length ||
    selectedAccessPolicyIds.some((id) => !agent.accessPolicyIds.includes(id));
  const updateAccessPolicies = useMutation({
    mutationFn: () =>
      api.updateAgentAccessPolicies(agent.id, selectedAccessPolicyIds),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: scope.key("agent", agent.id),
        }),
        queryClient.invalidateQueries({ queryKey: scope.key("agents") }),
        queryClient.invalidateQueries({
          queryKey: scope.key("access-policies"),
        }),
      ]);
    },
  });
  useEffect(() => {
    if (!policiesOpen) setSelectedAccessPolicyIds(agent.accessPolicyIds);
  }, [agent.accessPolicyIds, policiesOpen]);

  const identityStatus = workloadIdentity.data
    ? workloadIdentityStatusMeta(
        workloadIdentity.data.status,
        workloadIdentity.data.svid?.error,
      )
    : null;

  return (
    <div
      role="tabpanel"
      aria-label="Identity & Security"
      className="space-y-5 pt-5"
    >
      {/* 1. Workload Identity (SPIFFE / SVID) */}
      <Card>
        <DetailCardHeader
          title="Workload Identity (SPIFFE / SVID)"
          badge={
            <span className="inline-flex items-center gap-2">
              <SpiffeIcon className="size-4" />
              {identityStatus ? (
                <StatusBadge
                  label={identityStatus.label}
                  tone={identityStatus.tone}
                  pulse={identityStatus.pulse ?? false}
                />
              ) : null}
            </span>
          }
          action={
            <>
              <Button type="button" variant="ghost" size="sm" asChild>
                <Link
                  to="/$projectId/workload-identity"
                  params={{ projectId }}
                >
                  <SpiffeIcon className="size-3.5" />
                  Governance
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={CARD_ACTION_BUTTON_CLASS}
                disabled={workloadIdentity.isFetching}
                onClick={() => void workloadIdentity.refetch()}
              >
                <RefreshCw
                  className={`size-3.5 ${workloadIdentity.isFetching ? "animate-spin" : ""}`}
                />
                Refresh
              </Button>
            </>
          }
        />
        <CardContent>
          {workloadIdentity.isPending ? (
            <p role="status" className="text-xs text-muted-foreground">
              Probing SPIFFE Workload Identity…
            </p>
          ) : workloadIdentity.isError ? (
            <p role="alert" className="text-xs text-destructive">
              {workloadIdentity.error.message}
            </p>
          ) : workloadIdentity.data?.enabled ? (
            <DefinitionList
              columns={2}
              items={[
                ...(workloadIdentity.data.spiffeId
                  ? [
                      {
                        label: "SPIFFE ID",
                        value: (
                          <CopyableValue value={workloadIdentity.data.spiffeId} />
                        ),
                      },
                    ]
                  : []),
                {
                  label: "Trust domain",
                  value: (
                    <span className="font-mono text-xs">
                      {workloadIdentity.data.trustDomain}
                    </span>
                  ),
                },
                ...(workloadIdentity.data.attestationSelector
                  ? [
                      {
                        label: "Attestation selector",
                        value: (
                          <CopyableValue
                            value={workloadIdentity.data.attestationSelector}
                          />
                        ),
                      },
                    ]
                  : []),
                {
                  label: "Attestation rule",
                  value: (
                    <span className="font-mono text-xs">
                      {workloadIdentity.data.attestationRule ?? "—"} · TTL{" "}
                      {workloadIdentity.data.ttl}
                    </span>
                  ),
                },
                {
                  label: "Workload API socket",
                  value: (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs">
                        {workloadIdentity.data.workloadApiSocket}
                      </span>
                      <StatusBadge
                        label={
                          workloadIdentity.data.socketMounted
                            ? "CSI Mounted"
                            : "Recreate to mount"
                        }
                        tone={
                          workloadIdentity.data.socketMounted
                            ? "success"
                            : "warning"
                        }
                      />
                    </div>
                  ),
                },
                ...(workloadIdentity.data.svid?.available
                  ? [
                      {
                        label: "X.509-SVID validity",
                        value: (
                          <span className="font-mono text-xs">
                            {workloadIdentity.data.svid.validAfter ?? "—"} →{" "}
                            {workloadIdentity.data.svid.validUntil ?? "—"}
                          </span>
                        ),
                      },
                      ...(workloadIdentity.data.svid.serialNumber
                        ? [
                            {
                              label: "Certificate serial",
                              value: (
                                <CopyableValue
                                  value={workloadIdentity.data.svid.serialNumber}
                                />
                              ),
                            },
                          ]
                        : []),
                      {
                        label: "JWT-SVID",
                        value: workloadIdentity.data.svid.jwtSupported ? (
                          <span className="font-mono text-xs">
                            Ready · aud:{" "}
                            {workloadIdentity.data.svid.jwtAudience ??
                              "tali-runtime-bridge"}
                          </span>
                        ) : (
                          "Unavailable"
                        ),
                      },
                    ]
                  : workloadIdentity.data.svid?.error
                    ? [
                        {
                          label: "Live SVID probe",
                          value: (
                            <span className="text-xs text-muted-foreground">
                              {workloadIdentity.data.svid.error}
                            </span>
                          ),
                        },
                      ]
                    : []),
              ]}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              SPIRE Workload Identity is not active in this cluster.
            </p>
          )}
        </CardContent>
      </Card>

      {/* 2. Access Policies */}
      <Card>
        <DetailCardHeader
          title="Access Policies"
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={CARD_ACTION_BUTTON_CLASS}
              disabled={!canEditPolicies}
              onClick={() => {
                setSelectedAccessPolicyIds(agent.accessPolicyIds);
                updateAccessPolicies.reset();
                setPoliciesOpen(true);
              }}
            >
              <Pencil className="size-3.5" /> Edit policies
            </Button>
          }
        />
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {currentAccessPolicies.length ? (
              currentAccessPolicies.map((policy) => (
                <Link
                  key={policy.id}
                  to="/$projectId/access-policies/$policyId"
                  params={{ projectId, policyId: policy.id }}
                  className="inline-flex min-h-9 items-center gap-2 rounded-md border bg-muted/20 px-3 text-xs font-medium transition-colors hover:bg-muted/50"
                >
                  <ShieldCheck className="size-3.5 text-link" />
                  {policy.name}
                  <Badge variant="outline">
                    {policy.status ?? "Metadata unavailable"}
                  </Badge>
                </Link>
              ))
            ) : (
              <p className="text-xs text-muted-foreground">
                No Access Policies attached.
              </p>
            )}
          </div>
          {accessPolicies.isPending ? (
            <p role="status" className="text-xs text-muted-foreground">
              Loading Access Policies…
            </p>
          ) : accessPolicies.isError ? (
            <div role="alert" className="space-y-2 text-xs text-destructive">
              <p>{accessPolicies.error.message}</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void accessPolicies.refetch()}
              >
                Try again
              </Button>
            </div>
          ) : null}
          {!canEditPolicies ? (
            <p className="text-xs text-muted-foreground">
              You do not have permission to change this Instance's Access
              Policies.
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* 3. Credentials & Managed Inference */}
      <Card>
        <DetailCardHeader title="Credentials & Managed Inference" />
        <CardContent>
          <DefinitionList
            columns={2}
            items={[
              {
                label: "Key fingerprint",
                value: <CopyableValue value={agent.modelRoutingKeyFingerprint} />,
              },
              ...(agent.costKeyAlias
                ? [
                    {
                      label: "Cost key alias",
                      value: <CopyableValue value={agent.costKeyAlias} />,
                    },
                  ]
                : []),
              ...(agent.serviceAccountId
                ? [
                    {
                      label: "Service account",
                      value: <CopyableValue value={agent.serviceAccountId} />,
                    },
                  ]
                : []),
              { label: "Inference mode", value: "Platform managed" },
              {
                label: "Inference status",
                value:
                  agent.modelRoutingStatus?.replaceAll("_", " ") ??
                  "Unavailable",
              },
              {
                label: "Data boundary",
                value:
                  complianceDomainCatalog.find(
                    (domain) =>
                      domain.id === agent.modelRoutingComplianceDomain,
                  )?.label ?? agent.modelRoutingComplianceDomain,
              },
              {
                label: "Automatic routing",
                value:
                  agent.modelRoutingCapabilities?.automaticRouting === "ENABLED"
                    ? "Enabled"
                    : "Not enabled",
              },
              {
                label: "Failover",
                value:
                  agent.modelRoutingCapabilities?.failover === "ENABLED"
                    ? "Enabled"
                    : "Not enabled",
              },
            ]}
          />
        </CardContent>
      </Card>

      {/* 4. OpenShell Policy */}
      <Card>
        <DetailCardHeader
          title="OpenShell Policy"
          badge={
            currentRuntimePolicy?.enforcement ? (
              <StatusBadge
                label={currentRuntimePolicy.enforcement}
                tone="success"
              />
            ) : null
          }
          action={
            <>
              <Button type="button" variant="ghost" size="sm" asChild>
                <Link
                  to="/$projectId/runtime-policies"
                  params={{ projectId }}
                  search={agent.policyId ? { policy: agent.policyId } : {}}
                >
                  <FileLock2 className="size-3.5" />
                  Governance
                </Link>
              </Button>
              {currentRuntimePolicy ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={CARD_ACTION_BUTTON_CLASS}
                  onClick={() => setRuntimePolicyOpen(true)}
                >
                  <Eye className="size-3.5" />
                  Inspect policy
                </Button>
              ) : null}
            </>
          }
        />
        <CardContent>
          {runtimePolicies.isPending ? (
            <p role="status" className="text-xs text-muted-foreground">
              Loading OpenShell Policy…
            </p>
          ) : runtimePolicies.isError ? (
            <p role="alert" className="text-xs text-destructive">
              {runtimePolicies.error.message}
            </p>
          ) : (
            <DefinitionList
              columns={2}
              items={[
                {
                  label: "Policy",
                  value: (
                    <span className="font-medium">
                      {currentRuntimePolicy?.name ?? agent.policyId ?? "—"}
                    </span>
                  ),
                },
                {
                  label: "Policy ID",
                  value: <CopyableValue value={agent.policyId || "—"} />,
                },
                ...(currentRuntimePolicy?.networkAccess
                  ? [
                      {
                        label: "Network access",
                        value: currentRuntimePolicy.networkAccess,
                      },
                    ]
                  : []),
                ...(currentRuntimePolicy?.source
                  ? [
                      {
                        label: "Source",
                        value: (
                          <Badge variant="outline" className="font-mono text-[11px]">
                            {currentRuntimePolicy.source}
                          </Badge>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          )}
        </CardContent>
      </Card>

      <EntitySheet
        open={runtimePolicyOpen}
        onOpenChange={setRuntimePolicyOpen}
        width="lg"
        eyebrow="OpenShell Runtime Policy"
        title={currentRuntimePolicy?.name ?? agent.policyId ?? "OpenShell Policy"}
        description={currentRuntimePolicy?.description}
      >
        {currentRuntimePolicy?.policyYaml ? (
          <RuntimePolicyViewer
            policyYaml={currentRuntimePolicy.policyYaml}
            view={runtimePolicyView}
            onViewChange={setRuntimePolicyView}
          />
        ) : (
          <p className="text-xs text-muted-foreground">
            Policy YAML is not available for this runtime policy.
          </p>
        )}
      </EntitySheet>

      <EntitySheet
        open={policiesOpen}
        onOpenChange={setPoliciesOpen}
        pending={updateAccessPolicies.isPending}
        width="md"
        eyebrow="Instance access"
        title="Edit Access Policies"
        description={`${agent.name} · ${agent.status}. Applying changes updates this Instance's MCP tool permissions immediately.`}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={updateAccessPolicies.isPending}
              onClick={() => setPoliciesOpen(false)}
            >
              {updateAccessPolicies.isSuccess ? "Done" : "Cancel"}
            </Button>
            <Button
              type="button"
              variant="edit"
              disabled={
                !canEditPolicies ||
                !selectionChanged ||
                !selectedAccessPolicyIds.length ||
                Boolean(invalidSelectedPolicyIds.length) ||
                accessPolicies.isPending ||
                accessPolicies.isError ||
                updateAccessPolicies.isPending
              }
              onClick={() => updateAccessPolicies.mutate()}
            >
              {updateAccessPolicies.isPending ? "Applying…" : "Apply policies"}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          <div className="space-y-3">
            <div className="space-y-2">
              <label
                className="text-xs font-medium"
                htmlFor="instance-access-policies"
              >
                Selected policies
              </label>
              <MultiSelectCombobox
                id="instance-access-policies"
                ariaLabel="Select Access Policies"
                value={selectedAccessPolicyIds}
                options={accessPolicyOptions}
                maxSelected={64}
                disabled={
                  accessPolicies.isPending ||
                  accessPolicies.isError ||
                  updateAccessPolicies.isPending
                }
                placeholder={
                  accessPolicies.isPending
                    ? "Loading Access Policies…"
                    : "Select one or more active policies…"
                }
                searchPlaceholder="Search Access Policies…"
                emptyMessage="No Access Policies match"
                onValueChange={(ids) => {
                  setSelectedAccessPolicyIds(ids);
                  updateAccessPolicies.reset();
                }}
              />
            </div>
          </div>
          {accessPolicies.isPending ? (
            <p role="status" className="text-xs text-muted-foreground">
              Loading Access Policies…
            </p>
          ) : accessPolicies.isError ? (
            <div
              className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive"
              role="alert"
            >
              <p>{accessPolicies.error.message}</p>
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
            <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs">
              <Link
                to="/$projectId/access-policies"
                params={{ projectId }}
                className="font-semibold underline underline-offset-4"
              >
                Create an Access Policy
              </Link>{" "}
              before changing this Instance.
            </p>
          ) : invalidSelectedPolicyIds.length ? (
            <div
              role="alert"
              className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              <p>
                A selected policy is missing or no longer active. Remove it or
                choose an active replacement.
              </p>
              {missingSelectedPolicyIds.length ? (
                <Button
                  type="button"
                  className="mt-2"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSelectedAccessPolicyIds((current) =>
                      current.filter(
                        (id) => !missingSelectedPolicyIds.includes(id),
                      ),
                    );
                    updateAccessPolicies.reset();
                  }}
                >
                  Remove unavailable references (
                  {missingSelectedPolicyIds.length})
                </Button>
              ) : null}
            </div>
          ) : !selectedAccessPolicyIds.length ? (
            <p role="alert" className="text-xs text-destructive">
              At least one active Access Policy is required.
            </p>
          ) : selectedAccessPolicyIds.length >= 64 ? (
            <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs">
              Maximum of 64 Access Policies reached. Remove one before selecting
              another.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              Only active policies are enforced. Deny overrides allow when rules
              overlap.
            </p>
          )}
          {updateAccessPolicies.error ? (
            <p role="alert" className="text-xs text-destructive">
              {updateAccessPolicies.error.message}
            </p>
          ) : null}
          {updateAccessPolicies.isSuccess ? (
            <p role="status" className="text-sm text-success">
              Access Policies updated.
            </p>
          ) : null}
        </div>
      </EntitySheet>
    </div>
  );
}
