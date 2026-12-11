import { useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import {
  getAgentPlatformDefinition,
  type AgentPlatformId,
  type HarnessServingMode,
  type KnowledgeSourceDefinition,
  type McpServerDefinition,
  type MemoryResourceView,
  type SkillDefinition,
} from "@tali/contracts";
import { useTranslation } from "react-i18next";
import {
  BrainCircuit,
  ChevronDown,
  CircleHelp,
  Cpu,
  Database,
  Info,
  Layers,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { nativeMemorySelection, supportsNativeMemoryPlatform, supportsDurableMemoryPlatform } from "./durable-memory-selection";
import { AgentSelect } from "@/components/agents/agent-select";
import type { HarnessCompatibility } from "@/components/agents/persona-harness-compatibility";
import { EmbeddingModelSetupNotice } from "@/components/providers/embedding-model-setup-notice";
import { agentPlatformPresentations } from "@/lib/agent-platforms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  MultiSelectCombobox,
  type MultiSelectOption,
} from "@/components/ui/multi-select-combobox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentProjectId } from "@/hooks/use-project";
import { cn } from "@/lib/utils";
import { SpecializationIcon } from "./specialization-selector";
import { BLANK_PERSONA, BLANK_PERSONA_ID, type Specialization, type SpecializationId } from "./specializations";
import { SystemPromptViewer } from "./system-prompt-viewer";

const SERVING_MODE_META: Record<
  HarnessServingMode,
  { label: string; hint: string }
> = {
  interactive: { label: "Interactive", hint: "TUI console" },
  service: { label: "Service", hint: "A2A & HTTP API" },
  hybrid: { label: "Hybrid", hint: "API + TUI console" },
};

export function AgentFoundationStep({
  agentPlatform,
  compatibilityByPlatform,
  durableMemories,
  durableMemoriesLoading,
  durableMemoryAvailable,
  durableMemoryFeatureEnabled,
  durableMemoryId,
  embeddingModelsError,
  embeddingModelsPending,
  canManageProject,
  name,
  onAgentPlatformChange,
  onDurableMemoryIdChange,
  onRegenerateName,
  onServingModeChange,
  servingMode,
}: {
  agentPlatform: AgentPlatformId;
  compatibilityByPlatform?: Partial<Record<AgentPlatformId, HarnessCompatibility>>;
  durableMemories: readonly MemoryResourceView[];
  durableMemoriesLoading: boolean;
  durableMemoryAvailable: boolean;
  durableMemoryFeatureEnabled: boolean;
  durableMemoryId: string;
  embeddingModelsError: Error | null | undefined;
  embeddingModelsPending: boolean;
  canManageProject: boolean;
  name: string;
  onAgentPlatformChange: (value: AgentPlatformId) => void;
  onDurableMemoryIdChange: (memoryId: string) => void;
  onRegenerateName: () => void;
  onServingModeChange: (value: HarnessServingMode) => void;
  servingMode: HarnessServingMode;
}) {
  const projectId = useCurrentProjectId();
  const { t } = useTranslation("createInstance");
  const supportedModes =
    getAgentPlatformDefinition(agentPlatform).capabilities.supportedModes;

  return (
    <Card>
      <CardHeader className="border-b pb-4">
        <CardTitle>{t("agentFoundation.title")}</CardTitle>
        <CardDescription>{t("agentFoundation.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="instance-agent" required className="inline-flex items-center gap-1.5">
            <Cpu className="size-3.5 text-sky-600 dark:text-sky-400" />
            Harness
          </Label>
          <AgentSelect
            id="instance-agent"
            required
            value={agentPlatform}
            onValueChange={onAgentPlatformChange}
            {...(compatibilityByPlatform ? { compatibilityByPlatform } : {})}
          />
        </div>

        <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/25 px-3.5 py-2.5">
          <div className="min-w-0">
            <span className="block text-[11px] text-muted-foreground">Auto-generated Agent Name</span>
            <code className="block truncate font-mono text-xs font-medium text-foreground">
              {name}
            </code>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            aria-label="Regenerate Agent name"
            title="Regenerate name"
            onClick={onRegenerateName}
          >
            <RefreshCw className="size-3.5" />
          </Button>
        </div>

        {supportedModes.length > 1 ? (
          <div className="space-y-2 border-t pt-5">
            <Label id="instance-serving-mode-label" required>Mode</Label>
            <div
              role="radiogroup"
              aria-labelledby="instance-serving-mode-label"
              className="grid grid-cols-3 gap-2"
            >
              {supportedModes.map((mode) => {
                const selected = servingMode === mode;
                const meta = SERVING_MODE_META[mode];
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onServingModeChange(mode)}
                    className={cn(
                      "flex flex-col items-start gap-0.5 rounded-md border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      selected
                        ? "border-primary bg-primary/[0.06] text-foreground"
                        : "border-border bg-background text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                    )}
                  >
                    <span className="text-sm font-medium text-foreground">
                      {meta.label}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {meta.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="border-t pt-5">
          <MemoryCapabilityRow
            agentPlatform={agentPlatform}
            durableMemories={durableMemories}
            durableMemoriesLoading={durableMemoriesLoading}
            durableMemoryAvailable={durableMemoryAvailable}
            durableMemoryFeatureEnabled={durableMemoryFeatureEnabled}
            durableMemoryId={durableMemoryId}
            embeddingModelsError={embeddingModelsError}
            embeddingModelsPending={embeddingModelsPending}
            canManageProject={canManageProject}
            onDurableMemoryIdChange={onDurableMemoryIdChange}
            projectId={projectId}
          />
        </div>
      </CardContent>
    </Card>
  );
}

function skillOption(skill: SkillDefinition): MultiSelectOption {
  return {
    value: skill.id,
    label: skill.name,
    description: skill.description,
    meta: `${skill.category} · v${skill.version}`,
  };
}

function mcpStatus(server: McpServerDefinition): string {
  if (server.status === "HEALTHY") return "Connected";
  if (server.status === "PERMISSION_REQUIRED") return "Permission required";
  if (server.status === "UNAVAILABLE") return "Unavailable";
  return "Not connected";
}

function mcpStatusTone(
  server: McpServerDefinition,
): "danger" | "neutral" | "success" | "warning" {
  if (server.status === "HEALTHY") return "success";
  if (server.status === "PERMISSION_REQUIRED") return "warning";
  if (server.status === "UNAVAILABLE") return "danger";
  return "neutral";
}

export function ToolboxStep({
  nativeToolsOnly = false,
  supportsKnowledgeSources = true,
  compatibilityByPlatform,
  canManageProject,
  customSystemPrompt,
  embeddingModelReady,
  embeddingModelsError,
  embeddingModelsPending,
  knowledgeSources,
  mcpServers,
  onCustomSystemPromptChange,
  onKnowledgeSourceIdsChange,
  onMcpServerIdsChange,
  onSkillIdsChange,
  onSpecializationChange,
  onSystemPromptChange,
  selectedKnowledgeSourceIds,
  selectedMcpServerIds,
  selectedSkillIds,
  skills,
  specialization,
  specializations,
  systemPrompt,
}: {
  nativeToolsOnly?: boolean;
  supportsKnowledgeSources?: boolean;
  compatibilityByPlatform?: Partial<Record<AgentPlatformId, HarnessCompatibility>>;
  canManageProject: boolean;
  customSystemPrompt: string;
  embeddingModelReady: boolean;
  embeddingModelsError: Error | null | undefined;
  embeddingModelsPending: boolean;
  knowledgeSources: readonly KnowledgeSourceDefinition[];
  mcpServers: readonly McpServerDefinition[];
  onCustomSystemPromptChange: (value: string) => void;
  onKnowledgeSourceIdsChange: (ids: string[]) => void;
  onMcpServerIdsChange: (ids: string[]) => void;
  onSkillIdsChange: (ids: string[]) => void;
  onSpecializationChange: (id: SpecializationId) => void;
  onSystemPromptChange: (value: string) => void;
  selectedKnowledgeSourceIds: readonly string[];
  selectedMcpServerIds: readonly string[];
  selectedSkillIds: readonly string[];
  skills: readonly SkillDefinition[];
  specialization: Specialization;
  specializations: readonly Specialization[];
  systemPrompt: string;
}) {
  const projectId = useCurrentProjectId();
  const { t } = useTranslation("createInstance");
  const [promptOpen, setPromptOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const skillOptions = skills
    .filter((skill) => skill.status === "PUBLISHED")
    .map(skillOption);
  const mcpOptions: MultiSelectOption[] = mcpServers.map((server) => ({
    value: server.id,
    label: server.name,
    description: `${server.transport} · ${server.tools.length} tools`,
    meta: mcpStatus(server),
    metaTone: mcpStatusTone(server),
    disabled: server.status === "UNAVAILABLE",
  }));
  const knowledgeOptions: MultiSelectOption[] = knowledgeSources.map((source) => ({
    value: source.id,
    label: source.name,
    description: source.description,
    meta: source.status === "REGISTERED"
      ? source.provider.toUpperCase()
      : "Unavailable",
    metaTone: source.status === "REGISTERED" ? "success" : "neutral",
    disabled: !embeddingModelReady || source.status === "UNAVAILABLE",
  }));
  const incompleteMcpServers = selectedMcpServerIds
    .map((id) => mcpServers.find((item) => item.id === id))
    .filter(
      (item): item is McpServerDefinition =>
        Boolean(item && item.status !== "HEALTHY"),
    );

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="border-b">
          <CardTitle>{t("toolbox.title")}</CardTitle>
          <CardDescription>{t("toolbox.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="toolbox-preset" className="inline-flex items-center gap-1.5">
              <Layers className="size-3.5 text-indigo-600 dark:text-indigo-400" />
              Persona
            </Label>
            <Select
              value={specialization.id}
              onValueChange={(id) => onSpecializationChange(id as SpecializationId)}
            >
              <SelectTrigger
                id="toolbox-preset"
                className="h-auto min-h-11 w-full py-2"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={BLANK_PERSONA_ID} className="py-3">
                  <span className="flex items-center gap-2">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed text-xs text-muted-foreground">
                      —
                    </span>
                    <span>{BLANK_PERSONA.name}</span>
                  </span>
                </SelectItem>
                {specializations.map((item) => (
                  <SelectItem key={item.id} value={item.id} className="py-3">
                    <span className="flex items-center gap-2">
                      <SpecializationIcon specialization={item} />
                      <span>{item.name}</span>
                      {item.roleLabel ? (
                        <Badge variant="outline" className="h-4 px-1.5 text-[10px] font-normal">
                          {item.roleLabel}
                        </Badge>
                      ) : null}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs leading-5 text-muted-foreground">
              {specialization.description}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <p className="text-xs font-medium text-link">
                {nativeToolsOnly
                  ? "Native tools: read, write, edit and bash"
                  : supportsKnowledgeSources
                    ? `${selectedSkillIds.length} Skills · ${selectedMcpServerIds.length} MCP Servers · ${selectedKnowledgeSourceIds.length} Vector Databases`
                    : `${selectedSkillIds.length} Skills · ${selectedMcpServerIds.length} MCP Servers`}
              </p>
              {compatibilityByPlatform ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-muted-foreground">Compatible Harnesses:</span>
                  {agentPlatformPresentations.map((platform) => {
                    const compatible = compatibilityByPlatform[platform.id]?.compatible ?? true;
                    return (
                      <Badge
                        key={platform.id}
                        variant={compatible ? "secondary" : "outline"}
                        className={cn(
                          "h-5 px-1.5 text-[10px] font-normal",
                          !compatible && "text-muted-foreground/55 line-through",
                        )}
                      >
                        {platform.name}
                      </Badge>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-xs font-medium text-foreground">System Prompt</span>
              {specialization.id === BLANK_PERSONA_ID ? (
                <Badge variant={customSystemPrompt.trim() ? "secondary" : "outline"} className="h-5 px-1.5 text-[10px] font-normal">
                  {customSystemPrompt.trim() ? "Overridden" : "Blank"}
                </Badge>
              ) : systemPrompt !== specialization.systemPrompt ? (
                <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal">
                  Overridden
                </Badge>
              ) : (
                <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal">
                  Inherited from {specialization.name}
                </Badge>
              )}
              {specialization.id === "custom" && customSystemPrompt.trim().length < 10 ? (
                <span className="text-xs text-destructive">Required</span>
              ) : null}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setPromptOpen(true)}
            >
              <Pencil />
              {(specialization.id === BLANK_PERSONA_ID
                ? Boolean(customSystemPrompt.trim())
                : systemPrompt !== specialization.systemPrompt)
                ? "Edit Override"
                : "Override"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {nativeToolsOnly ? (
        <Card>
          <CardHeader>
            <CardTitle>Native coding tools</CardTitle>
            <CardDescription>
              Read and edit files and run commands in the Instance workspace.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : <Card>
        <CardHeader className="border-b pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <CardTitle>Capabilities</CardTitle>
              <p className="text-xs text-muted-foreground">
                {specialization.id === BLANK_PERSONA_ID || specialization.id === "custom"
                  ? "Add Skills, MCP Servers, or Vector Databases as needed."
                  : `${specialization.name} supplies recommended starting capabilities. You can adjust any item.`}
              </p>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm">
                  <Plus /> Edit capabilities <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setSkillsOpen(true)}>
                  <Sparkles className="text-violet-600 dark:text-violet-400" /> Skills
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setMcpOpen(true)}>
                  <Plug className="text-amber-600 dark:text-amber-400" /> MCP Servers
                </DropdownMenuItem>
                {supportsKnowledgeSources ? (
                  <DropdownMenuItem
                    disabled={!embeddingModelReady}
                    onSelect={() => setKnowledgeOpen(true)}
                  >
                    <Database className="text-sky-600 dark:text-sky-400" /> Vector Databases
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <CapabilityRow
            icon={<Sparkles className="size-4 text-violet-600 dark:text-violet-400" />}
            title="Skills"
            description="Reusable capability packages available to this Agent."
            open={skillsOpen}
            onOpenChange={setSkillsOpen}
            options={skillOptions}
            selectedIds={selectedSkillIds}
            onChange={onSkillIdsChange}
          />
          <CapabilityRow
            icon={<Plug className="size-4 text-amber-600 dark:text-amber-400" />}
            title="MCP Servers"
            description="Connected tools and external systems available to this Agent."
            open={mcpOpen}
            onOpenChange={setMcpOpen}
            options={mcpOptions}
            selectedIds={selectedMcpServerIds}
            onChange={onMcpServerIdsChange}
            footer={
              incompleteMcpServers.length ? (
                <p
                  role="alert"
                  className="flex flex-wrap items-center gap-2 border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning"
                >
                  <Info className="size-4" />
                  {incompleteMcpServers.map((item) => item.name).join(", ")} requires connection or access before this Agent is ready.
                  <Button
                    asChild
                    variant="link"
                    size="sm"
                    className="h-auto min-h-0 p-0 text-current"
                  >
                    <Link to="/$projectId/mcp-servers" params={{ projectId }}>
                      Connect or request access
                    </Link>
                  </Button>
                </p>
              ) : undefined
            }
          />
          {supportsKnowledgeSources ? (
            <CapabilityRow
              icon={<Database className="size-4 text-sky-600 dark:text-sky-400" />}
              title="Vector Databases"
              description="Approved sources the Agent can search for grounded answers."
              open={knowledgeOpen}
              onOpenChange={setKnowledgeOpen}
              options={knowledgeOptions}
              selectedIds={selectedKnowledgeSourceIds}
              onChange={onKnowledgeSourceIdsChange}
              footer={
                embeddingModelsPending ? (
                  <p className="text-xs text-muted-foreground">
                    Checking Project embedding model availability…
                  </p>
                ) : embeddingModelsError ? (
                  <p role="alert" className="text-xs text-destructive">
                    Embedding model availability could not be checked: {embeddingModelsError.message}
                  </p>
                ) : !embeddingModelReady ? (
                  <EmbeddingModelSetupNotice
                    canManageProject={canManageProject}
                    className="mt-2"
                    projectId={projectId}
                  />
                ) : undefined
              }
            />
          ) : null}
        </CardContent>
      </Card>}

      <SystemPromptViewer
        allowEmpty={specialization.id === BLANK_PERSONA_ID}
        defaultPrompt={specialization.systemPrompt}
        open={promptOpen}
        onApply={(nextPrompt) => {
          if (specialization.id === BLANK_PERSONA_ID || specialization.id === "custom") {
            onCustomSystemPromptChange(nextPrompt);
          } else {
            onSystemPromptChange(nextPrompt);
          }
        }}
        onOpenChange={setPromptOpen}
        presetName={specialization.name}
        prompt={
          specialization.id === BLANK_PERSONA_ID || specialization.id === "custom"
            ? customSystemPrompt
            : systemPrompt
        }
      />
    </div>
  );
}

function MemoryCapabilityRow({
  agentPlatform,
  durableMemories,
  durableMemoriesLoading,
  durableMemoryAvailable,
  durableMemoryFeatureEnabled,
  durableMemoryId,
  embeddingModelsError,
  embeddingModelsPending,
  canManageProject,
  onDurableMemoryIdChange,
  projectId,
}: {
  agentPlatform: AgentPlatformId;
  durableMemories: readonly MemoryResourceView[];
  durableMemoriesLoading: boolean;
  durableMemoryAvailable: boolean;
  durableMemoryFeatureEnabled: boolean;
  durableMemoryId: string;
  embeddingModelsError: Error | null | undefined;
  embeddingModelsPending: boolean;
  canManageProject: boolean;
  onDurableMemoryIdChange: (memoryId: string) => void;
  projectId: string;
}) {
  const supportsNative = supportsNativeMemoryPlatform(agentPlatform);
  const supportsDurable = durableMemoryAvailable && supportsDurableMemoryPlatform(agentPlatform);
  const usesDurable = supportsDurable && durableMemoryId !== nativeMemorySelection;
  const newMemoryValue = "new-memory";
  const sourceValue = durableMemoryId || newMemoryValue;

  return (
    <section aria-labelledby="agent-memory-title" className="rounded-md border p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <BrainCircuit className="size-3.5 text-violet-600 dark:text-violet-400" />
          <h3 id="agent-memory-title" className="text-sm font-semibold">Memory</h3>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                <CircleHelp className="size-3.5" /> Tips
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[min(90vw,22rem)] p-4">
              <h4 className="text-sm font-semibold">Memory tips</h4>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                {!supportsNative ? "Pi keeps its native sessions in this Instance workspace." : usesDurable
                  ? "Economy uses the Project's managed low-cost Memory defaults. A new Memory is prepared automatically unless you select an existing one."
                  : agentPlatform === "hermes" ? "Native keeps Hermes memory inside this Instance and does not enable Hindsight." : "Native keeps text memory in workspace files. It does not restore console conversations after a restart."}
              </p>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">
                {!supportsNative ? "Resume a conversation from the terminal. Project Memory is not enabled for this Agent." : usesDurable
                  ? "Durable Memory remains available after Instance deletion and can be attached to another supported Instance. Coding Agents load the bundled Hindsight MCP tools and Skill."
                  : "Native Memory is deleted with the Instance and cannot be attached to a replacement Agent."}
              </p>
              {usesDurable ? (
                <Button asChild variant="link" size="sm" className="mt-2 h-auto min-h-0 p-0">
                  <Link to="/$projectId/memory" params={{ projectId }}>Manage Memory</Link>
                </Button>
              ) : null}
            </PopoverContent>
          </Popover>
        </div>
        <Badge variant={usesDurable ? "secondary" : "outline"} className="font-normal">
          {usesDurable ? "Durable" : supportsNative ? "Native" : "Not available"}
        </Badge>
      </div>

      {supportsDurable ? (
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="durable-memory-selection">Memory source</Label>
            <Select
              value={sourceValue}
              onValueChange={(value) => onDurableMemoryIdChange(value === newMemoryValue ? "" : value)}
            >
              <SelectTrigger id="durable-memory-selection" className="min-h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={nativeMemorySelection}>Native Memory · no embedding required</SelectItem>
                <SelectItem value={newMemoryValue} disabled={durableMemoriesLoading}>New Durable Memory · automatic</SelectItem>
                {durableMemories.map((item) => {
                  const inUse = Boolean(item.activeBinding);

                  return (
                    <SelectItem
                      key={item.id}
                      value={item.id}
                      disabled={inUse}
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {item.displayName}
                      </span>
                      <Badge
                        variant="outline"
                        className="ml-auto shrink-0 font-normal"
                      >
                        {inUse ? "In use · detach first" : "Available"}
                      </Badge>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>{usesDurable ? "Capture policy" : "Storage"}</Label>
            <div
              aria-label={usesDurable ? "Economy capture policy, lowest cost" : "Native Memory in the Sandbox"}
              className="flex min-h-11 items-center justify-between gap-3 rounded-md border bg-muted/10 px-3"
            >
              <span className="text-sm font-medium">{usesDurable ? "Economy" : "Native text Memory"}</span>
              <Badge variant="outline" className="font-normal">{usesDurable ? "Lowest cost" : "No embedding"}</Badge>
            </div>
          </div>
        </div>
      ) : supportsNative ? (
        <div className="mt-3 space-y-3">
          <p className="text-xs leading-5 text-muted-foreground">
            This Agent will use its native files and sessions inside its Sandbox.
            Native Memory is removed with the Instance and cannot be reattached.
          </p>
          {embeddingModelsPending ? (
            <p className="text-xs text-muted-foreground">Checking Project embedding models…</p>
          ) : embeddingModelsError ? (
            <p role="alert" className="text-xs text-destructive">
              Embedding readiness could not be checked: {embeddingModelsError.message}
            </p>
          ) : durableMemoryFeatureEnabled && supportsDurableMemoryPlatform(agentPlatform) ? (
            <EmbeddingModelSetupNotice
              canManageProject={canManageProject}
              className="mt-3"
              projectId={projectId}
            />
          ) : null}
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">
          Memory is not available for this Agent definition.
        </p>
      )}
    </section>
  );
}

export function CapabilityRow({
  description,
  footer,
  icon,
  maxSelected,
  onChange,
  onOpenChange,
  open,
  options,
  selectedIds,
  title,
}: {
  description: string;
  footer?: ReactNode;
  icon: ReactNode;
  maxSelected?: number;
  onChange: (ids: string[]) => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  options: readonly MultiSelectOption[];
  selectedIds: readonly string[];
  title: string;
}) {
  const selected = selectedIds
    .map((id) => options.find((option) => option.value === id))
    .filter((option): option is MultiSelectOption => Boolean(option));
  const resolvedSelectedIds = selected.map((option) => option.value);
  return (
    <Collapsible
      open={open}
      onOpenChange={onOpenChange}
      className="rounded-md border"
    >
      <div className="flex min-h-20 items-start gap-3 px-4 py-3">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-md bg-primary/10 text-link">
          {icon}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{title}</h3>
            <Badge variant="outline" className="font-normal">
              {selected.length} selected
            </Badge>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          {selected.length ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {selected.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-primary/10 px-2.5 text-xs font-medium text-link hover:bg-primary/15"
                  onClick={() =>
                    onChange(
                      resolvedSelectedIds.filter((id) => id !== option.value),
                    )
                  }
                >
                  {option.label}
                  <X className="size-3" />
                  <span className="sr-only">Remove</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">None selected</p>
          )}
        </div>
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={`${open ? "Collapse" : "Expand"} ${title}`}
          >
            <ChevronDown
              className={cn(
                "transition-transform motion-reduce:transition-none",
                open && "rotate-180",
              )}
            />
          </Button>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent className="border-t bg-muted/10 p-4">
        <MultiSelectCombobox
          ariaLabel={`Select ${title}`}
          emptyMessage={`No ${title.toLowerCase()} match`}
          {...(maxSelected !== undefined ? { maxSelected } : {})}
          noOptionsMessage={`No ${title} are available in this Project.`}
          onValueChange={onChange}
          options={options}
          placeholder={`Select ${title.toLowerCase()}…`}
          searchPlaceholder={`Search ${title.toLowerCase()}…`}
          value={resolvedSelectedIds}
        />
        {footer ? <div className="mt-3">{footer}</div> : null}
      </CollapsibleContent>
    </Collapsible>
  );
}
