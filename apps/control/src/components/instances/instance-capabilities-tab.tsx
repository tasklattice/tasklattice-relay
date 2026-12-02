import { useEffect, useState } from "react";
import { hindsightCodingSkillId } from "@tali/contracts";
import type {
  AgentInstanceCapabilityView,
  AgentProtocolView,
  Instance as Agent,
} from "@tali/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  BrainCircuit,
  Database,
  Eye,
  FileText,
  Pencil,
  Plug,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { InstanceEffectiveAccessPreview } from "@/components/access/instance-effective-access-preview";
import {
  McpBrandIcon,
  resolveMcpServerBrand,
} from "@/components/mcp/mcp-brand-icon";
import { EntitySheet } from "@/components/shared/entity-sheet";
import { ResourceSelectorGroup } from "@/components/shared/resource-selector-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastTitle,
} from "@/components/ui/toast";
import { SkillCardIcon } from "@/routes/$projectId/skills";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { useCurrentProjectId, useProject } from "@/hooks/use-project";
import { DetailCardHeader } from "./instance-detail-shared";
import { InstanceResourceSection } from "./instance-detail-layout";
import { InstanceInstructionsDialog } from "./instance-instructions-dialog";

const NATIVE_MEMORY_VALUE = "__native__";

function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
}

function EmptyCapability({ label }: { label: string }) {
  return (
    <p className="text-xs leading-5 text-muted-foreground">
      No {label} attached
    </p>
  );
}

export function InstanceCapabilitiesTab({
  agent,
}: {
  agent: Agent;
  capabilities?: AgentInstanceCapabilityView;
  protocol?: AgentProtocolView | undefined;
}) {
  const projectId = useCurrentProjectId();
  const { currentProject } = useProject();
  const canEditCapabilities =
    currentProject?.effectiveCapabilities.includes(
      "CAP_AGENT_INSTANCE_CREATE",
    ) ?? false;
  const scope = useProjectQueryScope();
  const queryClient = useQueryClient();
  const catalog = useQuery({
    queryKey: scope.key("resource-catalog"),
    queryFn: api.getResourceCatalog,
  });
  const memoriesQuery = useQuery({
    queryKey: scope.key("memories", "instance-capabilities"),
    queryFn: () => api.listMemories({ limit: 100 }),
  });

  const editableSkillIds = (agent.skillIds ?? []).filter(
    (id) => id !== hindsightCodingSkillId,
  );
  const currentMcpIds = agent.mcpServerIds ?? [];
  const currentVectorDbIds = agent.knowledgeSourceIds ?? [];
  const currentMemoryValue = agent.durableMemoryId ?? NATIVE_MEMORY_VALUE;

  const [editOpen, setEditOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [selectedSkillIds, setSelectedSkillIds] =
    useState<string[]>(editableSkillIds);
  const [selectedMcpIds, setSelectedMcpIds] =
    useState<string[]>(currentMcpIds);
  const [selectedVectorDbIds, setSelectedVectorDbIds] =
    useState<string[]>(currentVectorDbIds);
  const [selectedMemoryValue, setSelectedMemoryValue] =
    useState<string>(currentMemoryValue);

  const persona = catalog.data?.specializations.find(
    (item) => item.id === agent.specializationId,
  );
  const managedBy =
    persona?.name ?? (agent.specializationId ? agent.specializationId : "Custom");

  useEffect(() => {
    if (!editOpen) {
      setSelectedSkillIds(
        (agent.skillIds ?? []).filter((id) => id !== hindsightCodingSkillId),
      );
      setSelectedMcpIds(agent.mcpServerIds ?? []);
      setSelectedVectorDbIds(agent.knowledgeSourceIds ?? []);
      setSelectedMemoryValue(agent.durableMemoryId ?? NATIVE_MEMORY_VALUE);
    }
  }, [
    agent.durableMemoryId,
    agent.knowledgeSourceIds,
    agent.mcpServerIds,
    agent.skillIds,
    editOpen,
  ]);

  const publishedSkills = (catalog.data?.skills ?? []).filter(
    (skill) =>
      skill.status === "PUBLISHED" && skill.id !== hindsightCodingSkillId,
  );
  const catalogMcpServers = catalog.data?.mcpServers ?? [];
  const catalogMcpRegistry = catalog.data?.mcpRegistryServers ?? [];
  const catalogVectorDatabases = catalog.data?.vectorDatabases ?? [];

  const selectableMemories = (memoriesQuery.data?.items ?? []).filter(
    (mem) =>
      mem.id === agent.durableMemoryId ||
      ((mem.status === "ready" || mem.status === "unbound") &&
        !mem.activeBinding),
  );

  const [toast, setToast] = useState<{
    open: boolean;
    title: string;
    description: string;
    tone?: "default" | "error";
  }>({ open: false, title: "", description: "" });

  const updateCapabilities = useMutation({
    mutationFn: () =>
      api.updateAgentCapabilities(agent.id, {
        skillIds: selectedSkillIds,
        mcpServerIds: selectedMcpIds,
        knowledgeSourceIds: selectedVectorDbIds,
        durableMemoryId:
          selectedMemoryValue === NATIVE_MEMORY_VALUE
            ? null
            : selectedMemoryValue,
      }),
    onSuccess: async (result) => {
      setEditOpen(false);
      setToast({
        open: true,
        title: "Capabilities saved",
        description: result.reloadScheduled
          ? "Syncing Skills & MCP Servers to the running Sandbox in the background."
          : "Bound capabilities have been updated.",
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: scope.key("agent", agent.id),
        }),
        queryClient.invalidateQueries({ queryKey: scope.key("agents") }),
        queryClient.invalidateQueries({ queryKey: scope.key("memories") }),
      ]);
    },
  });

  const reloadSkills = useMutation({
    mutationFn: () => api.reloadAgentSkills(agent.id),
    onSuccess: async () => {
      setToast({
        open: true,
        title: "Runtime sync triggered",
        description:
          "Syncing bound Skills & MCP Servers to the running Sandbox in the background.",
      });
      await queryClient.invalidateQueries({
        queryKey: scope.key("agent", agent.id),
      });
    },
    onError: (error) => {
      setToast({
        open: true,
        title: "Runtime sync failed",
        description:
          error instanceof Error ? error.message : "Failed to trigger runtime sync.",
        tone: "error",
      });
    },
  });

  const skills = (agent.skillIds ?? []).map(
    (id) =>
      catalog.data?.skills.find((item) => item.id === id) ?? {
        id,
        name: id,
        description: "Catalog details unavailable.",
        version: undefined,
      },
  );
  const mcpServers = (agent.mcpServerIds ?? []).map(
    (id) =>
      catalog.data?.mcpServers.find((item) => item.id === id) ?? {
        id,
        name: id,
        status: "UNCHECKED" as const,
        tools: undefined,
        transport: undefined,
      },
  );
  const knowledgeBases = (agent.knowledgeSourceIds ?? []).map(
    (id) =>
      catalog.data?.vectorDatabases.find((item) => item.id === id) ?? {
        id,
        name: id,
        description: "Catalog details unavailable.",
        provider: undefined,
      },
  );
  const boundMemory = agent.durableMemoryId
    ? memoriesQuery.data?.items.find((item) => item.id === agent.durableMemoryId)
    : undefined;

  return (
    <div
      role="tabpanel"
      aria-label="Tools & Knowledge"
      className="space-y-5 pt-5"
    >
      <Card variant="data" className="@container/resources">
        <DetailCardHeader
          title="Bound tools & knowledge"
          action={
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  !canEditCapabilities ||
                  agent.status !== "READY" ||
                  reloadSkills.isPending
                }
                onClick={() => reloadSkills.mutate()}
              >
                <RefreshCw
                  className={
                    reloadSkills.isPending
                      ? "size-3.5 animate-spin"
                      : "size-3.5"
                  }
                />
                {reloadSkills.isPending ? "Syncing…" : "Sync Runtime"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canEditCapabilities}
                onClick={() => {
                  setSelectedSkillIds(editableSkillIds);
                  setSelectedMcpIds(currentMcpIds);
                  setSelectedVectorDbIds(currentVectorDbIds);
                  setSelectedMemoryValue(currentMemoryValue);
                  updateCapabilities.reset();
                  setEditOpen(true);
                }}
              >
                <Pencil className="size-3.5" /> Edit Capabilities
              </Button>
            </div>
          }
        />

        <InstanceResourceSection
          id="system-prompt"
          title="System Prompt"
          icon={FileText}
        >
          <div className="space-y-3">
            <pre className="line-clamp-4 whitespace-pre-wrap break-words rounded-md border bg-muted/25 px-3.5 py-3 font-mono text-xs leading-5 text-foreground/90">
              {agent.systemPrompt || "No system prompt attached."}
            </pre>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                {agent.specializationId && agent.specializationId !== "custom"
                  ? `Persona: ${managedBy}`
                  : "Custom prompt"}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs"
                disabled={!agent.systemPrompt}
                onClick={() => setPromptOpen(true)}
              >
                <Eye className="size-3.5" />
                Full prompt
              </Button>
            </div>
          </div>
        </InstanceResourceSection>

        <InstanceResourceSection id="skills" title="Skills" icon={Sparkles}>
          {skills.length ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {skills.map((skill) => {
                const fullSkill = catalog.data?.skills.find(
                  (item) => item.id === skill.id,
                );
                return (
                  <article
                    key={skill.id}
                    className="flex items-start gap-3 rounded-lg border bg-card p-3"
                  >
                    {fullSkill ? (
                      <SkillCardIcon
                        skill={fullSkill}
                        className="size-9 shrink-0"
                      />
                    ) : (
                      <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-violet-500/10 text-violet-600 dark:text-violet-400">
                        <Sparkles className="size-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="truncate text-sm font-medium">
                          {skill.name}
                        </h4>
                        {skill.version ? (
                          <Badge
                            variant="secondary"
                            className="h-5 shrink-0 px-1.5 font-mono text-[10px]"
                          >
                            v{skill.version}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                        {skill.description}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyCapability label="Skills" />
          )}
        </InstanceResourceSection>

        <InstanceResourceSection
          id="mcp-servers"
          title="MCP Servers"
          icon={Plug}
        >
          {mcpServers.length ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {mcpServers.map((server) => {
                const fullServer = catalogMcpServers.find(
                  (item) => item.id === server.id,
                );
                const connected = server.status === "HEALTHY";
                return (
                  <article
                    key={server.id}
                    className="flex items-start gap-3 rounded-lg border bg-card p-3"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-background shadow-xs">
                      {fullServer ? (
                        <McpBrandIcon
                          brand={resolveMcpServerBrand(
                            fullServer,
                            catalogMcpRegistry,
                          )}
                          className="size-5"
                          logoUrl={fullServer.logoUrl}
                        />
                      ) : (
                        <Plug className="size-4 text-muted-foreground" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="truncate text-sm font-medium">
                          {server.name}
                        </h4>
                        <Badge
                          variant="outline"
                          className={cn(
                            "h-5 shrink-0 border-transparent px-1.5 text-[10px]",
                            connected
                              ? "bg-success-surface text-success"
                              : "bg-muted text-muted-foreground",
                          )}
                        >
                          <span
                            className={cn(
                              "size-1.5 rounded-full",
                              connected ? "bg-success" : "bg-muted-foreground",
                            )}
                          />
                          {connected
                            ? "Connected"
                            : server.status === "UNAVAILABLE"
                              ? "Unavailable"
                              : server.status === "UNCHECKED"
                                ? "Not checked"
                                : "Disconnected"}
                        </Badge>
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {server.transport ?? "http"}
                        {Array.isArray(server.tools)
                          ? ` · ${server.tools.length} tools`
                          : ""}
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <EmptyCapability label="MCP Servers" />
          )}
          <InstanceEffectiveAccessPreview agent={agent} />
        </InstanceResourceSection>

        <InstanceResourceSection
          id="vector-databases"
          title="Vector Databases"
          icon={Database}
        >
          {knowledgeBases.length ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {knowledgeBases.map((source) => (
                <article
                  key={source.id}
                  className="flex items-start gap-3 rounded-lg border bg-card p-3"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-sky-500/10 text-sky-600 dark:text-sky-400">
                    <Database className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="truncate text-sm font-medium">
                        {source.name}
                      </h4>
                      {source.provider ? (
                        <Badge
                          variant="secondary"
                          className="h-5 shrink-0 px-1.5 font-mono text-[10px]"
                        >
                          {source.provider.toUpperCase()}
                        </Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted-foreground">
                      {source.description}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <EmptyCapability label="Vector Databases" />
          )}
        </InstanceResourceSection>

        <InstanceResourceSection id="memory" title="Memory" icon={BrainCircuit}>
          {agent.durableMemoryId ? (
            <div className="space-y-3">
              <div>
                <h4 className="text-sm font-medium">
                  {boundMemory?.displayName ?? "Durable Memory"}
                </h4>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Bound through Relay with scoped recall and asynchronous
                  retain.
                </p>
              </div>
              <Link
                to="/$projectId/memory/$memoryId"
                params={{ projectId, memoryId: agent.durableMemoryId }}
                className="inline-flex items-center text-xs font-medium text-link hover:underline"
              >
                Open retained Memory
              </Link>
            </div>
          ) : agent.memory ? (
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-medium">Native memory</h4>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Persistent text notes inside this Instance.
                </p>
              </div>
              <dl className="grid gap-4 border-t pt-3 text-xs @xl/resources:grid-cols-3">
                <div className="space-y-1">
                  <dt className="text-muted-foreground">Citations</dt>
                  <dd className="font-medium capitalize">
                    {agent.memory.citations}
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-muted-foreground">Scope</dt>
                  <dd className="font-medium">Instance sandbox</dd>
                </div>
                <div className="space-y-1">
                  <dt className="text-muted-foreground">Session recall</dt>
                  <dd className="font-medium">Not indexed</dd>
                </div>
              </dl>
              <Link
                to="/$projectId/memory"
                params={{ projectId }}
                className="inline-flex items-center text-xs font-medium text-link hover:underline"
              >
                Manage Memory
              </Link>
            </div>
          ) : (
            <EmptyCapability label="Memory" />
          )}
        </InstanceResourceSection>
      </Card>

      <EntitySheet
        open={editOpen}
        onOpenChange={(open) => {
          if (!updateCapabilities.isPending) setEditOpen(open);
        }}
        title="Edit Capabilities"
        description="Bind or unbind Skills, MCP Servers, Vector Databases, and Memory for this Agent."
        width="xl"
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              disabled={updateCapabilities.isPending}
              onClick={() => setEditOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="create"
              disabled={updateCapabilities.isPending}
              onClick={() => updateCapabilities.mutate()}
            >
              {updateCapabilities.isPending ? "Saving & Applying…" : "Save & Apply"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {updateCapabilities.error ? (
            <p
              role="alert"
              className="border-l-2 border-destructive bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {updateCapabilities.error.message}
            </p>
          ) : null}

          <ResourceSelectorGroup
            icon={<Plug className="size-3.5 text-muted-foreground" />}
            title="MCP Servers"
            wide
            items={catalogMcpServers.map((item) => ({
              id: item.id,
              label: item.name,
              description: item.description || `${item.transport} · ${item.tools.length} tools`,
              meta: `${item.category} · ${item.tools.length} tools`,
              iconNode: (
                <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-background shadow-xs">
                  <McpBrandIcon
                    brand={resolveMcpServerBrand(item, catalogMcpRegistry)}
                    className="size-5"
                    logoUrl={item.logoUrl}
                  />
                </span>
              ),
            }))}
            selectedIds={selectedMcpIds}
            onToggle={(id) => setSelectedMcpIds((cur) => toggleId(cur, id))}
          />

          <ResourceSelectorGroup
            icon={<Sparkles className="size-3.5 text-muted-foreground" />}
            title="Skills"
            wide
            items={publishedSkills.map((item) => ({
              id: item.id,
              label: item.name,
              description: item.description,
              meta: `${item.category} · v${item.version}`,
              iconNode: <SkillCardIcon skill={item} className="size-9 shrink-0" />,
            }))}
            selectedIds={selectedSkillIds}
            onToggle={(id) => setSelectedSkillIds((cur) => toggleId(cur, id))}
          />

          <ResourceSelectorGroup
            icon={<Database className="size-3.5 text-muted-foreground" />}
            title="Vector Databases"
            wide
            items={catalogVectorDatabases.map((item) => ({
              id: item.id,
              label: item.name,
              description: item.description,
              meta: item.provider.toUpperCase(),
              iconNode: (
                <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-sky-500/10 text-sky-600 dark:text-sky-400">
                  <Database className="size-4" />
                </span>
              ),
            }))}
            selectedIds={selectedVectorDbIds}
            onToggle={(id) => setSelectedVectorDbIds((cur) => toggleId(cur, id))}
          />

          <div className="space-y-2.5 rounded-lg border p-4">
            <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
              <BrainCircuit className="size-3.5 text-muted-foreground" />
              Memory
            </div>
            <Select
              value={selectedMemoryValue}
              onValueChange={setSelectedMemoryValue}
            >
              <SelectTrigger id="cap-edit-memory" className="h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NATIVE_MEMORY_VALUE}>
                  Native Memory (unbind Durable Memory)
                </SelectItem>
                {selectableMemories.map((mem) => (
                  <SelectItem key={mem.id} value={mem.id}>
                    {mem.displayName} ({mem.status})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </EntitySheet>
      <InstanceInstructionsDialog
        managedBy={managedBy}
        prompt={agent.systemPrompt}
        open={promptOpen}
        onOpenChange={setPromptOpen}
      />
      <Toast
        open={toast.open}
        onOpenChange={(open) => setToast((cur) => ({ ...cur, open }))}
        className={
          toast.tone === "error"
            ? "border-destructive/40 bg-card"
            : undefined
        }
      >
        <div>
          <ToastTitle>{toast.title}</ToastTitle>
          <ToastDescription>{toast.description}</ToastDescription>
        </div>
        <ToastClose />
      </Toast>
    </div>
  );
}
