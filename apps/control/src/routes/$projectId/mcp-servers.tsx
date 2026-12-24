import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { ListToolbar } from "@/components/layout/list-toolbar";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import {
  K8S_DNS_LABEL_MAX_LENGTH,
  createMcpServerDefinitionSchema,
  normalizeK8sResourceName,
  type CreateMcpServerDefinitionInput,
  type McpRegistryServer,
  type McpServerDefinition,
  type SelfHostedMcpPresetDefinition,
} from "@tali/contracts";
import {
  Activity,
  Braces,
  Check,
  ChevronRight,
  CircleGauge,
  Container,
  Copy,
  LockKeyhole,
  Pencil,
  Plus,
  ServerCog,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { McpTemplateCatalog } from "@/features/mcp/mcp-template-catalog";
import { McpBrandIcon, resolveMcpServerBrand } from "@/features/mcp/mcp-brand-icon";
import { McpToolList } from "@/features/mcp/mcp-tool-list";
import {
  SelfHostedMcpRuntimePanel,
  type SelfHostedMcpTab,
} from "@/features/mcp/self-hosted-mcp-runtime-panel";
import { EntityDetailList, EntitySheet } from "@/components/shared/entity-sheet";
import { DeleteEntitySheet } from "@/components/shared/delete-entity-sheet";
import { formatEnumStatusLabel } from "@/components/shared/catalog-primitives";
import { StatusDot } from "@/components/shared/status-dot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";

export const Route = createFileRoute("/$projectId/mcp-servers")({
  validateSearch: z.object({
    register: z.boolean().optional(),
    category: z.string().optional(),
    server: z.string().optional(),
    tab: z.enum(["workload", "logs", "tools"]).optional(),
  }),
  component: McpServers,
});

const emptyDraft: CreateMcpServerDefinitionInput = {
  hostingMode: "external",
  name: "",
  alias: "",
  description: "",
  category: "Custom",
  transport: "http",
  endpoint: "",
  args: [],
  environment: [],
  authType: "none",
  authReference: "",
  accessGroups: [],
  allowedTools: [],
  readOnlyTools: [],
  extraHeaders: [],
  staticHeaders: [],
  internalNetworkOnly: false,
};

function draftFromSelfHostedPreset(preset: SelfHostedMcpPresetDefinition): CreateMcpServerDefinitionInput {
  return {
    ...emptyDraft,
    hostingMode: "self_hosted",
    name: preset.defaultServerName,
    alias: preset.defaultAlias,
    description: preset.description,
    category: "Technical",
    ...(preset.repositoryUrl ? { sourceUrl: preset.repositoryUrl } : {}),
    transport: "http",
    endpoint: undefined,
    authType: preset.defaultAuthType,
    internalNetworkOnly: true,
    selfHosted: {
      presetId: preset.id,
      image: preset.defaultImage,
      port: preset.defaultPort,
      mcpPath: preset.defaultMcpPath,
      readOnly: preset.defaultReadOnly,
      config: {},
      secretRefs: {},
      phase: "PROVISIONING",
      desiredReplicas: 1,
      readyReplicas: 0,
    },
  };
}

function editableServer(server: McpServerDefinition): CreateMcpServerDefinitionInput {
  const {
    id: _id,
    litellmServerId: _litellmServerId,
    status: _status,
    tools: _tools,
    lastDiscoveryAttemptAt: _lastDiscoveryAttemptAt,
    lastDiscoveredAt: _lastDiscoveredAt,
    lastDiscoveryError: _lastDiscoveryError,
    ...input
  } = server;
  return input;
}

function draftFromRegistryServer(entry: McpRegistryServer): CreateMcpServerDefinitionInput {
  const relayMeta = (entry._meta as Record<string, unknown> | undefined)?.["io.tasklattice/relay"] as
    | {
        category?: string;
        defaultAuthType?: CreateMcpServerDefinitionInput["authType"];
        alias?: string;
        internalNetworkOnly?: boolean;
      }
    | undefined;
  const remote = entry.remotes?.[0];
  const pkg = entry.packages?.[0];
  const aliasSource = entry.name.split("/").pop() ?? entry.name;
  const alias = (relayMeta?.alias ?? aliasSource).replace(/[^a-zA-Z0-9_]/g, "_");
  const base: CreateMcpServerDefinitionInput = {
    ...emptyDraft,
    templateId: entry.name,
    name: normalizeK8sResourceName(entry.title?.trim() || entry.name),
    alias,
    description: entry.description,
    category: relayMeta?.category?.trim() || "Registry",
    sourceUrl: entry.repository?.url ?? entry.websiteUrl,
    internalNetworkOnly: Boolean(relayMeta?.internalNetworkOnly),
  };

  if (remote) {
    const requiresAuth = (remote.headers ?? []).some(
      (header) => header.isSecret || header.name.toLowerCase() === "authorization",
    );
    const authType = relayMeta?.defaultAuthType ?? (requiresAuth ? "bearer_token" : "none");
    return {
      ...base,
      transport: remote.type === "sse" ? "sse" : "http",
      endpoint: remote.url,
      authType,
      ...(authType === "oauth2" ? { oauth: { flow: "authorization_code" as const } } : {}),
    };
  }

  if (pkg && pkg.transport.type === "stdio") {
    const explicitArgs = (pkg.packageArguments ?? []).flatMap((arg) =>
      arg.type === "named" && arg.name
        ? (arg.value !== undefined ? [arg.name, arg.value] : [arg.name])
        : (arg.value !== undefined ? [arg.value] : []),
    );
    const command = pkg.runtimeHint || (pkg.registryType === "npm" ? "npx" : "uvx");
    const args = explicitArgs.length > 0
      ? explicitArgs
      : command === "npx"
        ? ["-y", pkg.identifier]
        : [pkg.identifier];
    return {
      ...base,
      transport: "stdio",
      command,
      args,
      authType: relayMeta?.defaultAuthType ?? "none",
    };
  }

  return base;
}

function McpServers() {
  const { formatDateTime: formatPlatformDateTime } = usePlatformFormatting();
  const projectId = useCurrentProjectId();
  const searchParams = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const scope = useProjectQueryScope();
  const catalog = useQuery({ queryKey: scope.key("resource-catalog"), queryFn: api.getResourceCatalog });
  const items = catalog.data?.mcpServers ?? [];
  const [search, setSearch] = useState("");
  const visible = items.filter((item) => `${item.name} ${item.category} ${item.endpoint ?? item.command ?? ""}`.toLowerCase().includes(search.trim().toLowerCase()));
  const registryServers = catalog.data?.mcpRegistryServers ?? [];
  const [copiedRegistryUrl, setCopiedRegistryUrl] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const catalogOpen = Boolean(searchParams.register);
  const setSelectedServerInUrl = (serverId?: string, tab?: SelfHostedMcpTab) => {
    void navigate({
      to: "/$projectId/mcp-servers",
      params: { projectId },
      search: serverId ? { server: serverId, ...(tab && tab !== "workload" ? { tab } : {}) } : {},
    });
  };
  const setCatalogOpen = (open: boolean) => {
    void navigate({
      to: "/$projectId/mcp-servers",
      params: { projectId },
      search: open ? { register: true } : {},
    });
  };
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CreateMcpServerDefinitionInput>(emptyDraft);
  const [secretInputs, setSecretInputs] = useState<Record<string, string>>({});
  const isSelfHostedDraft = draft.hostingMode === "self_hosted" && Boolean(draft.selfHosted);
  const stdioAllowed = registryServers.some(({ server }) =>
    server.name === draft.templateId
    && (server.packages ?? []).some((pkg) => pkg.transport.type === "stdio"));
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const selected = searchParams.server
    ? items.find((item) => item.id === searchParams.server || item.name === searchParams.server)
    : undefined;
  const detailOpen = Boolean(selected) && !deleteOpen && !formOpen && !catalogOpen;

  const saveServer = useMutation({
    mutationFn: ({ id, input }: { id?: string; input: CreateMcpServerDefinitionInput }) =>
      id ? api.updateMcpServer(id, input) : api.createMcpServer(input),
    onSuccess: async (server) => {
      setFormOpen(false);
      setFormError("");
      setSecretInputs({});
      setSelectedServerInUrl(server.id);
      if (server.hostingMode === "self_hosted") {
        setNotice("Self-hosted MCP deployment queued in this Project namespace. Tools will populate automatically once the Pod is ready.");
      } else {
        setNotice(server.status === "HEALTHY"
          ? `Registration completed. ${server.tools.length} tools were discovered.`
          : `Configuration saved, but discovery needs attention: ${server.lastDiscoveryError ?? server.status}.`);
      }
      await queryClient.invalidateQueries({ queryKey: scope.key("resource-catalog") });
    },
  });
  const checkServer = useMutation({
    mutationFn: (server: McpServerDefinition) => api.discoverMcpServer(server.id),
    onSuccess: async (server) => {
      setNotice(server.status === "HEALTHY"
        ? `LiteLLM discovery completed. ${server.tools.length} tools are ready for Access Policies.`
        : `Discovery failed: ${server.lastDiscoveryError ?? server.status}.`);
      await queryClient.invalidateQueries({ queryKey: scope.key("resource-catalog") });
    },
  });
  const deleteServer = useMutation({
    mutationFn: (id: string) => api.deleteResource("mcp-servers", id),
    onSuccess: async () => {
      setDeleteOpen(false);
      setSelectedServerInUrl(undefined);
      setNotice("MCP Server, its Project permission binding, and its local tool snapshot were removed.");
      await queryClient.invalidateQueries({ queryKey: scope.key("resource-catalog") });
    },
  });

  const openForm = (
    item?: McpServerDefinition,
    registryEntry?: McpRegistryServer,
    selfHostedPreset?: SelfHostedMcpPresetDefinition,
  ) => {
    saveServer.reset();
    if (catalogOpen) setCatalogOpen(false);
    setFormOpen(true);
    setEditingId(item?.id ?? null);
    setSecretInputs({});
    setDraft(
      item
        ? editableServer(item)
        : selfHostedPreset
          ? draftFromSelfHostedPreset(selfHostedPreset)
          : registryEntry
            ? draftFromRegistryServer(registryEntry)
            : emptyDraft,
    );
    setFormError("");
    setNotice("");
  };
  const save = () => {
    const oauth = draft.oauth ? {
      ...draft.oauth,
      authorizationUrl: draft.oauth.authorizationUrl || undefined,
      tokenUrl: draft.oauth.tokenUrl || undefined,
      registrationUrl: draft.oauth.registrationUrl || undefined,
    } : undefined;
    const rawSecretValues = Object.fromEntries(
      Object.entries(secretInputs)
        .map(([key, value]) => [key, value.trim()])
        .filter(([, value]) => Boolean(value)),
    );
    const selfHostedPayload = draft.hostingMode === "self_hosted" && draft.selfHosted
      ? {
          ...draft.selfHosted,
          ...(Object.keys(rawSecretValues).length ? { secretValues: rawSecretValues } : {}),
        }
      : undefined;
    const parsed = createMcpServerDefinitionSchema.safeParse({
      ...draft,
      ...(selfHostedPayload ? { selfHosted: selfHostedPayload } : {}),
      endpoint: draft.hostingMode === "self_hosted" ? undefined : (draft.endpoint || undefined),
      specPath: draft.specPath || undefined,
      command: draft.command || undefined,
      logoUrl: draft.logoUrl || undefined,
      sourceUrl: draft.sourceUrl || undefined,
      oauth,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Review the MCP configuration.");
      return;
    }
    setFormError("");
    saveServer.mutate({
      ...(editingId ? { id: editingId } : {}),
      input: parsed.data,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="MCP Servers"
        actions={(
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const registryUrl = `${window.location.origin}/api/v1/projects/${encodeURIComponent(projectId)}/mcp-registry/v0.1/servers`;
                void navigator.clipboard?.writeText(registryUrl);
                setCopiedRegistryUrl(true);
                window.setTimeout(() => setCopiedRegistryUrl(false), 1800);
              }}
            >
              {copiedRegistryUrl ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
              {copiedRegistryUrl ? "Registry URL copied" : "Registry v0.1 URL"}
            </Button>
            <Button onClick={() => setCatalogOpen(true)}><Plus /> Register MCP</Button>
          </div>
        )}
      />
      {catalog.isPending ? <p className="border p-4 text-sm text-muted-foreground">Loading MCP servers…</p> : null}
      {catalog.error ? <div role="alert" className="flex items-center justify-between gap-4 border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive"><span>{catalog.error.message}</span><Button variant="outline" onClick={() => void catalog.refetch()}>Retry</Button></div> : null}
      {checkServer.error || deleteServer.error ? <p role="alert" className="border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive">{(checkServer.error ?? deleteServer.error)?.message}</p> : null}
      {notice ? <p role="status" className="border-l-2 border-primary bg-muted/40 px-4 py-3 text-sm">{notice}</p> : null}
      {!catalog.isPending && !catalog.error ? <Card variant="data">
        <ListToolbar search={search} onSearchChange={setSearch} searchLabel="Search MCP servers" count={visible.length} />
        <div className="hidden grid-cols-[minmax(0,1fr)_150px_120px_8rem] gap-3 border-b bg-muted/20 px-5 py-3 text-xs text-muted-foreground lg:grid" aria-hidden="true">
          <span>Server</span><span>Category</span><span>Tools</span><span>Status</span>
        </div>
        <CardContent className="p-0">
          {visible.length ? visible.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-haspopup="dialog"
              onClick={() => {
                checkServer.reset();
                deleteServer.reset();
                setSelectedServerInUrl(item.id);
                setNotice("");
              }}
              className="grid min-h-24 w-full gap-3 border-b px-5 py-4 text-left transition-colors last:border-b-0 hover:bg-muted/45 focus-visible:outline-2 focus-visible:outline-offset-[-2px] lg:grid-cols-[minmax(0,1fr)_150px_120px_8rem] sm:items-center"
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-md border border-border bg-card shadow-xs">
                  <McpBrandIcon
                    brand={resolveMcpServerBrand(item, registryServers)}
                    className="size-6"
                    logoUrl={item.logoUrl}
                  />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground">{item.name}</span>
                    {item.hostingMode === "self_hosted" ? (
                      <Badge variant="secondary" className="shrink-0 text-[10px]">Self-Hosted</Badge>
                    ) : null}
                  </span>
                  <span className="mt-1 block truncate font-mono text-xs text-muted-foreground">
                    {item.hostingMode === "self_hosted"
                      ? (item.selfHosted?.image || item.endpoint || "Project Pod")
                      : (item.endpoint ?? `${item.command} ${item.args.join(" ")}`)}
                  </span>
                </span>
              </span>
              <span className="text-xs"><span className="block text-muted-foreground lg:sr-only">Category</span><span className="mt-1 block font-medium text-foreground">{item.category}</span></span>
              <span className="text-xs"><span className="block text-muted-foreground lg:sr-only">Tools</span><span className="mt-1 block font-medium tabular-nums text-foreground">{item.tools.length}</span></span>
              <StatusDot
                label={item.hostingMode === "self_hosted" && item.selfHosted?.phase !== "RUNNING"
                  ? formatEnumStatusLabel(item.selfHosted?.phase ?? "PROVISIONING")
                  : formatEnumStatusLabel(item.status)}
                tone={item.hostingMode === "self_hosted" && item.selfHosted?.phase === "PROVISIONING"
                  ? "warning"
                  : item.hostingMode === "self_hosted" && item.selfHosted?.phase === "FAILED"
                    ? "danger"
                    : item.status === "HEALTHY" ? "success" : item.status === "UNAVAILABLE" ? "danger" : "neutral"}
              />
            </button>
          )) : (
            <div className="px-6 py-16 text-center">
              <ServerCog className="mx-auto size-6 text-muted-foreground" />
              <strong className="mt-3 block">{items.length ? "No matching MCP servers" : "No MCP servers"}</strong>
              <p className="mt-1 text-xs text-muted-foreground">{items.length ? "Try another server name or category." : "Choose a built-in integration or register a custom server."}</p>
              <Button className="mt-5" variant="outline" onClick={() => setCatalogOpen(true)}>Browse integrations <ChevronRight /></Button>
            </div>
          )}
        </CardContent>
      </Card> : null}

      <EntitySheet
        open={catalogOpen}
        onOpenChange={setCatalogOpen}
        title="Register MCP"
        width="xl"
        footer={<Button variant="outline" onClick={() => setCatalogOpen(false)}>Cancel</Button>}
      >
        <McpTemplateCatalog
          {...(searchParams.category === undefined ? {} : { category: searchParams.category })}
          onCategoryChange={(next) => void navigate({
            to: "/$projectId/mcp-servers",
            params: { projectId },
            search: {
              register: true,
              ...(next !== "All" ? { category: next } : {}),
            },
            replace: true,
          })}
          servers={registryServers}
          onCustom={() => openForm()}
          onSelect={(entry) => openForm(undefined, entry)}
          onSelectSelfHosted={(preset) => openForm(undefined, undefined, preset)}
        />
      </EntitySheet>

      <EntitySheet
        open={detailOpen}
        onOpenChange={(open) => {
          if (!open) setSelectedServerInUrl(undefined);
        }}
        eyebrow={selected?.hostingMode === "self_hosted" ? "Self-Hosted MCP" : "MCP Server"}
        title={selected?.name ?? "MCP server details"}
        width={selected?.hostingMode === "self_hosted" ? "xl" : "lg"}
        footer={(
          <>
            <Button variant="destructive" disabled={deleteServer.isPending} onClick={() => { deleteServer.reset(); setDeleteOpen(true); }}>
              <Trash2 />Remove MCP
            </Button>
            <Button variant="outline" onClick={() => selected && openForm(selected)}><Pencil /> Update configuration</Button>
            <Button disabled={checkServer.isPending} onClick={() => selected && checkServer.mutate(selected)}>
              <Activity />{checkServer.isPending ? "Discovering…" : "Refresh tools"}
            </Button>
          </>
        )}
      >
        {selected ? (
          selected.hostingMode === "self_hosted" ? (
            <div className="space-y-4">
              <SelfHostedMcpRuntimePanel
                activeTab={searchParams.tab ?? "workload"}
                onTabChange={(nextTab) => setSelectedServerInUrl(selected.id, nextTab)}
                server={selected}
                accessControlSection={(
                  <section className="rounded-lg border bg-muted/20 p-4">
                    <div className="flex items-start gap-3">
                      <ShieldCheck className="mt-0.5 size-4 text-link" />
                      <div>
                        <p className="text-sm font-semibold">Project Access Boundary</p>
                        <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                          {(selected.accessGroups.length ? selected.accessGroups : ["Project members via Access Policy"]).map((group) => (
                            <span key={group} className="rounded border bg-background px-2 py-0.5">{group}</span>
                          ))}
                          <span className="rounded border bg-background px-2 py-0.5">Cluster-internal Service</span>
                        </div>
                      </div>
                    </div>
                  </section>
                )}
                toolsSection={<McpToolList tools={selected.tools} />}
              />
              {notice ? <p role="status" className="border-l-2 border-primary bg-primary/5 p-3 text-sm">{notice}</p> : null}
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-3">
                <StatusDot label={selected.status} tone={selected.status === "HEALTHY" ? "success" : selected.status === "PERMISSION_REQUIRED" ? "warning" : selected.status === "UNAVAILABLE" ? "danger" : "neutral"} />
                <span className="text-xs text-muted-foreground">{selected.tools.length} discovered tools</span>
              </div>
              <EntityDetailList items={[
                { label: "LiteLLM Server ID", value: selected.litellmServerId, mono: true },
                { label: "Connection", value: selected.endpoint ?? `${selected.command} ${selected.args.join(" ")}`, mono: true },
                { label: "Transport", value: selected.transport.toUpperCase() },
                { label: "Authentication", value: selected.authType === "none" ? "None" : `${selected.authType} via Secret reference` },
                { label: "Project boundary", value: "Current LiteLLM Team only" },
                { label: "Last discovered", value: selected.lastDiscoveredAt ? formatPlatformDateTime(selected.lastDiscoveredAt) : "Never" },
              ]} />
              <section className="border bg-muted/25 p-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck className="mt-0.5 size-5 text-link" />
                  <div>
                    <p className="text-sm font-semibold">Permission Management / Access Control</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">Public key access is always disabled. The Project Team is the ceiling; each Instance Key is restricted again to its explicitly assigned Servers and Tools.</p>
                    <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                      {(selected.accessGroups.length ? selected.accessGroups : ["No access groups"]).map((group) => <span key={group} className="border bg-background px-2 py-1">{group}</span>)}
                      {selected.internalNetworkOnly ? <span className="border bg-background px-2 py-1">Internal network only</span> : null}
                    </div>
                  </div>
                </div>
              </section>
              {selected.lastDiscoveryError ? (
                <p role="alert" className="border-l-2 border-amber-500 bg-amber-500/5 p-3 text-sm leading-5">
                  <strong className="block text-xs font-semibold text-warning">Latest reconciliation failed</strong>
                  <span className="mt-1 block text-muted-foreground">{selected.lastDiscoveryError}</span>
                </p>
              ) : null}
              <section>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p className="flex items-center gap-2 text-sm font-semibold"><Braces className="size-4" /> Discovered tools</p>
                  <span className="text-xs text-muted-foreground">{selected.tools.length} total</span>
                </div>
                <McpToolList tools={selected.tools} />
              </section>
              {notice ? <p role="status" className="border-l-2 border-primary bg-primary/5 p-3 text-sm">{notice}</p> : null}
            </div>
          )
        ) : null}
      </EntitySheet>

      {selected ? (
        <DeleteEntitySheet
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title="Delete MCP Server"
          description={<>Remove <strong>{selected.name}</strong> from this Project.</>}
          entityName={selected.name}
          confirmLabel="Delete MCP"
          deleting={deleteServer.isPending}
          onConfirm={() => deleteServer.mutate(selected.id)}
          {...(deleteServer.error instanceof Error ? { error: deleteServer.error.message } : {})}
          impactDescription="The MCP Server disappears from this Project. Its LiteLLM registration and Project access are permanently removed."
        />
      ) : null}

      <EntitySheet
        open={formOpen}
        onOpenChange={(open) => {
          if (!saveServer.isPending) {
            setFormOpen(open);
            if (!open) {
              setFormError("");
              saveServer.reset();
            }
          }
        }}
        eyebrow={isSelfHostedDraft ? "Self-Hosted MCP" : "MCP Server"}
        title={editingId
          ? (isSelfHostedDraft ? "Reconfigure Self-Hosted MCP" : "Update MCP Server")
          : (isSelfHostedDraft ? `Deploy ${draft.name || "Self-Hosted MCP"}` : `Register ${draft.name || "MCP Server"}`)}
        width="xl"
        footer={(
          <>
            <Button variant="outline" disabled={saveServer.isPending} onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" form="mcp-server-form" disabled={saveServer.isPending}>
              {saveServer.isPending
                ? (isSelfHostedDraft ? "Deploying…" : "Reconciling…")
                : isSelfHostedDraft
                  ? (editingId ? "Save & redeploy" : "Deploy MCP")
                  : (editingId ? "Save & discover" : "Register & discover")}
            </Button>
          </>
        )}
      >
        <form id="mcp-server-form" className="space-y-7" onSubmit={(event) => { event.preventDefault(); save(); }}>
          <FormSection icon={ServerCog} title="Identity" description="">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" id="mcp-name" required><Input id="mcp-name" className="h-11 font-mono" maxLength={K8S_DNS_LABEL_MAX_LENGTH} required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder="github-mcp" autoFocus /></Field>
              <Field label="Tool prefix / alias" id="mcp-alias" required><Input id="mcp-alias" className="h-11 font-mono" required value={draft.alias} onChange={(event) => setDraft({ ...draft, alias: event.target.value.replace(/[^a-zA-Z0-9_]/g, "_") })} placeholder="github" /></Field>
            </div>
            <Field label="Description" id="mcp-description" required><Textarea id="mcp-description" required value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></Field>
          </FormSection>

          {isSelfHostedDraft && draft.selfHosted ? (
            <FormSection icon={Container} title="Kubernetes Workload" description="">
              <Field label="Container Image" id="mcp-self-hosted-image" required>
                <Input
                  id="mcp-self-hosted-image"
                  className="h-11 font-mono"
                  required
                  value={draft.selfHosted.image}
                  onChange={(event) => setDraft({
                    ...draft,
                    selfHosted: { ...draft.selfHosted!, image: event.target.value },
                  })}
                  placeholder="ghcr.io/containers/kubernetes-mcp-server:v0.2.0"
                />
              </Field>

              {draft.selfHosted.presetId === "kubernetes" ? (
                <div className="rounded-md border bg-muted/25 p-3.5 text-xs text-muted-foreground">
                  Deploys into this Project namespace with a dedicated ServiceAccount bound to the cluster read-only ClusterRole (no Secrets or exec access).
                </div>
              ) : null}

              {draft.selfHosted.presetId === "argocd" ? (
                <>
                  <Field label="Argo CD Base URL" id="mcp-argocd-url" required>
                    <Input
                      id="mcp-argocd-url"
                      className="h-11 font-mono"
                      required
                      value={draft.selfHosted.config.argocdBaseUrl ?? ""}
                      onChange={(event) => setDraft({
                        ...draft,
                        selfHosted: {
                          ...draft.selfHosted!,
                          config: { ...draft.selfHosted!.config, argocdBaseUrl: event.target.value },
                        },
                      })}
                      placeholder="https://argocd-server.argocd.svc.cluster.local"
                    />
                  </Field>
                  <Field
                    label="Argo CD API Token"
                    id="mcp-argocd-token"
                    required={!draft.selfHosted.secretRefs.ARGOCD_API_TOKEN}
                  >
                    <Input
                      id="mcp-argocd-token"
                      type="password"
                      className="h-11 font-mono"
                      required={!draft.selfHosted.secretRefs.ARGOCD_API_TOKEN}
                      value={secretInputs.ARGOCD_API_TOKEN ?? ""}
                      onChange={(event) => setSecretInputs({ ...secretInputs, ARGOCD_API_TOKEN: event.target.value })}
                      placeholder={draft.selfHosted.secretRefs.ARGOCD_API_TOKEN ? "Saved in Secret store — leave blank to keep" : "Paste Argo CD API token"}
                    />
                  </Field>
                  <ToggleRow
                    label="Skip TLS certificate verification"
                    description="Enable only for self-signed internal Argo CD servers."
                    checked={draft.selfHosted.config.insecureSkipVerify === "true"}
                    onChange={(checked) => setDraft({
                      ...draft,
                      selfHosted: {
                        ...draft.selfHosted!,
                        config: { ...draft.selfHosted!.config, insecureSkipVerify: checked ? "true" : "false" },
                      },
                    })}
                  />
                </>
              ) : null}

              {draft.selfHosted.presetId === "argo-workflows" ? (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Argo Server (optional)" id="mcp-argowf-server">
                      <Input
                        id="mcp-argowf-server"
                        className="h-11 font-mono"
                        value={draft.selfHosted.config.argoServer ?? ""}
                        onChange={(event) => setDraft({
                          ...draft,
                          selfHosted: {
                            ...draft.selfHosted!,
                            config: { ...draft.selfHosted!.config, argoServer: event.target.value },
                          },
                        })}
                        placeholder="Leave blank for in-cluster read-only SA"
                      />
                    </Field>
                    <Field label="Target Namespace (optional)" id="mcp-argowf-namespace">
                      <Input
                        id="mcp-argowf-namespace"
                        className="h-11 font-mono"
                        value={draft.selfHosted.config.namespace ?? ""}
                        onChange={(event) => setDraft({
                          ...draft,
                          selfHosted: {
                            ...draft.selfHosted!,
                            config: { ...draft.selfHosted!.config, namespace: event.target.value },
                          },
                        })}
                        placeholder="argo"
                      />
                    </Field>
                  </div>
                  <Field label="Argo Server Token (optional)" id="mcp-argowf-token">
                    <Input
                      id="mcp-argowf-token"
                      type="password"
                      className="h-11 font-mono"
                      value={secretInputs.ARGO_TOKEN ?? ""}
                      onChange={(event) => setSecretInputs({ ...secretInputs, ARGO_TOKEN: event.target.value })}
                      placeholder={draft.selfHosted.secretRefs.ARGO_TOKEN ? "Saved in Secret store — leave blank to keep" : "Bearer token (only needed when Argo Server is set)"}
                    />
                  </Field>
                  <ToggleRow
                    label="Skip TLS certificate verification"
                    description="Enable only for self-signed internal Argo Servers."
                    checked={draft.selfHosted.config.insecureSkipVerify === "true"}
                    onChange={(checked) => setDraft({
                      ...draft,
                      selfHosted: {
                        ...draft.selfHosted!,
                        config: { ...draft.selfHosted!.config, insecureSkipVerify: checked ? "true" : "false" },
                      },
                    })}
                  />
                </>
              ) : null}

              {draft.selfHosted.presetId === "jupyter" ? (
                <>
                  <Field label="Jupyter / JupyterHub URL" id="mcp-jupyter-url" required>
                    <Input
                      id="mcp-jupyter-url"
                      className="h-11 font-mono"
                      required
                      value={draft.selfHosted.config.jupyterUrl ?? ""}
                      onChange={(event) => setDraft({
                        ...draft,
                        selfHosted: {
                          ...draft.selfHosted!,
                          config: { ...draft.selfHosted!.config, jupyterUrl: event.target.value },
                        },
                      })}
                      placeholder="https://jupyterhub.internal/user/alice"
                    />
                  </Field>
                  <Field
                    label="Jupyter / JupyterHub API Token"
                    id="mcp-jupyter-token"
                    required={!draft.selfHosted.secretRefs.JUPYTER_TOKEN}
                  >
                    <Input
                      id="mcp-jupyter-token"
                      type="password"
                      className="h-11 font-mono"
                      required={!draft.selfHosted.secretRefs.JUPYTER_TOKEN}
                      value={secretInputs.JUPYTER_TOKEN ?? ""}
                      onChange={(event) => setSecretInputs({ ...secretInputs, JUPYTER_TOKEN: event.target.value })}
                      placeholder={draft.selfHosted.secretRefs.JUPYTER_TOKEN ? "Saved in Secret store — leave blank to keep" : "Paste JupyterHub or Jupyter Server token"}
                    />
                  </Field>
                  <Field label="Default Notebook Path (optional)" id="mcp-jupyter-doc">
                    <Input
                      id="mcp-jupyter-doc"
                      className="h-11 font-mono"
                      value={draft.selfHosted.config.documentId ?? ""}
                      onChange={(event) => setDraft({
                        ...draft,
                        selfHosted: {
                          ...draft.selfHosted!,
                          config: { ...draft.selfHosted!.config, documentId: event.target.value },
                        },
                      })}
                      placeholder="notebooks/analysis.ipynb (leave blank to browse)"
                    />
                  </Field>
                </>
              ) : null}

              {draft.selfHosted.presetId === "custom" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Container Port" id="mcp-custom-port" required>
                    <Input
                      id="mcp-custom-port"
                      type="number"
                      min={1}
                      max={65535}
                      className="h-11 font-mono"
                      required
                      value={draft.selfHosted.port}
                      onChange={(event) => setDraft({
                        ...draft,
                        selfHosted: { ...draft.selfHosted!, port: Number(event.target.value) || 8080 },
                      })}
                    />
                  </Field>
                  <Field label="MCP HTTP Path" id="mcp-custom-path" required>
                    <Input
                      id="mcp-custom-path"
                      className="h-11 font-mono"
                      required
                      value={draft.selfHosted.mcpPath}
                      onChange={(event) => setDraft({
                        ...draft,
                        selfHosted: { ...draft.selfHosted!, mcpPath: event.target.value },
                      })}
                      placeholder="/mcp"
                    />
                  </Field>
                </div>
              ) : (
                <ToggleRow
                  label="Read-only mode"
                  description="Disable mutating tools inside the deployed MCP server."
                  checked={draft.selfHosted.readOnly}
                  onChange={(readOnly) => setDraft({
                    ...draft,
                    selfHosted: { ...draft.selfHosted!, readOnly },
                  })}
                />
              )}
            </FormSection>
          ) : (
          <FormSection icon={CircleGauge} title="Connection" description="">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Transport" id="mcp-transport" required>
                <select id="mcp-transport" required className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-sm" value={draft.transport} onChange={(event) => setDraft({ ...draft, transport: event.target.value as CreateMcpServerDefinitionInput["transport"] })}>
                  <option value="http">Streamable HTTP (recommended)</option>
                  <option value="sse">Server-Sent Events (SSE)</option>
                  <option value="stdio" disabled={!stdioAllowed}>Standard Input/Output (reviewed templates only)</option>
                  <option value="openapi">OpenAPI Spec</option>
                </select>
              </Field>
              <Field label="Category" id="mcp-category" required><Input id="mcp-category" className="h-11" required value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} /></Field>
            </div>
            {draft.transport === "stdio" ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Reviewed command" id="mcp-command" required><Input id="mcp-command" className="h-11 font-mono" value={draft.command ?? ""} disabled /></Field>
                  <Field label="Reviewed arguments" id="mcp-args" required><Input id="mcp-args" className="h-11 font-mono" value={draft.args.join(" ")} disabled /></Field>
                </div>
                <ReferenceRows
                  title="Environment variables"
                  rows={draft.environment}
                  namePlaceholder="DATABASE_URL"
                  onChange={(environment) => setDraft({ ...draft, environment })}
                />
              </>
            ) : draft.transport === "openapi" ? (
              <Field label="OpenAPI spec path or URL" id="mcp-spec" required><Input id="mcp-spec" className="h-11 font-mono" required value={draft.specPath ?? ""} onChange={(event) => setDraft({ ...draft, specPath: event.target.value })} placeholder="https://api.example.com/openapi.json" /></Field>
            ) : (
              <Field label="MCP endpoint" id="mcp-endpoint" required><Input id="mcp-endpoint" className="h-11 font-mono" required value={draft.endpoint ?? ""} onChange={(event) => setDraft({ ...draft, endpoint: event.target.value })} placeholder="https://mcp.example.com/mcp" /></Field>
            )}
          </FormSection>
          )}

          {!isSelfHostedDraft || draft.selfHosted?.presetId === "custom" ? (
          <FormSection icon={LockKeyhole} title="Authentication" description="">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Authentication type" id="mcp-auth-type" required>
                <select id="mcp-auth-type" required className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-sm" value={draft.authType} onChange={(event) => setDraft({ ...draft, authType: event.target.value as CreateMcpServerDefinitionInput["authType"] })}>
                  <option value="none">None</option>
                  <option value="bearer_token">Bearer token</option>
                  <option value="api_key">API key</option>
                  <option value="basic">Basic authentication</option>
                  <option value="authorization">Authorization header</option>
                  <option value="oauth2">OAuth 2.0</option>
                  <option value="aws_sigv4">AWS SigV4</option>
                </select>
              </Field>
              {draft.authType !== "none" && draft.authType !== "oauth2" ? (
                <Field label="Credential Secret reference" id="mcp-auth-reference" required><Input id="mcp-auth-reference" className="h-11 font-mono" required value={draft.authReference} onChange={(event) => setDraft({ ...draft, authReference: event.target.value })} placeholder="k8s://namespace/secret#TOKEN" /></Field>
              ) : null}
            </div>
            {draft.authType === "oauth2" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="OAuth flow" id="mcp-oauth-flow" required>
                  <select id="mcp-oauth-flow" required className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-sm" value={draft.oauth?.flow ?? "authorization_code"} onChange={(event) => setDraft({ ...draft, oauth: { ...draft.oauth, flow: event.target.value as "authorization_code" | "client_credentials" } })}>
                    <option value="authorization_code">Authorization code</option>
                    <option value="client_credentials">Client credentials</option>
                  </select>
                </Field>
                <Field label="Token URL (optional)" id="mcp-token-url"><Input id="mcp-token-url" className="h-11 font-mono" value={draft.oauth?.tokenUrl ?? ""} onChange={(event) => setDraft({ ...draft, oauth: { flow: draft.oauth?.flow ?? "authorization_code", tokenUrl: event.target.value, ...(draft.oauth?.authorizationUrl ? { authorizationUrl: draft.oauth.authorizationUrl } : {}), ...(draft.oauth?.registrationUrl ? { registrationUrl: draft.oauth.registrationUrl } : {}) } })} placeholder="Leave blank for MCP OAuth discovery" /></Field>
              </div>
            ) : null}
          </FormSection>
          ) : null}

          <FormSection icon={ShieldCheck} title="Access Control" description="">
            <div className="border bg-muted/25 p-4 text-sm">
              <div className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 size-5 text-link" />
                <div><strong>Allow all LiteLLM Keys: Off</strong><p className="mt-1 text-xs leading-5 text-muted-foreground">Fixed by TaskLattice Relay. This Server is added only to the current Project Team and selected Instance Keys.</p></div>
              </div>
            </div>
            <ToggleRow
              label="Internal network only"
              description="Mark the endpoint as unavailable from the public internet."
              checked={draft.internalNetworkOnly}
              onChange={(internalNetworkOnly) => setDraft({ ...draft, internalNetworkOnly })}
            />
            <Field label="MCP Access Groups" id="mcp-groups"><Input id="mcp-groups" className="h-11" value={draft.accessGroups.join(", ")} onChange={(event) => setDraft({ ...draft, accessGroups: commaList(event.target.value) })} placeholder="engineering, production-read" /></Field>
            <Field label="Allowed tools" id="mcp-allowed-tools"><Input id="mcp-allowed-tools" className="h-11 font-mono" value={draft.allowedTools.join(", ")} onChange={(event) => setDraft({ ...draft, allowedTools: commaList(event.target.value) })} placeholder="Leave blank to allow all discovered tools" /></Field>
            <Field label="Declared read-only tools" id="mcp-read-only-tools"><Input id="mcp-read-only-tools" className="h-11 font-mono" value={(draft.readOnlyTools ?? []).join(", ")} onChange={(event) => setDraft({ ...draft, readOnlyTools: commaList(event.target.value) })} placeholder="Project Admin attestation, e.g. list_commits" /></Field>
            <Field label="Forwarded request headers" id="mcp-extra-headers"><Input id="mcp-extra-headers" className="h-11 font-mono" value={draft.extraHeaders.join(", ")} onChange={(event) => setDraft({ ...draft, extraHeaders: commaList(event.target.value) })} placeholder="X-Request-ID, X-Tenant-ID" /></Field>
            <ReferenceRows title="Static headers" rows={draft.staticHeaders} namePlaceholder="Authorization" onChange={(staticHeaders) => setDraft({ ...draft, staticHeaders })} />
          </FormSection>

          {formError || saveServer.error ? <p role="alert" className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-sm text-destructive">{formError || saveServer.error?.message}</p> : null}
        </form>
      </EntitySheet>
    </div>
  );
}

function FormSection({
  children,
  description,
  icon: Icon,
  title,
}: {
  children: ReactNode;
  description: string;
  icon: typeof ServerCog;
  title: string;
}) {
  return (
    <section className="space-y-4 border-t pt-6 first:border-t-0 first:pt-0">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center border bg-muted/30"><Icon className="size-4 text-link" /></span>
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {description ? <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p> : null}
        </div>
      </div>
      {children}
    </section>
  );
}

function Field({ children, id, label, required = false }: { children: ReactNode; id: string; label: string; required?: boolean }) {
  return <div className="space-y-2"><Label htmlFor={id} required={required}>{label}</Label>{children}</div>;
}

function ToggleRow({
  checked,
  description,
  label,
  onChange,
}: {
  checked: boolean;
  description: string;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex w-full items-center justify-between gap-5 border p-4 text-left">
      <span><strong className="text-sm">{label}</strong><span className="mt-1 block text-xs leading-5 text-muted-foreground">{description}</span></span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-primary" : "bg-muted-foreground/30"}`}><span className={`absolute top-0.5 size-5 rounded-full bg-background shadow transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} /></span>
    </button>
  );
}

function ReferenceRows({
  namePlaceholder,
  onChange,
  rows,
  title,
}: {
  namePlaceholder: string;
  onChange: (rows: Array<{ name: string; valueReference: string }>) => void;
  rows: Array<{ name: string; valueReference: string }>;
  title: string;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3"><Label required={rows.length > 0}>{title}</Label><Button type="button" size="sm" variant="ghost" onClick={() => onChange([...rows, { name: "", valueReference: "" }])}><Plus /> Add</Button></div>
      {rows.map((row, index) => (
        <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)_auto]">
          <Input className="h-10 font-mono" required aria-label={`${title} name ${index + 1}`} value={row.name} onChange={(event) => onChange(rows.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} placeholder={namePlaceholder} />
          <Input className="h-10 font-mono" required aria-label={`${title} Secret reference ${index + 1}`} value={row.valueReference} onChange={(event) => onChange(rows.map((item, itemIndex) => itemIndex === index ? { ...item, valueReference: event.target.value } : item))} placeholder="k8s://namespace/secret#KEY" />
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${title} row ${index + 1}`} onClick={() => onChange(rows.filter((_, itemIndex) => itemIndex !== index))}><Trash2 /></Button>
        </div>
      ))}
      {!rows.length ? <p className="border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">No {title.toLowerCase()} configured.</p> : null}
    </div>
  );
}

function commaList(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}
