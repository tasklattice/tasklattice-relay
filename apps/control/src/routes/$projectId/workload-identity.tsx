import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  Check,
  Copy,
  Eye,
  Fingerprint,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import {
  CopyableValue,
  DefinitionList,
  DetailCardHeader,
} from "@/components/instances/instance-detail-shared";
import { EmptyState } from "@/components/shared/empty-state";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import { SpiffeIcon } from "@/components/shared/spiffe-icon";
import {
  ResourceTable,
  ResourceTableShell,
  resourceTableBodyClass,
  resourceTableCellClass,
  resourceTableHeaderCellClass,
  resourceTableHeaderRowClass,
  resourceTableRowClass,
} from "@/components/shared/resource-table";
import { StatusBadge } from "@/components/shared/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";

const workloadIdentitySearchSchema = z.object({
  tab: z.enum(["identities", "rules", "trust"]).optional(),
  rule: z.string().optional(),
});

export const Route = createFileRoute("/$projectId/workload-identity")({
  validateSearch: workloadIdentitySearchSchema,
  component: WorkloadIdentityPage,
});

type IdentityStatusFilter = "ALL" | "ISSUED" | "REGISTERED" | "UNAVAILABLE";

function identityStatusBadge(
  status: "ISSUED" | "REGISTERED" | "PENDING" | "UNAVAILABLE",
) {
  switch (status) {
    case "ISSUED":
      return <StatusBadge label="SVID Issued" tone="success" />;
    case "REGISTERED":
      return <StatusBadge label="CSI Pending" tone="warning" />;
    case "PENDING":
      return <StatusBadge label="Pending" tone="info" pulse />;
    default:
      return <StatusBadge label="Unavailable" tone="danger" />;
  }
}

function WorkloadIdentityPage() {
  const projectId = useCurrentProjectId();
  const searchParams = Route.useSearch();
  const navigate = useNavigate();
  const scope = useProjectQueryScope();

  const activeTab = searchParams.tab ?? "identities";
  const selectedRuleName = searchParams.rule ?? "";

  const [identitySearch, setIdentitySearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<IdentityStatusFilter>("ALL");
  const [bundleCopied, setBundleCopied] = useState(false);

  const query = useQuery({
    queryKey: scope.key("workload-identity"),
    queryFn: api.getProjectWorkloadIdentity,
    refetchInterval: 30_000,
  });

  const data = query.data;
  const allIdentities = data?.identities ?? [];
  const allRules = data?.attestationRules ?? [];

  const issuedCount = allIdentities.filter((item) => item.status === "ISSUED").length;
  const csiPendingCount = allIdentities.filter((item) => item.status === "REGISTERED").length;

  const filteredIdentities = useMemo(() => {
    const normalized = identitySearch.trim().toLowerCase();
    return allIdentities.filter((item) => {
      if (statusFilter !== "ALL") {
        if (statusFilter === "UNAVAILABLE") {
          if (item.status !== "UNAVAILABLE" && item.status !== "PENDING") return false;
        } else if (item.status !== statusFilter) {
          return false;
        }
      }
      if (!normalized) return true;
      return `${item.instanceName} ${item.instanceId} ${item.spiffeId ?? ""} ${item.attestationSelector ?? ""}`
        .toLowerCase()
        .includes(normalized);
    });
  }, [allIdentities, identitySearch, statusFilter]);

  const selectedRule = allRules.find((rule) => rule.name === selectedRuleName);

  const setTab = (nextTab: "identities" | "rules" | "trust") => {
    void navigate({
      to: "/$projectId/workload-identity",
      params: { projectId },
      search: { tab: nextTab },
    });
  };

  const openRuleDrawer = (ruleName: string) => {
    void navigate({
      to: "/$projectId/workload-identity",
      params: { projectId },
      search: { tab: "rules", rule: ruleName },
    });
  };

  const closeRuleDrawer = () => {
    void navigate({
      to: "/$projectId/workload-identity",
      params: { projectId },
      search: { tab: "rules" },
    });
  };

  const copyTrustBundle = async () => {
    if (!data?.trustBundlePem) return;
    try {
      await navigator.clipboard.writeText(data.trustBundlePem);
      setBundleCopied(true);
      window.setTimeout(() => setBundleCopied(false), 1800);
    } catch {
      setBundleCopied(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Workload Identity"
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw
              className={`size-3.5 ${query.isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        }
      />

      {query.isPending ? (
        <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
          <Spinner className="size-4" />
          Loading SPIFFE / SPIRE status…
        </div>
      ) : query.isError ? (
        <Card>
          <CardContent className="flex items-center justify-between gap-4 py-6">
            <p className="text-sm text-destructive">{query.error.message}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void query.refetch()}
            >
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : data ? (
        <>
          {/* Compact Trust Domain context bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <SpiffeIcon className="size-4" />
                <span className="font-mono text-xs font-semibold">
                  spiffe://{data.trustDomain}
                </span>
              </div>
              <span className="h-4 w-px bg-border" aria-hidden />
              <StatusBadge
                label={data.enabled ? "SPIRE Active" : "SPIRE Unavailable"}
                tone={data.enabled ? "success" : "danger"}
              />
              <span className="h-4 w-px bg-border" aria-hidden />
              <span className="text-xs text-muted-foreground tabular-nums">
                <strong className="font-semibold text-foreground">{issuedCount}</strong>
                {" / "}
                {allIdentities.length} SVID Issued
                {csiPendingCount > 0 ? ` · ${csiPendingCount} CSI Pending` : ""}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <StatusBadge
                label="csi.spiffe.io"
                tone={data.csiDriverRegistered ? "success" : "danger"}
              />
              <StatusBadge
                label="Webhook"
                tone={data.podInjectorReady ? "success" : "danger"}
              />
            </div>
          </div>

          <Tabs
            value={activeTab}
            onValueChange={(value) =>
              setTab(value as "identities" | "rules" | "trust")
            }
          >
            <TabsList
              variant="line"
              className="w-full justify-start overflow-x-auto"
            >
              <TabsTrigger value="identities">
                Agent Identities
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {allIdentities.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="rules">
                Issuance Rules
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {allRules.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="trust">Trust &amp; Infrastructure</TabsTrigger>
            </TabsList>

            {/* Tab 1: Agent Identities */}
            <TabsContent value="identities" className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <InputGroup className="w-full max-w-sm">
                  <InputGroupAddon>
                    <Search className="size-3.5 text-muted-foreground" />
                  </InputGroupAddon>
                  <InputGroupInput
                    aria-label="Filter Agent identities"
                    placeholder="Filter by Agent name, SPIFFE ID, or Pod UID…"
                    value={identitySearch}
                    onChange={(event) => setIdentitySearch(event.target.value)}
                  />
                </InputGroup>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: "ALL", label: "All" },
                      { key: "ISSUED", label: "SVID Issued" },
                      { key: "REGISTERED", label: "CSI Pending" },
                      { key: "UNAVAILABLE", label: "Pending / Error" },
                    ] as const
                  ).map((option) => (
                    <Button
                      key={option.key}
                      type="button"
                      size="xs"
                      variant={statusFilter === option.key ? "secondary" : "ghost"}
                      onClick={() => setStatusFilter(option.key)}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>
              </div>

              {filteredIdentities.length === 0 ? (
                <EmptyState
                  icon={Fingerprint}
                  title={
                    allIdentities.length === 0
                      ? "No Agents in this Project"
                      : "No matching Agent identities"
                  }
                  description={
                    allIdentities.length === 0
                      ? "Create an Agent Instance to issue a SPIFFE Workload Identity automatically."
                      : "Adjust your search query or status filter."
                  }
                />
              ) : (
                <ResourceTableShell>
                  <ResourceTable>
                    <thead>
                      <tr className={resourceTableHeaderRowClass}>
                        <th className={resourceTableHeaderCellClass}>Agent</th>
                        <th className={resourceTableHeaderCellClass}>SPIFFE ID</th>
                        <th className={resourceTableHeaderCellClass}>Attestation</th>
                        <th className={resourceTableHeaderCellClass}>CSI Socket</th>
                        <th className={resourceTableHeaderCellClass}>TTL</th>
                        <th className={resourceTableHeaderCellClass}>Status</th>
                      </tr>
                    </thead>
                    <tbody className={resourceTableBodyClass}>
                      {filteredIdentities.map((item) => (
                        <tr key={item.instanceId} className={resourceTableRowClass}>
                          <td className={resourceTableCellClass}>
                            <Link
                              to="/$projectId/instances/$instanceId"
                              params={{ projectId, instanceId: item.instanceId }}
                              search={{ tab: "identity" }}
                              className="font-medium text-link hover:underline"
                            >
                              {item.instanceName}
                            </Link>
                            <div className="font-mono text-[11px] text-muted-foreground">
                              {item.instanceId}
                            </div>
                          </td>
                          <td className={resourceTableCellClass}>
                            {item.spiffeId ? (
                              <CopyableValue value={item.spiffeId} />
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className={resourceTableCellClass}>
                            <span className="font-mono text-xs text-muted-foreground">
                              {item.attestationSelector ?? "—"}
                            </span>
                          </td>
                          <td className={resourceTableCellClass}>
                            <StatusBadge
                              label={item.socketMounted ? "Mounted" : "Recreate pod"}
                              tone={item.socketMounted ? "success" : "warning"}
                            />
                          </td>
                          <td className={resourceTableCellClass}>
                            <span className="font-mono text-xs">{item.ttl}</span>
                          </td>
                          <td className={resourceTableCellClass}>
                            {identityStatusBadge(item.status)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </ResourceTable>
                </ResourceTableShell>
              )}
            </TabsContent>

            {/* Tab 2: Issuance Rules (ClusterSPIFFEID) */}
            <TabsContent value="rules" className="mt-5 space-y-4">
              {allRules.length === 0 ? (
                <EmptyState
                  icon={ShieldCheck}
                  title="No ClusterSPIFFEID rules found"
                  description="Deploy ClusterSPIFFEID CRDs in the cluster to define automatic SPIFFE ID issuance."
                />
              ) : (
                <ResourceTableShell>
                  <ResourceTable>
                    <thead>
                      <tr className={resourceTableHeaderRowClass}>
                        <th className={resourceTableHeaderCellClass}>Rule</th>
                        <th className={resourceTableHeaderCellClass}>Pod Selector</th>
                        <th className={resourceTableHeaderCellClass}>SPIFFE ID Template</th>
                        <th className={resourceTableHeaderCellClass}>TTL</th>
                        <th className={resourceTableHeaderCellClass}>Matched Pods</th>
                        <th className={resourceTableHeaderCellClass}>Actions</th>
                      </tr>
                    </thead>
                    <tbody className={resourceTableBodyClass}>
                      {allRules.map((rule) => (
                        <tr key={rule.name} className={resourceTableRowClass}>
                          <td className={resourceTableCellClass}>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openRuleDrawer(rule.name)}
                                className="font-mono text-xs font-semibold text-link hover:underline"
                              >
                                {rule.name}
                              </button>
                              {rule.fallback ? (
                                <Badge variant="secondary" className="text-[10px]">
                                  Fallback
                                </Badge>
                              ) : null}
                            </div>
                            {rule.hint ? (
                              <div className="font-mono text-[11px] text-muted-foreground">
                                hint: {rule.hint}
                              </div>
                            ) : null}
                          </td>
                          <td className={resourceTableCellClass}>
                            <span className="font-mono text-xs text-muted-foreground">
                              {rule.selectorSummary}
                            </span>
                          </td>
                          <td className={resourceTableCellClass}>
                            <code className="block max-w-md truncate font-mono text-[11px]">
                              {rule.template}
                            </code>
                          </td>
                          <td className={resourceTableCellClass}>
                            <span className="font-mono text-xs">{rule.ttl}</span>
                          </td>
                          <td className={resourceTableCellClass}>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs tabular-nums">
                                {rule.podsSelected}
                              </span>
                              {rule.entryFailures > 0 ? (
                                <StatusBadge
                                  label={`${rule.entryFailures} failed`}
                                  tone="danger"
                                />
                              ) : null}
                            </div>
                          </td>
                          <td className={resourceTableCellClass}>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => openRuleDrawer(rule.name)}
                            >
                              <Eye className="size-3" />
                              Inspect
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </ResourceTable>
                </ResourceTableShell>
              )}
            </TabsContent>

            {/* Tab 3: Trust & Infrastructure */}
            <TabsContent value="trust" className="mt-5 space-y-5">
              <div className="grid gap-5 lg:grid-cols-2">
                <Card>
                  <DetailCardHeader
                    title="Trust Domain & Bundle"
                    badge={
                      <StatusBadge
                        label={data.enabled ? "Active" : "Unavailable"}
                        tone={data.enabled ? "success" : "danger"}
                      />
                    }
                    action={
                      data.trustBundlePem ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void copyTrustBundle()}
                        >
                          {bundleCopied ? (
                            <Check className="size-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="size-3.5" />
                          )}
                          {bundleCopied ? "Copied CA PEM" : "Copy CA Bundle"}
                        </Button>
                      ) : null
                    }
                  />
                  <CardContent className="space-y-4">
                    <DefinitionList
                      items={[
                        {
                          label: "Trust domain",
                          value: (
                            <CopyableValue value={`spiffe://${data.trustDomain}`} />
                          ),
                        },
                        {
                          label: "JWT-SVID issuer",
                          value: (
                            <CopyableValue
                              value={
                                data.jwtIssuer ??
                                `https://oidc-discovery.${data.trustDomain}`
                              }
                            />
                          ),
                        },
                        {
                          label: "SPIRE namespace",
                          value: (
                            <span className="font-mono text-xs">
                              {data.spireNamespace}
                            </span>
                          ),
                        },
                        {
                          label: "CSI driver",
                          value: (
                            <StatusBadge
                              label={
                                data.csiDriverRegistered
                                  ? "csi.spiffe.io registered"
                                  : "Not registered"
                              }
                              tone={data.csiDriverRegistered ? "success" : "danger"}
                            />
                          ),
                        },
                      ]}
                    />
                    {data.trustBundlePem ? (
                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-muted-foreground">
                          Root CA Trust Bundle (X.509 PEM)
                        </p>
                        <pre className="max-h-40 overflow-auto rounded-md border bg-muted/25 p-3 font-mono text-[11px] leading-4 text-muted-foreground">
                          {data.trustBundlePem}
                        </pre>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>

                <Card>
                  <DetailCardHeader title="SPIRE Runtime Components" />
                  <CardContent className="divide-y py-1">
                    {data.components.map((component) => (
                      <div
                        key={component.name}
                        className="flex items-center justify-between gap-3 py-3"
                      >
                        <div className="flex items-center gap-2.5">
                          <KeyRound className="size-4 text-muted-foreground" />
                          <div>
                            <div className="text-xs font-semibold">
                              {component.name}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {component.role}
                            </div>
                          </div>
                        </div>
                        <StatusBadge
                          label={`${component.readyCount}/${component.totalCount} Ready`}
                          tone={component.ready ? "success" : "danger"}
                        />
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>
          </Tabs>

          <EntitySheet
            open={Boolean(selectedRule)}
            onOpenChange={(open) => {
              if (!open) closeRuleDrawer();
            }}
            width="md"
            eyebrow="ClusterSPIFFEID"
            title={selectedRule?.name ?? "Issuance Rule"}
            description={selectedRule?.selectorSummary}
          >
            {selectedRule ? (
              <div className="space-y-4">
                <EntityDetailList
                  items={[
                    { label: "Rule name", value: selectedRule.name },
                    { label: "SPIRE class", value: selectedRule.className || "—" },
                    { label: "Hint", value: selectedRule.hint || "—" },
                    { label: "Default TTL", value: selectedRule.ttl },
                    {
                      label: "Fallback rule",
                      value: selectedRule.fallback ? "Yes" : "No",
                    },
                    {
                      label: "Matched pods",
                      value: `${selectedRule.podsSelected} selected · ${selectedRule.entriesToSet} entries · ${selectedRule.entryFailures} failures`,
                    },
                  ]}
                />
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    SPIFFE ID Template
                  </p>
                  <pre className="overflow-x-auto rounded-md border bg-muted/25 p-3 font-mono text-xs">
                    {selectedRule.template}
                  </pre>
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-muted-foreground">
                    Pod Selector
                  </p>
                  <pre className="overflow-x-auto rounded-md border bg-muted/25 p-3 font-mono text-xs">
                    {selectedRule.selectorSummary}
                  </pre>
                </div>
              </div>
            ) : null}
          </EntitySheet>
        </>
      ) : null}
    </div>
  );
}
