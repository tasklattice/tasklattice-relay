import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Eye,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";

import { AccessPolicyEditorSheet } from "@/components/access/access-policy-editor-sheet";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import {
  ResourceActionTooltip,
  ResourceTable,
  ResourceTableShell,
  ResourceTimestamp,
  resourceTableBodyClass,
  resourceTableCellClass,
  resourceTableHeaderCellClass,
  resourceTableHeaderRowClass,
  resourceTableRowClass,
} from "@/components/shared/resource-table";
import { StatusBadge } from "@/components/shared/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export function AccessPolicies({ projectId }: { projectId: string }) {
  const scope = useProjectQueryScope();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const policies = useQuery({
    queryKey: scope.key("access-policies"),
    queryFn: api.listAccessPolicies,
  });

  const allPolicies = policies.data ?? [];
  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return allPolicies;
    return allPolicies.filter((policy) =>
      `${policy.name} ${policy.status} v${policy.revision}`.toLowerCase().includes(normalized),
    );
  }, [allPolicies, query]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Access Policies"
        actions={<Button variant="create" onClick={() => setCreating(true)}><Plus />Create Policy</Button>}
      />

      <ResourceTableShell
        toolbar={(
          <>
            <label className="w-full sm:w-72">
              <span className="sr-only">Search Access Policies</span>
              <InputGroup className="h-9 rounded-md">
                <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
                <InputGroupInput
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Filter by policy name…"
                />
              </InputGroup>
            </label>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
                {policies.isLoading
                  ? "Loading…"
                  : `${visible.length} of ${allPolicies.length} ${allPolicies.length === 1 ? "policy" : "policies"}`}
              </span>
              <ResourceActionTooltip label={policies.isFetching ? "Refreshing" : "Refresh"}>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-9"
                  disabled={policies.isFetching}
                  aria-label="Refresh Access Policies"
                  onClick={() => void policies.refetch()}
                >
                  {policies.isFetching ? <Spinner /> : <RefreshCw className="size-3.5" />}
                </Button>
              </ResourceActionTooltip>
            </div>
          </>
        )}
      >
        {policies.isLoading ? (
          <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Spinner />Loading Access Policies…
          </div>
        ) : policies.error ? (
          <EmptyState
            icon={ShieldCheck}
            title="Unable to load Access Policies"
            description={policies.error.message}
            action={<Button variant="outline" onClick={() => void policies.refetch()}><RefreshCw />Retry</Button>}
          />
        ) : !allPolicies.length ? (
          <EmptyState
            icon={ShieldCheck}
            title="No Access Policies yet"
            description="Create a policy from discovered MCP tools, then assign it to Agent Instances."
            action={<Button onClick={() => setCreating(true)}><Plus />Create first policy</Button>}
          />
        ) : !visible.length ? (
          <EmptyState
            icon={ShieldCheck}
            title="No matching Access Policies"
            description="Try a different search term."
          />
        ) : (
          <ResourceTable minWidthClassName="min-w-0">
            <thead>
              <tr className={resourceTableHeaderRowClass}>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "pl-4")}>Policy</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Status</th>
                <th scope="col" className={resourceTableHeaderCellClass}>MCP Servers</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Version</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Updated</th>
                <th scope="col" className="w-10 px-2.5 py-2.5 text-right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className={resourceTableBodyClass}>
              {visible.map((policy) => (
                <tr key={policy.id} className={resourceTableRowClass}>
                  <td className="px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="grid size-8 shrink-0 place-items-center rounded-md border bg-muted/35 text-muted-foreground">
                        <ShieldCheck className="size-4" />
                      </span>
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          to="/$projectId/access-policies/$policyId"
                          params={{ projectId, policyId: policy.id }}
                          className="truncate font-medium text-link hover:underline"
                        >
                          {policy.name}
                        </Link>
                        {policy.lastReconciliationError ? (
                          <Badge
                            variant="outline"
                            className="border-destructive-border bg-destructive-surface text-destructive"
                          >
                            Sync failed
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className={cn(resourceTableCellClass, "whitespace-nowrap")}>
                    <StatusBadge
                      label={policy.status === "ACTIVE" ? "Active" : "Inactive"}
                      tone={policy.status === "ACTIVE" ? "success" : "neutral"}
                    />
                  </td>
                  <td className={cn(resourceTableCellClass, "text-xs font-medium tabular-nums text-foreground")}>
                    {policy.serverRules.length}
                  </td>
                  <td className={cn(resourceTableCellClass, "font-mono text-xs tabular-nums text-muted-foreground")}>
                    v{policy.revision}
                  </td>
                  <td className={resourceTableCellClass}>
                    <ResourceTimestamp value={policy.updatedAt} />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <ResourceActionTooltip label="View policy details">
                      <Button asChild variant="outline" size="icon" className="size-8">
                        <Link
                          to="/$projectId/access-policies/$policyId"
                          params={{ projectId, policyId: policy.id }}
                          aria-label={`View ${policy.name} policy details`}
                        >
                          <Eye className="size-4" />
                        </Link>
                      </Button>
                    </ResourceActionTooltip>
                  </td>
                </tr>
              ))}
            </tbody>
          </ResourceTable>
        )}
      </ResourceTableShell>

      <AccessPolicyEditorSheet open={creating} onOpenChange={setCreating} />
    </div>
  );
}
