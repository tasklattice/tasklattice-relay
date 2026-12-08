import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  K8S_DNS_LABEL_MAX_LENGTH,
  K8S_DNS_LABEL_PATTERN,
  createAgentProfileSchema,
  normalizeK8sResourceName,
  type AgentProfile,
  type CreateAgentProfileInput,
} from "@tali/contracts";
import {
  BrainCircuit,
  Database,
  Layers,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { AccountAvatar } from "@/components/account/account-avatar";
import { StructuredSystemPromptEditor } from "@/components/agents/structured-system-prompt-editor";
import { McpBrandIcon, resolveMcpServerBrand } from "@/components/mcp/mcp-brand-icon";
import { PageHeader } from "@/components/layout/page-header";
import { SkillCardIcon } from "@/routes/$projectId/skills";
import { DeleteEntitySheet } from "@/components/shared/delete-entity-sheet";
import { EmptyState } from "@/components/shared/empty-state";
import { EntitySheet } from "@/components/shared/entity-sheet";
import { ResourceSelectorGroup } from "@/components/shared/resource-selector-group";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { useCurrentProjectId, useProject } from "@/hooks/use-project";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { requestPersonalHermes, type PersonalHermesDirectory } from "@/features/works/personal-hermes-api";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/$projectId/personas")({
  validateSearch: z.object({
    persona: z.string().optional(),
    create: z.boolean().optional(),
  }),
  component: PersonasPage,
});

const emptyDraft: CreateAgentProfileInput = {
  name: "",
  roleLabel: "",
  description: "",
  icon: "sparkles",
  systemPrompt: "",
  defaultSkillIds: [],
  defaultMcpServerIds: [],
  defaultKnowledgeSourceIds: [],
  defaultMemoryId: null,
};

function draftFromProfile(profile: AgentProfile): CreateAgentProfileInput {
  const normalizedName = profile.name.length >= 2 && K8S_DNS_LABEL_PATTERN.test(profile.name)
    ? profile.name
    : (normalizeK8sResourceName(profile.name) || normalizeK8sResourceName(profile.id));
  return {
    name: normalizedName,
    roleLabel: profile.roleLabel,
    description: profile.description,
    icon: profile.icon,
    systemPrompt: profile.systemPrompt,
    defaultSkillIds: [...profile.defaultSkillIds],
    defaultMcpServerIds: [...profile.defaultMcpServerIds],
    defaultKnowledgeSourceIds: [...profile.defaultKnowledgeSourceIds],
    defaultMemoryId: profile.defaultMemoryId ?? null,
  };
}

function toggleId(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
}

function PersonasPage() {
  const projectId = useCurrentProjectId();
  const { currentProject } = useProject();
  const searchParams = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const scope = useProjectQueryScope();

  const profilesQuery = useQuery({
    queryKey: scope.key("profiles"),
    queryFn: api.listProfiles,
  });
  const catalogQuery = useQuery({
    queryKey: scope.key("resource-catalog"),
    queryFn: api.getResourceCatalog,
  });
  const memoriesQuery = useQuery({
    queryKey: scope.key("memories"),
    queryFn: () => api.listMemories(),
  });
  const personalDirectoryQuery = useQuery({
    queryKey: scope.key("personal-hermes-directory"),
    queryFn: () => requestPersonalHermes<PersonalHermesDirectory>(projectId, "/directory"),
    enabled: Boolean(projectId) && currentProject?.activeRole !== "user",
    staleTime: 10_000,
  });
  const personalHermesPersonaId = personalDirectoryQuery.data?.personaId ?? null;

  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<CreateAgentProfileInput>(emptyDraft);
  const [formError, setFormError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<AgentProfile | null>(null);

  const allProfiles = profilesQuery.data ?? [];
  const mcpServers = catalogQuery.data?.mcpServers ?? [];
  const mcpRegistryServers = catalogQuery.data?.mcpRegistryServers ?? [];
  const skills = catalogQuery.data?.skills ?? [];
  const vectorDatabases = catalogQuery.data?.vectorDatabases ?? [];
  const memories = memoriesQuery.data?.items ?? [];

  const memoryNameById = useMemo(
    () => new Map(memories.map((item) => [item.id, item.displayName])),
    [memories],
  );

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return allProfiles;
    return allProfiles.filter((profile) =>
      `${profile.name} ${profile.roleLabel} ${profile.description} ${personalHermesPersonaId === profile.id ? "personal hermes onboarding" : ""}`.toLowerCase().includes(query),
    );
  }, [allProfiles, personalHermesPersonaId, search]);

  const editingProfile = searchParams.persona
    ? allProfiles.find((item) => item.id === searchParams.persona)
    : undefined;
  const sheetOpen = Boolean(searchParams.create || editingProfile);
  const hydratedPersonaId = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!editingProfile) {
      hydratedPersonaId.current = undefined;
      return;
    }
    if (hydratedPersonaId.current === editingProfile.id) return;
    hydratedPersonaId.current = editingProfile.id;
    setDraft(draftFromProfile(editingProfile));
    setFormError("");
  }, [editingProfile]);

  const closeSheet = () => {
    setFormError("");
    void navigate({
      to: "/$projectId/personas",
      params: { projectId },
      search: {},
    });
  };

  const openCreate = () => {
    setDraft(emptyDraft);
    setFormError("");
    saveMutation.reset();
    void navigate({
      to: "/$projectId/personas",
      params: { projectId },
      search: { create: true },
    });
  };

  const openEdit = (profile: AgentProfile) => {
    setDraft(draftFromProfile(profile));
    setFormError("");
    saveMutation.reset();
    void navigate({
      to: "/$projectId/personas",
      params: { projectId },
      search: { persona: profile.id },
    });
  };

  const saveMutation = useMutation({
    mutationFn: ({ id, input }: { id?: string; input: CreateAgentProfileInput }) =>
      id ? api.updateProfile(id, input) : api.createProfile(input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: scope.key("profiles") }),
        queryClient.invalidateQueries({ queryKey: scope.key("resource-catalog") }),
      ]);
      closeSheet();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteProfile(id),
    onSuccess: async () => {
      setDeleteTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: scope.key("profiles") }),
        queryClient.invalidateQueries({ queryKey: scope.key("resource-catalog") }),
      ]);
      closeSheet();
    },
  });

  const handleSave = () => {
    const parsed = createAgentProfileSchema.safeParse({
      ...draft,
      roleLabel: draft.roleLabel.trim() || undefined,
      defaultMemoryId: draft.defaultMemoryId || null,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Review the Persona fields.");
      return;
    }
    setFormError("");
    saveMutation.mutate({
      ...(editingProfile ? { id: editingProfile.id } : {}),
      input: parsed.data,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Personas"
        actions={<Button variant="create" onClick={openCreate}><Plus />Create Persona</Button>}
      />

      <ResourceTableShell
        toolbar={(
          <>
            <label className="w-full sm:w-72">
              <span className="sr-only">Search Personas</span>
              <InputGroup className="h-9 rounded-md">
                <InputGroupAddon><Search className="size-3.5" /></InputGroupAddon>
                <InputGroupInput
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter by persona name or label…"
                />
              </InputGroup>
            </label>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden text-xs tabular-nums text-muted-foreground sm:block">
                {profilesQuery.isPending
                  ? "Loading…"
                  : `${visible.length} of ${allProfiles.length} ${allProfiles.length === 1 ? "persona" : "personas"}`}
              </span>
              <ResourceActionTooltip label={profilesQuery.isFetching ? "Refreshing" : "Refresh"}>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-9"
                  disabled={profilesQuery.isFetching}
                  aria-label="Refresh Personas"
                  onClick={() => void profilesQuery.refetch()}
                >
                  {profilesQuery.isFetching ? <Spinner /> : <RefreshCw className="size-3.5" />}
                </Button>
              </ResourceActionTooltip>
            </div>
          </>
        )}
      >
        {profilesQuery.isPending ? (
          <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
            <Spinner />Loading Personas…
          </div>
        ) : profilesQuery.error ? (
          <EmptyState
            icon={Layers}
            title="Unable to load Personas"
            description={profilesQuery.error.message}
            action={<Button variant="outline" onClick={() => void profilesQuery.refetch()}><RefreshCw />Retry</Button>}
          />
        ) : !allProfiles.length ? (
          <EmptyState
            icon={Layers}
            title="No Personas yet"
            description="Bundle System Prompt, MCP Servers, Skills, Vector Databases, and Memory into a reusable Persona for compatible Harnesses."
            action={<Button onClick={openCreate}><Plus />Create first Persona</Button>}
          />
        ) : !visible.length ? (
          <EmptyState
            icon={Layers}
            title="No matching Personas"
            description="Try a different search term."
          />
        ) : (
          <ResourceTable minWidthClassName="min-w-0">
            <thead>
              <tr className={resourceTableHeaderRowClass}>
                <th scope="col" className={cn(resourceTableHeaderCellClass, "pl-4")}>Persona</th>
                <th scope="col" className={resourceTableHeaderCellClass}>MCP Servers</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Skills</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Vector DBs</th>
                <th scope="col" className={resourceTableHeaderCellClass}>Memory</th>
                <th scope="col" className="w-10 px-2.5 py-2.5 text-right">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className={resourceTableBodyClass}>
              {visible.map((profile) => (
                <tr key={profile.id} className={resourceTableRowClass}>
                  <td className="px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <AccountAvatar
                        identity={{ id: profile.id, name: profile.name }}
                        className="size-8 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(profile)}
                            className="truncate text-left font-medium text-link hover:underline focus-visible:outline-2"
                          >
                            {profile.name}
                          </button>
                          <Badge variant="outline" className="shrink-0 text-[11px] font-normal">
                            {profile.roleLabel}
                          </Badge>
                          {personalHermesPersonaId === profile.id ? (
                            <Badge className="shrink-0 border-primary/30 bg-primary/10 text-[11px] font-medium text-primary hover:bg-primary/10">
                              Personal Hermes
                            </Badge>
                          ) : null}
                        </div>
                        <span className="block max-w-xl truncate text-xs text-muted-foreground">
                          {profile.description}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className={cn(resourceTableCellClass, "text-xs font-medium tabular-nums text-foreground")}>
                    {profile.defaultMcpServerIds.length}
                  </td>
                  <td className={cn(resourceTableCellClass, "text-xs font-medium tabular-nums text-foreground")}>
                    {profile.defaultSkillIds.length}
                  </td>
                  <td className={cn(resourceTableCellClass, "text-xs font-medium tabular-nums text-foreground")}>
                    {profile.defaultKnowledgeSourceIds.length}
                  </td>
                  <td className={cn(resourceTableCellClass, "text-xs text-muted-foreground")}>
                    {profile.defaultMemoryId ? (
                      <Badge variant="secondary" className="max-w-[11rem] truncate font-normal">
                        {memoryNameById.get(profile.defaultMemoryId) ?? profile.defaultMemoryId.slice(0, 8)}
                      </Badge>
                    ) : (
                      <span>—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <ResourceActionTooltip label="Edit persona">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-8"
                        aria-label={`Edit ${profile.name}`}
                        onClick={() => openEdit(profile)}
                      >
                        <Pencil className="size-3.5" />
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
        open={sheetOpen && !deleteTarget}
        onOpenChange={(open) => {
          if (!open) closeSheet();
        }}
        title={editingProfile ? (
          <span className="inline-flex items-center gap-2">
            <span>{editingProfile.name}</span>
            {personalHermesPersonaId === editingProfile.id ? (
              <Badge className="border-primary/30 bg-primary/10 text-[11px] font-medium text-primary hover:bg-primary/10">
                Personal Hermes
              </Badge>
            ) : null}
          </span>
        ) : "Create Persona"}
        width="xl"
        footer={(
          <>
            {editingProfile ? (
              <Button
                type="button"
                variant="destructive"
                disabled={saveMutation.isPending}
                onClick={() => setDeleteTarget(editingProfile)}
              >
                <Trash2 />Delete
              </Button>
            ) : null}
            <Button type="button" variant="outline" onClick={closeSheet}>Cancel</Button>
            <Button
              type="button"
              variant="create"
              disabled={saveMutation.isPending}
              onClick={handleSave}
            >
              {saveMutation.isPending ? <Spinner /> : null}
              {editingProfile ? "Save Persona" : "Create Persona"}
            </Button>
          </>
        )}
      >
        <div className="space-y-5">
          {formError || saveMutation.error ? (
            <p role="alert" className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {formError || saveMutation.error?.message}
            </p>
          ) : null}

          <div className="flex items-start gap-3.5 rounded-md border bg-muted/20 p-3.5">
            <AccountAvatar
              identity={{
                id: editingProfile?.id ?? (draft.name.trim() || "new-persona"),
                name: draft.name.trim() || "New Persona",
              }}
              motion="always"
              className="mt-1 size-12 shrink-0"
            />
            <div className="flex-1 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="profile-name">Name</Label>
                  <Input
                    id="profile-name"
                    maxLength={K8S_DNS_LABEL_MAX_LENGTH}
                    value={draft.name}
                    onChange={(event) => setDraft((cur) => ({ ...cur, name: event.target.value }))}
                    placeholder="e.g. data-platform-analyst"
                    className="font-mono text-sm"
                  />
                  {draft.name.trim() && !K8S_DNS_LABEL_PATTERN.test(draft.name.trim()) ? (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-destructive">
                      <span>Lowercase a–z, 0–9, hyphens only (RFC 1123, ≤63).</span>
                      {normalizeK8sResourceName(draft.name) ? (
                        <button
                          type="button"
                          className="shrink-0 font-mono text-link hover:underline"
                          onClick={() =>
                            setDraft((cur) => ({
                              ...cur,
                              name: normalizeK8sResourceName(cur.name),
                            }))
                          }
                        >
                          Use &quot;{normalizeK8sResourceName(draft.name)}&quot;
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      Kubernetes DNS label: lowercase a–z, 0–9, and hyphens (≤63 chars).
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="profile-role-label">Label</Label>
                  <Input
                    id="profile-role-label"
                    value={draft.roleLabel}
                    onChange={(event) => setDraft((cur) => ({ ...cur, roleLabel: event.target.value }))}
                    placeholder="e.g. Data Analyst"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="profile-description">Description</Label>
                <Input
                  id="profile-description"
                  value={draft.description}
                  onChange={(event) => setDraft((cur) => ({ ...cur, description: event.target.value }))}
                  placeholder="Concise summary of what this Persona equips a Harness to do."
                />
              </div>
            </div>
          </div>

          <StructuredSystemPromptEditor
            id="profile-prompt"
            value={draft.systemPrompt}
            onChange={(value) => setDraft((cur) => ({ ...cur, systemPrompt: value }))}
          />

          <ResourceSelectorGroup
            icon={<Plug className="size-3.5 text-muted-foreground" />}
            title="MCP Servers"
            wide
            items={mcpServers.map((item) => ({
              id: item.id,
              label: item.name,
              description: item.description,
              meta: item.category,
              iconNode: (
                <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-background shadow-xs">
                  <McpBrandIcon
                    brand={resolveMcpServerBrand(item, mcpRegistryServers)}
                    className="size-5"
                    logoUrl={item.logoUrl}
                  />
                </span>
              ),
            }))}
            selectedIds={draft.defaultMcpServerIds}
            onToggle={(id) =>
              setDraft((cur) => ({
                ...cur,
                defaultMcpServerIds: toggleId(cur.defaultMcpServerIds, id),
              }))
            }
          />

          <ResourceSelectorGroup
            icon={<Sparkles className="size-3.5 text-muted-foreground" />}
            title="Skills"
            wide
            items={skills.map((item) => ({
              id: item.id,
              label: item.name,
              description: item.description,
              meta: `${item.category} · v${item.version}`,
              iconNode: <SkillCardIcon skill={item} className="size-9 shrink-0" />,
            }))}
            selectedIds={draft.defaultSkillIds}
            onToggle={(id) =>
              setDraft((cur) => ({
                ...cur,
                defaultSkillIds: toggleId(cur.defaultSkillIds, id),
              }))
            }
          />

          <ResourceSelectorGroup
            icon={<Database className="size-3.5 text-muted-foreground" />}
            title="Vector Databases"
            wide
            items={vectorDatabases.map((item) => ({
              id: item.id,
              label: item.name,
              description: item.description,
              meta: item.provider,
              iconNode: (
                <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  <Database className="size-4" />
                </span>
              ),
            }))}
            selectedIds={draft.defaultKnowledgeSourceIds}
            onToggle={(id) =>
              setDraft((cur) => ({
                ...cur,
                defaultKnowledgeSourceIds: toggleId(cur.defaultKnowledgeSourceIds, id),
              }))
            }
          />

          <div className="space-y-2 rounded-md border p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <BrainCircuit className="size-3.5 text-muted-foreground" />
              Durable Memory
            </div>
            <select
              id="profile-memory"
              aria-label="Durable Memory"
              value={draft.defaultMemoryId ?? ""}
              onChange={(event) =>
                setDraft((cur) => ({
                  ...cur,
                  defaultMemoryId: event.target.value || null,
                }))
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <option value="">None (use Harness default or create fresh)</option>
              {memories.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.displayName} ({item.status})
                </option>
              ))}
            </select>
          </div>
        </div>
      </EntitySheet>

      {deleteTarget ? (
        <DeleteEntitySheet
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          title="Delete Persona"
          description={<>Delete Agent Persona <strong>{deleteTarget.name}</strong>.</>}
          entityName={deleteTarget.name}
          confirmLabel="Delete Persona"
          deleting={deleteMutation.isPending}
          onConfirm={() => deleteMutation.mutate(deleteTarget.id)}
          {...(deleteMutation.error instanceof Error ? { error: deleteMutation.error.message } : {})}
          impactDescription="Existing running Agents keep their current configuration and are not interrupted."
        />
      ) : null}
    </div>
  );
}
