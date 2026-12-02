import { useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import type { SandboxPolicy } from "@tali/contracts";
import {
  AlertTriangle,
  Eye,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { RuntimePolicyEditorDrawer } from "@/components/runtime-policies/runtime-policy-editor-drawer";
import { RuntimePolicyViewer } from "@/components/runtime-policies/runtime-policy-viewer";
import { DeleteEntitySheet } from "@/components/shared/delete-entity-sheet";
import { EmptyState } from "@/components/shared/empty-state";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import {
  ResourceActionTooltip,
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
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/lib/api";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/$projectId/runtime-policies")({
  validateSearch: z.object({
    policy: z.string().optional(),
    view: z.enum(["visual", "yaml"]).optional(),
  }),
  component: PolicyPage,
});

function PolicyPage() {
  const projectId = useCurrentProjectId();
  const searchParams = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const scope = useProjectQueryScope();
  const selectedId = searchParams.policy ?? "";
  const detailOpen = Boolean(selectedId);
  const policyView = searchParams.view ?? "visual";
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [editor, setEditor] = useState<{ open: boolean; policy?: SandboxPolicy }>({ open: false });
  const catalog = useQuery({ queryKey: scope.key("runtime-policies"), queryFn: api.listRuntimePolicies });
  const [search, setSearch] = useState("");
  const allPolicies = catalog.data?.policies ?? [];
  const visible = useMemo(() => {
    const normalized = search.trim().toLowerCase();
    if (!normalized) return allPolicies;
    return allPolicies.filter((policy) =>
      `${policy.name} ${policy.description} ${policy.source} ${policy.networkAccess}`
        .toLowerCase()
        .includes(normalized),
    );
  }, [allPolicies, search]);
  const selected = allPolicies.find((policy) => policy.id === selectedId);
  const closeDetails = () => {
    void navigate({
      to: "/$projectId/runtime-policies",
      params: { projectId },
      search: {},
    });
  };
  const remove = useMutation({
    mutationFn: api.deleteRuntimePolicy,
    onSuccess: async () => {
      setDeleteOpen(false);
      closeDetails();
      await queryClient.invalidateQueries({ queryKey: scope.key("runtime-policies") });
    },
  });

  const openDetails = (policyId: string) => {
    remove.reset();
    void navigate({
      to: "/$projectId/runtime-policies",
      params: { projectId },
      search: { policy: policyId },
    });
  };
  const setPolicyView = (view: "visual" | "yaml") => {
    if (!selectedId) return;
    void navigate({
      to: "/$projectId/runtime-policies",
      params: { projectId },
      search: {
        policy: selectedId,
        ...(view === "yaml" ? { view } : {}),
      },
      replace: true,
    });
  };
  const deleteSelected = () => {
    if (!selected || selected.immutable) return;
    remove.reset();
    setDeleteOpen(true);
  };
  const openCreate = () => {
    closeDetails();
    setEditor({ open: true });
  };
  const openEdit = () => {
    if (!selected || selected.immutable) return;
    closeDetails();
    setEditor({ open: true, policy: selected });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Runtime Policies"
        actions={<Button variant="create" onClick={openCreate}><Plus />Create Policy</Button>}
      />

      <ResourceTableShell
        toolbar={(
          <>
            <label className="w-full sm:w-72">
              <span className="sr-only">Search Runtime Policies</span>
              <InputGroup className="h-9 rounded-md">
                <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
                <InputGroupInput
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter by policy name or source…"
                />
              </InputGroup>
            </label>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
                {catalog.isPending
                  ? "Loading…"
                  : `${visible.length} of ${allPolicies.length} ${allPolicies.length === 1 ? "policy" : "policies"}`}
              </span>
              <ResourceActionTooltip label={catalog.isFetching ? "Refreshing" : "Refresh"}>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-9"
                  disabled={catalog.isFetching}
                  aria-label="Refresh Runtime Policies"
                  onClick={() => void catalog.refetch()}
                >
                  {catalog.isFetching ? <Spinner /> : <RefreshCw className="size-3.5" />}
                </Button>
              </ResourceActionTooltip>
            </div>
          </>
        )}
      >
        {catalog.isPending ? (
          <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Spinner />Loading Runtime Policies…
          </div>
        ) : catalog.error ? (
          <EmptyState
            icon={ShieldCheck}
            title="Unable to load Runtime Policies"
            description={catalog.error.message}
            action={<Button variant="outline" onClick={() => void catalog.refetch()}><RefreshCw />Retry</Button>}
          />
        ) : !allPolicies.length ? (
          <EmptyState
            icon={ShieldCheck}
            title="No Runtime Policies available"
            description="Create a Runtime Policy to define Sandbox boundaries for Agent Instances."
            action={<Button onClick={openCreate}><Plus />Create Policy</Button>}
          />
        ) : !visible.length ? (
          <EmptyState
            icon={ShieldCheck}
            title="No matching Runtime Policies"
            description="Try a different search term."
          />
        ) : (
          <ResourceTable minWidthClassName="min-w-0">
            <thead>
              <tr className={resourceTableHeaderRowClass}>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "pl-4")}>Policy</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Source</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Network</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Enforcement</th>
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
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            onClick={() => openDetails(policy.id)}
                            className="truncate text-left font-medium text-link hover:underline focus-visible:outline-2"
                          >
                            {policy.name}
                          </button>
                          {policy.id === catalog.data.defaultPolicyId ? (
                            <Badge variant="secondary">Default</Badge>
                          ) : null}
                        </div>
                        {policy.description ? (
                          <span className="block max-w-xl truncate text-xs text-muted-foreground">
                            {policy.description}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className={cn(resourceTableCellClass, "whitespace-nowrap text-xs text-muted-foreground")}>
                    {policy.source === "BUILT_IN" ? "Built-in" : "Custom"}
                  </td>
                  <td className={cn(resourceTableCellClass, "whitespace-nowrap text-xs text-foreground")}>
                    {policy.networkAccess}
                  </td>
                  <td className={cn(resourceTableCellClass, "whitespace-nowrap")}>
                    <StatusBadge label={policy.enforcement} tone="success" />
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <ResourceActionTooltip label="View policy details">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-8"
                        aria-haspopup="dialog"
                        aria-label={`View ${policy.name} policy details`}
                        onClick={() => openDetails(policy.id)}
                      >
                        <Eye className="size-4" />
                      </Button>
                    </ResourceActionTooltip>
                  </td>
                </tr>
              ))}
            </tbody>
          </ResourceTable>
        )}
      </ResourceTableShell>

      <EntitySheet
        open={detailOpen && Boolean(selected) && !deleteOpen}
        onOpenChange={(open) => {
          if (!open) closeDetails();
        }}
        eyebrow="Runtime Policy"
        title={selected?.name ?? "Policy details"}
        description={selected?.description ?? "Review this OpenShell runtime boundary."}
        width="xl"
        footer={selected?.immutable ? (
          <Button variant="outline" onClick={closeDetails}>Close</Button>
        ) : (
          <>
            <Button variant="destructive" disabled={remove.isPending} onClick={deleteSelected}>
              <Trash2 />{remove.isPending ? "Deleting…" : "Delete Policy"}
            </Button>
            <Button variant="edit" onClick={openEdit}><Pencil />Edit Policy</Button>
          </>
        )}
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge label={selected.enforcement} tone="success" />
                {selected.id === catalog.data?.defaultPolicyId ? <Badge variant="secondary">Default</Badge> : null}
                <Badge variant="outline">{selected.source === "BUILT_IN" ? "Built-in" : "Custom"}</Badge>
              </div>
              <span className="font-mono text-xs text-muted-foreground">{selected.id}</span>
            </div>

            <EntityDetailList items={[
              { label: "Enforcement", value: selected.enforcement },
              { label: "Network access", value: selected.networkAccess },
              { label: "Source", value: selected.source === "BUILT_IN" ? "Deployment ConfigMap" : "Project managed" },
              { label: "Editable", value: selected.immutable ? "No" : "Yes" },
            ]} />

            {selected.immutable ? (
              <p className="flex items-start gap-3 border-l-2 border-primary bg-primary/5 px-4 py-3 text-xs leading-5">
                <LockKeyhole className="mt-0.5 size-4 shrink-0" />
                Managed by the deployment ConfigMap. Built-in policies cannot be edited or deleted in the console.
              </p>
            ) : null}

            <RuntimePolicyViewer
              policyYaml={selected.policyYaml}
              view={policyView}
              onViewChange={setPolicyView}
            />

            {selected.id === catalog.data?.defaultPolicyId ? (
              <p className="flex items-start gap-3 border-l-2 border-amber-500 bg-amber-500/5 px-4 py-3 text-xs leading-5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                The default policy permits shell and file operations in Sandbox-owned writable paths. OpenShell still rejects root execution and wildcard network egress.
              </p>
            ) : null}
            {remove.error ? <p role="alert" className="border-l-2 border-destructive bg-destructive/5 p-3 text-sm text-destructive">{remove.error.message}</p> : null}
          </div>
        ) : null}
      </EntitySheet>

      {selected && !selected.immutable ? (
        <DeleteEntitySheet
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title="Delete Runtime Policy"
          description={<>Delete the custom Policy <strong>{selected.name}</strong>.</>}
          entityName={selected.name}
          confirmLabel="Delete Policy"
          deleting={remove.isPending}
          onConfirm={() => remove.mutate(selected.id)}
          {...(remove.error instanceof Error ? { error: remove.error.message } : {})}
          impactDescription="Existing Sandbox resources are not restarted or changed."
        />
      ) : null}

      <RuntimePolicyEditorDrawer
        open={editor.open}
        onOpenChange={(open) => setEditor((current) => ({ ...current, open }))}
        policy={editor.policy}
        templatePolicyYaml={catalog.data?.templatePolicyYaml ?? ""}
        onSaved={(policy) => openDetails(policy.id)}
      />
    </div>
  );
}
