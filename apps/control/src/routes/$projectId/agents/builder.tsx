import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  agentPlatforms,
  getAgentPlatformDefinition,
  type AgentBudgetConfiguration,
  type AgentGardenEntry,
  type AgentPlatformId,
  type HarnessServingMode,
  type McpServerDefinition,
} from "@tali/contracts";
import { z } from "zod";
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Code2,
  Database,
  FlaskConical,
  KeyRound,
  Layers,
  LoaderCircle,
  Pencil,
  Plug,
  Plus,
  Route as RouteIcon,
  Save,
  ShieldCheck,
  Sparkles,
  Waypoints,
} from "lucide-react";
import { AgentGardenIcon } from "@/components/agent-garden/agent-garden-icon";
import {
  AgentBudgetFields,
  DEFAULT_AGENT_BUDGET,
  formatBudgetSummary,
  validateAgentBudgetDraft,
} from "@/components/agents/agent-budget-step";
import { CapabilityRow } from "@/components/agents/agent-creation-steps";
import { AgentPlatformIcon } from "@/components/agents/agent-platform-icon";
import { GuardrailsPolicyPicker } from "@/components/agents/guardrails-policy-picker";
import { SystemPromptViewer } from "@/components/agents/system-prompt-viewer";
import { PageHeader } from "@/components/layout/page-header";
import { CreationFlow, type CreationStep } from "@/components/shared/creation-flow";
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiSelectCombobox } from "@/components/ui/multi-select-combobox";
import type { MultiSelectOption } from "@/components/ui/multi-select-options";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentProjectId } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/$projectId/agents/builder")({
  validateSearch: z.object({
    cardId: z.string().trim().min(1).max(160).optional(),
  }),
  component: AgentStudioBuilder,
});

const NONE_SELECT_VALUE = "__none__";
const DEFAULT_SELECT_VALUE = "__default__";

function studioSteps(t: TFunction<"studio">): readonly CreationStep[] {
  return [
    { label: t("identity"), description: t("harnessCardMetadata") },
    { label: t("toolbox"), description: t("personaPromptCapabilities") },
    { label: t("governance"), description: t("accessRuntimeGuardrails") },
    { label: t("modelBudget"), description: t("routingSpendQuotas") },
  ];
}

const STUDIO_HARNESS_IDS = ["codex", "claude"] as const;
const studioHarnesses = agentPlatforms.filter((p) =>
  (STUDIO_HARNESS_IDS as readonly string[]).includes(p.id),
);

function defaultStudioServingMode(platform: AgentPlatformId): HarnessServingMode {
  const supported = getAgentPlatformDefinition(platform).capabilities
    .supportedModes as readonly HarnessServingMode[];
  if (supported.includes("service")) return "service";
  if (supported.includes("hybrid")) return "hybrid";
  return getAgentPlatformDefinition(platform).capabilities.defaultMode;
}

function mcpStatusLabel(server: McpServerDefinition, t: TFunction<"studio">): string {
  if (server.status === "HEALTHY") return t("connected");
  if (server.status === "PERMISSION_REQUIRED") return t("permissionRequired");
  if (server.status === "UNAVAILABLE") return t("unavailable");
  return t("notConnected");
}

function mcpStatusTone(
  server: McpServerDefinition,
): "danger" | "neutral" | "success" | "warning" {
  if (server.status === "HEALTHY") return "success";
  if (server.status === "PERMISSION_REQUIRED") return "warning";
  if (server.status === "UNAVAILABLE") return "danger";
  return "neutral";
}

function parseJsonStringArray(raw?: string): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

function AgentStudioBuilder() {
  const { t } = useTranslation("studio");
  const steps = studioSteps(t);
  const formatting = usePlatformFormatting();
  const projectId = useCurrentProjectId();
  const permissions = useProjectPermissions();
  const scope = useProjectQueryScope();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = Route.useSearch();
  const editingCardId = search.cardId;

  const [step, setStep] = useState(0);

  // Form state
  const [agentPlatform, setAgentPlatform] = useState<AgentPlatformId>("codex");
  const [servingMode, setServingMode] = useState<HarnessServingMode>(() =>
    defaultStudioServingMode("codex"),
  );
  const [name, setName] = useState("");
  const [category, setCategory] = useState("SRE & Infrastructure");
  const [tagsText, setTagsText] = useState("Kubernetes, Troubleshooting, Codex, Read-Only");
  const [description, setDescription] = useState("");
  const [specializationId, setSpecializationId] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [mcpServerIds, setMcpServerIds] = useState<string[]>([]);
  const [knowledgeSourceIds, setKnowledgeSourceIds] = useState<string[]>([]);
  const [durableMemoryId, setDurableMemoryId] = useState("");
  const [accessPolicyIds, setAccessPolicyIds] = useState<string[]>([]);
  const [policyId, setPolicyId] = useState("");
  const [guardrailIds, setGuardrailIds] = useState<string[]>([
    "guardrail-pii-secret-shield",
  ]);
  const [evaluationSuiteId, setEvaluationSuiteId] = useState("");
  const [modelRoutingId, setModelRoutingId] = useState("");
  const [budget, setBudget] = useState<AgentBudgetConfiguration>(DEFAULT_AGENT_BUDGET);

  // Toolbox disclosures (mirroring Admin Create Agent's ToolboxStep)
  const [promptOpen, setPromptOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [knowledgeOpen, setKnowledgeOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);

  const [showCardJson, setShowCardJson] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const hydratedCardRef = useRef<string | null>(null);

  // Project catalogs
  const catalogQuery = useQuery({
    queryKey: scope.key("resource-catalog"),
    queryFn: api.getResourceCatalog,
  });
  const gardenQuery = useQuery({
    queryKey: scope.key("agent-garden"),
    queryFn: api.getAgentGarden,
    enabled: Boolean(editingCardId),
  });
  const accessPoliciesQuery = useQuery({
    queryKey: scope.key("access-policies"),
    queryFn: api.listAccessPolicies,
  });
  const runtimePoliciesQuery = useQuery({
    queryKey: scope.key("runtime-policies"),
    queryFn: api.listRuntimePolicies,
  });
  const routingsQuery = useQuery({
    queryKey: scope.key("model-routings"),
    queryFn: api.listModelRoutings,
  });
  const memoriesQuery = useQuery({
    queryKey: scope.key("memories", "studio-builder"),
    queryFn: () => api.listMemories({ limit: 50 }),
    retry: false,
  });
  const evalSuitesQuery = useQuery({
    queryKey: ["developer-eval-datasets", projectId],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/projects/${encodeURIComponent(projectId)}/evaluations/datasets`,
        { credentials: "include" },
      );
      if (!res.ok) return { datasets: [] };
      return (await res.json()) as {
        datasets: Array<{
          id: string;
          name: string;
          cases: unknown[];
          latestRun: { passRate: number; avgScore: number } | null;
        }>;
      };
    },
    retry: false,
  });

  const skills = catalogQuery.data?.skills ?? [];
  const mcpServers = catalogQuery.data?.mcpServers ?? [];
  const vectorDatabases = catalogQuery.data?.vectorDatabases ?? [];
  const specializations = catalogQuery.data?.specializations ?? [];
  const accessPolicies = accessPoliciesQuery.data ?? [];
  const runtimePolicies = runtimePoliciesQuery.data?.policies ?? [];
  const defaultRuntimePolicyId = runtimePoliciesQuery.data?.defaultPolicyId ?? "";
  const readyRoutings = useMemo(
    () => (routingsQuery.data ?? []).filter((r) => r.status === "READY"),
    [routingsQuery.data],
  );
  const memories = memoriesQuery.data?.items ?? [];
  const evalSuites = evalSuitesQuery.data?.datasets ?? [];

  const editingCard = useMemo(
    () =>
      editingCardId
        ? gardenQuery.data?.agents.find((a) => a.id === editingCardId)
        : undefined,
    [editingCardId, gardenQuery.data],
  );

  // Hydrate when editing an existing Developer Agent Card
  useEffect(() => {
    if (!editingCard || hydratedCardRef.current === editingCard.id) return;
    const cfg = editingCard.configuration;
    const platform = (
      ["codex", "claude"].includes(editingCard.integrationType)
        ? editingCard.integrationType
        : "codex"
    ) as AgentPlatformId;

    setAgentPlatform(platform);
    setServingMode(defaultStudioServingMode(platform));
    setName(editingCard.name);
    setCategory(editingCard.category);
    setTagsText(editingCard.tags.join(", "));
    setDescription(editingCard.description);
    setSpecializationId(editingCard.specializationId ?? "");
    const savedPrompt = cfg.defaultSystemPrompt ?? "";
    if (savedPrompt) {
      setSystemPrompt(savedPrompt);
    } else if (editingCard.specializationId) {
      const matchedSpec = specializations.find((s) => s.id === editingCard.specializationId);
      if (matchedSpec?.systemPrompt) setSystemPrompt(matchedSpec.systemPrompt);
    }
    setSkillIds(parseJsonStringArray(cfg.defaultSkillIds));
    setMcpServerIds(parseJsonStringArray(cfg.defaultMcpServerIds));
    setKnowledgeSourceIds(parseJsonStringArray(cfg.defaultKnowledgeSourceIds));
    setAccessPolicyIds(parseJsonStringArray(cfg.defaultAccessPolicyIds));
    if (cfg.defaultPolicyId) setPolicyId(cfg.defaultPolicyId);
    const savedGuardrails = parseJsonStringArray(cfg.defaultGuardrailIds);
    if (savedGuardrails.length) setGuardrailIds(savedGuardrails);
    setModelRoutingId(cfg.defaultModelRoutingId ?? "");
    setDurableMemoryId(cfg.defaultDurableMemoryId ?? "");
    setEvaluationSuiteId(cfg.evaluationSuiteId ?? "");
    if (cfg.defaultBudget) {
      try {
        const parsed = JSON.parse(cfg.defaultBudget) as AgentBudgetConfiguration;
        if (parsed && typeof parsed === "object" && parsed.preset) {
          setBudget({ ...DEFAULT_AGENT_BUDGET, ...parsed });
        }
      } catch {
        setBudget(DEFAULT_AGENT_BUDGET);
      }
    }
    hydratedCardRef.current = editingCard.id;
  }, [editingCard, specializations]);

  useEffect(() => {
    if (!editingCard || systemPrompt.trim() || !editingCard.specializationId) return;
    const matched = specializations.find((s) => s.id === editingCard.specializationId);
    if (matched?.systemPrompt) setSystemPrompt(matched.systemPrompt);
  }, [editingCard, specializations, systemPrompt]);

  useEffect(() => {
    if (editingCardId || modelRoutingId || readyRoutings.length === 0) return;
    const def = readyRoutings.find((r) => r.isDefault) ?? readyRoutings[0];
    if (def) setModelRoutingId(def.id);
  }, [editingCardId, modelRoutingId, readyRoutings]);

  useEffect(() => {
    if (policyId || !defaultRuntimePolicyId) return;
    setPolicyId(defaultRuntimePolicyId);
  }, [defaultRuntimePolicyId, policyId]);

  const selectedPlatformDef = getAgentPlatformDefinition(agentPlatform);
  const selectedPersona = specializations.find((s) => s.id === specializationId);

  const handleSelectPlatform = (nextPlatform: AgentPlatformId) => {
    setAgentPlatform(nextPlatform);
    setServingMode(defaultStudioServingMode(nextPlatform));
  };

  const handleSelectPersona = (personaId: string) => {
    setSpecializationId(personaId);
    const spec = specializations.find((s) => s.id === personaId);
    if (!spec) return;
    if (spec.systemPrompt) setSystemPrompt(spec.systemPrompt);
    if (!description.trim() && spec.description) setDescription(spec.description);
    if (spec.defaultSkillIds?.length) {
      const valid = spec.defaultSkillIds.filter((id) => skills.some((s) => s.id === id));
      if (valid.length) setSkillIds(valid);
    }
    if (spec.defaultMcpServerIds?.length) {
      const valid = spec.defaultMcpServerIds.filter((id) => mcpServers.some((m) => m.id === id));
      if (valid.length) setMcpServerIds(valid);
    }
    if (spec.defaultKnowledgeSourceIds?.length) {
      const valid = spec.defaultKnowledgeSourceIds.filter((id) =>
        vectorDatabases.some((kb) => kb.id === id),
      );
      if (valid.length) setKnowledgeSourceIds(valid);
    }
  };

  // MultiSelect options matching Admin Create Agent's ToolboxStep & Security Boundaries
  const skillOptions = useMemo<MultiSelectOption[]>(
    () =>
      skills
        .filter((s) => s.status === "PUBLISHED")
        .map((skill) => ({
          value: skill.id,
          label: skill.name,
          description: skill.description,
          meta: `${skill.category} · v${skill.version}`,
        })),
    [skills],
  );

  const mcpOptions = useMemo<MultiSelectOption[]>(
    () =>
      mcpServers.map((server) => ({
        value: server.id,
        label: server.name,
        description: t("tools", { value1: server.transport, value2: server.tools.length }),
        meta: mcpStatusLabel(server, t),
        metaTone: mcpStatusTone(server),
        disabled: server.status === "UNAVAILABLE",
      })),
    [mcpServers, t],
  );

  const knowledgeOptions = useMemo<MultiSelectOption[]>(
    () =>
      vectorDatabases.map((source) => ({
        value: source.id,
        label: source.name,
        description: source.description,
        meta: source.status === "REGISTERED" ? source.provider.toUpperCase() : "Unavailable",
        metaTone: source.status === "REGISTERED" ? "success" : "neutral",
        disabled: source.status === "UNAVAILABLE",
      })),
    [vectorDatabases],
  );

  const memoryOptions = useMemo<MultiSelectOption[]>(
    () =>
      memories.map((mem) => ({
        value: mem.id,
        label: mem.displayName,
        description: t("durableMemory", { value1: mem.id }),
        meta: mem.status,
        metaTone: mem.status === "ready" ? "success" : "neutral",
      })),
    [memories, t],
  );

  const accessPolicyOptions = useMemo<MultiSelectOption[]>(
    () =>
      accessPolicies.map((policy) => ({
        value: policy.id,
        label: policy.name,
        description: t("serverRuleCount", { count: policy.serverRules.length }),
        meta: policy.status,
        metaTone: policy.status === "ACTIVE" ? "success" : "neutral",
        disabled: policy.status !== "ACTIVE",
      })),
    [accessPolicies, t],
  );

  const totalCapabilitiesCount =
    skillIds.length +
    mcpServerIds.length +
    knowledgeSourceIds.length +
    (durableMemoryId ? 1 : 0);

  const parsedTags = useMemo(
    () =>
      tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    [tagsText],
  );

  const selectedRouting = readyRoutings.find((r) => r.id === modelRoutingId);
  const selectedRuntimePolicy = runtimePolicies.find((rp) => rp.id === policyId);
  const selectedEvalSuite = evalSuites.find((e) => e.id === evaluationSuiteId);
  const budgetError = validateAgentBudgetDraft(budget);
  const inferredIcon = /[k8s|kubernetes]/i.test(`${name} ${description} ${tagsText}`)
    ? "k8s-iac"
    : undefined;

  const defaultPersonaPrompt = selectedPersona?.systemPrompt ?? "";
  const isPromptOverridden = selectedPersona
    ? systemPrompt.trim() !== defaultPersonaPrompt.trim()
    : Boolean(systemPrompt.trim());

  const saveCardMutation = useMutation({
    mutationFn: async (mode: "save" | "instantiate") => {
      const res = await fetch(
        `/api/v1/projects/${encodeURIComponent(projectId)}/agent-garden/cards`,
        {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...(editingCard ? { id: editingCard.id } : {}),
            name: name.trim(),
            description: description.trim(),
            agentPlatform,
            servingMode,
            category: category.trim() || "Developer Tools",
            tags: parsedTags,
            ...(inferredIcon ? { icon: inferredIcon } : {}),
            specializationId: specializationId || null,
            systemPrompt: systemPrompt.trim(),
            skillIds,
            mcpServerIds,
            knowledgeSourceIds,
            accessPolicyIds,
            policyId: policyId || null,
            guardrailIds,
            modelRoutingId: modelRoutingId || null,
            durableMemoryId: durableMemoryId || null,
            evaluationSuiteId: evaluationSuiteId || null,
            budget,
          }),
        },
      );
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        let msg: string = t("saveFailed", { status: res.status });
        try {
          const parsed = JSON.parse(text) as { detail?: string; error?: string };
          msg = parsed.detail || parsed.error || msg;
        } catch {
          if (text.trim()) msg = text.slice(0, 220);
        }
        throw new Error(msg);
      }
      const saved = (await res.json()) as AgentGardenEntry;
      return { saved, mode };
    },
    onSuccess: async ({ saved, mode }) => {
      await Promise.all(
        ["agent-garden", "agents"].map((k) =>
          queryClient.invalidateQueries({ queryKey: scope.key(k) }),
        ),
      );
      if (mode === "instantiate") {
        void navigate({
          to: "/$projectId/instances",
          params: { projectId },
          search: {
            create: "instance",
            platform: saved.integrationType as AgentPlatformId,
            specialization: saved.specializationId ?? undefined,
            blueprint: saved.id,
          },
        });
        return;
      }
      setSavedNotice(t("savedCard", { name: saved.name }));
      if (!editingCardId) {
        void navigate({
          to: "/$projectId/agents/builder",
          params: { projectId },
          search: { cardId: saved.id },
          replace: true,
        });
      }
    },
  });

  const canSave =
    permissions.canCreateAgents &&
    name.trim().length >= 2 &&
    description.trim().length >= 10 &&
    !budgetError &&
    !saveCardMutation.isPending;

  const liveA2aPreview = useMemo(
    () => ({
      name: name.trim() || "my-agent-card",
      description: description.trim() || t("describeWhatThisAgentSolves"),
      version: "1.0.0",
      protocolVersion: "1.0",
      harness: agentPlatform,
      servingMode,
      capabilities: {
        streaming: true,
        acceptsDelegation: true,
        mcpServers: mcpServerIds.length,
        knowledgeSources: knowledgeSourceIds.length,
        durableMemory: Boolean(durableMemoryId),
      },
      skills: skillIds.map((id) => {
        const found = skills.find((s) => s.id === id);
        return {
          id,
          name: found?.name ?? id,
          tags: [agentPlatform, servingMode, id],
        };
      }),
    }),
    [
      agentPlatform,
      description,
      durableMemoryId,
      knowledgeSourceIds.length,
      mcpServerIds.length,
      name,
      servingMode,
      skillIds,
      skills,
      t,
    ],
  );

  const readiness = [
    {
      stepIndex: 0,
      label: t("identity"),
      done: name.trim().length >= 2 && description.trim().length >= 10,
    },
    {
      stepIndex: 1,
      label: t("toolbox"),
      done: Boolean(systemPrompt.trim() || specializationId) || totalCapabilitiesCount > 0,
    },
    {
      stepIndex: 2,
      label: t("governance"),
      done: accessPolicyIds.length > 0,
    },
    {
      stepIndex: 3,
      label: t("modelBudget"),
      done: Boolean(modelRoutingId) && !budgetError,
    },
  ];

  const isLastStep = step === steps.length - 1;
  const nextStepMeta = steps[step + 1];

  return (
    <div className="space-y-5 pb-10">
      <div className="space-y-2.5">
        <Link
          to="/$projectId/agents"
          params={{ projectId }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          {t("backToAgentStudio")}
        </Link>

        <PageHeader
          title={editingCard ? editingCard.name : t("createAgentCard")}
          badge={
            <Badge variant="secondary" className="font-mono text-[11px] font-normal">
              {selectedPlatformDef.name} · A2A Service
            </Badge>
          }
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                disabled={!canSave}
                onClick={() => saveCardMutation.mutate("save")}
              >
                {saveCardMutation.isPending ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Save className="size-4" />
                )}
                Save
              </Button>
              <Button
                type="button"
                disabled={!canSave}
                onClick={() => saveCardMutation.mutate("instantiate")}
              >
                Save &amp; Create Instance
                <ArrowRight className="size-4" />
              </Button>
            </>
          }
        />
      </div>

      {savedNotice ? (
        <div className="flex items-center justify-between border-l-2 border-emerald-500 bg-emerald-500/5 px-4 py-2.5 text-xs text-foreground">
          <span>{savedNotice}</span>
          <div className="flex items-center gap-3">
            <Link
              to="/$projectId/agent-garden"
              params={{ projectId }}
              className="font-medium text-link hover:underline"
            >
              {t("viewInAgentGarden")}
            </Link>
            <button
              type="button"
              onClick={() => setSavedNotice(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              {t("dismiss")}
            </button>
          </div>
        </div>
      ) : null}

      {saveCardMutation.error instanceof Error ? (
        <div className="flex items-center gap-2 border-l-2 border-destructive bg-destructive/5 px-4 py-2.5 text-xs text-destructive">
          <CircleAlert className="size-4 shrink-0" />
          <span>{saveCardMutation.error.message}</span>
        </div>
      ) : null}

      {/* Desktop 2-Column Canvas: 4-Step Sidebar Wizard + Sticky Live Card Preview */}
      <div className="grid gap-6 border-t border-border pt-5 xl:grid-cols-[minmax(0,1fr)_20.5rem] xl:items-start">
        <div className="overflow-hidden rounded-lg border border-border bg-card">
          <CreationFlow
            orientation="sidebar"
            allowStepJump
            currentStep={step}
            onStepChange={setStep}
            progressLabel={t("setupProgress")}
            steps={steps}
          >
            <div className="space-y-4">
              {/* STEP 0: Identity */}
              {step === 0 ? (
                <Card>
                  <CardHeader className="border-b pb-4">
                    <CardTitle>{t("harnessIdentity")}</CardTitle>
                    <CardDescription>
                      {t("chooseTheA2aExecutionHarnessAnd")}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <div className="grid gap-3 sm:grid-cols-2">
                      {studioHarnesses.map((platform) => {
                        const presentation = getAgentPlatformPresentation(platform.id);
                        const modes = platform.capabilities
                          .supportedModes as readonly HarnessServingMode[];
                        const supportsA2aService =
                          modes.includes("service") || modes.includes("hybrid");
                        const active = agentPlatform === platform.id;
                        return (
                          <button
                            key={platform.id}
                            type="button"
                            disabled={!supportsA2aService}
                            onClick={() => handleSelectPlatform(platform.id)}
                            className={cn(
                              "flex items-start gap-3 rounded-md border p-3.5 text-left transition-colors",
                              !supportsA2aService
                                ? "cursor-not-allowed border-border/70 bg-muted/25 opacity-60"
                                : active
                                  ? "border-primary bg-primary/[0.05]"
                                  : "border-border bg-background hover:border-primary/40",
                            )}
                          >
                            <AgentPlatformIcon
                              platform={presentation}
                              className="size-9 shrink-0"
                              imageClassName="size-5"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-foreground">
                                  {platform.name}
                                </span>
                                {!supportsA2aService ? (
                                  <Badge
                                    variant="outline"
                                    className="h-4 px-1.5 font-mono text-[9px] font-normal"
                                  >
                                    {t("a2aComingSoon")}
                                  </Badge>
                                ) : active ? (
                                  <span className="grid size-4 place-items-center rounded-full bg-primary text-primary-foreground">
                                    <Check className="size-2.5" />
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 text-[11px] leading-4 text-muted-foreground">
                                {platform.description}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid gap-4 border-t pt-5 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="studio-card-name">{t("agentCardName")}</Label>
                        <Input
                          id="studio-card-name"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder={t("k8sTroubleshootingAgent")}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="studio-card-category">{t("category")}</Label>
                        <Input
                          id="studio-card-category"
                          value={category}
                          onChange={(e) => setCategory(e.target.value)}
                          placeholder={t("sreInfrastructure")}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="studio-card-desc">{t("description")}</Label>
                      <Textarea
                        id="studio-card-desc"
                        rows={3}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder={t("strictlyReadOnlyKubernetesStorageFault")}
                        required
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="studio-card-tags">{t("tagsCommaSeparated")}</Label>
                      <Input
                        id="studio-card-tags"
                        value={tagsText}
                        onChange={(e) => setTagsText(e.target.value)}
                        placeholder={t("kubernetesTroubleshootingCodexReadOnlyA2a")}
                      />
                    </div>
                  </CardContent>
                </Card>
              ) : null}

              {/* STEP 1: Toolbox (Merged Persona/Prompt + Capabilities, mirroring Admin Create Agent) */}
              {step === 1 ? (
                <div className="space-y-5">
                  <Card>
                    <CardHeader className="border-b pb-4">
                      <CardTitle>{t("personaInstructions")}</CardTitle>
                      <CardDescription>
                        {t("chooseAPersonaPresetOrStart")}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-5">
                      <div className="space-y-2">
                        <Label
                          htmlFor="studio-persona-preset"
                          className="inline-flex items-center gap-1.5"
                        >
                          <Layers className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                          {t("persona")}
                        </Label>
                        <Select
                          value={specializationId || NONE_SELECT_VALUE}
                          onValueChange={(value) =>
                            handleSelectPersona(value === NONE_SELECT_VALUE ? "" : value)
                          }
                        >
                          <SelectTrigger
                            id="studio-persona-preset"
                            aria-label={t("persona")}
                            className="h-auto min-h-11 w-full py-2"
                          >
                            <SelectValue placeholder={t("blankNoPersonaPreset")} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE_SELECT_VALUE} className="py-2.5">
                              {t("blankNoPersonaPreset")}
                            </SelectItem>
                            {specializations.map((spec) => (
                              <SelectItem key={spec.id} value={spec.id} className="py-2.5">
                                {spec.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {selectedPersona?.description ? (
                          <p className="text-xs leading-5 text-muted-foreground">
                            {selectedPersona.description}
                          </p>
                        ) : null}
                        <p className="pt-0.5 text-xs font-medium text-link">
                          {skillIds.length} {t("skills")} {mcpServerIds.length} {t("mcpServers")}{" "}
                          {knowledgeSourceIds.length} {t("vectorDatabases")}{" "}
                          {durableMemoryId ? 1 : 0} {t("memory")}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="text-xs font-medium text-foreground">
                            {t("systemPrompt")}
                          </span>
                          {!selectedPersona ? (
                            <Badge
                              variant={systemPrompt.trim() ? "secondary" : "outline"}
                              className="h-5 px-1.5 text-[10px] font-normal"
                            >
                              {systemPrompt.trim() ? t("custom") : t("blank")}
                            </Badge>
                          ) : isPromptOverridden ? (
                            <Badge
                              variant="secondary"
                              className="h-5 px-1.5 text-[10px] font-normal"
                            >
                              {t("overridden")}
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="h-5 px-1.5 text-[10px] font-normal"
                            >
                              {t("inheritedFrom")} {selectedPersona.name}
                            </Badge>
                          )}
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setPromptOpen(true)}
                        >
                          <Pencil className="size-3.5" />
                          {isPromptOverridden ? t("editOverride") : t("override")}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader className="border-b pb-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <CardTitle>{t("capabilities")}</CardTitle>
                          <p className="text-xs text-muted-foreground">
                            {selectedPersona
                              ? t("suppliesRecommendedStartingCapabilitiesYouCan", { value1: selectedPersona.name })
                              : t("addSkillsMcpServersVectorDatabases")}
                          </p>
                        </div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button type="button" variant="outline" size="sm" className="shrink-0">
                              <Plus className="size-3.5" /> {t("editCapabilities")}{" "}
                              <ChevronDown className="size-3.5" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setSkillsOpen(true)}>
                              <Sparkles className="text-violet-600 dark:text-violet-400" /> {t("skills2")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setMcpOpen(true)}>
                              <Plug className="text-amber-600 dark:text-amber-400" /> {t("mcpServers2")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setKnowledgeOpen(true)}>
                              <Database className="text-sky-600 dark:text-sky-400" /> {t("vectorDatabases2")}
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => setMemoryOpen(true)}>
                              <Brain className="text-emerald-600 dark:text-emerald-400" /> {t("memory")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <CapabilityRow
                        icon={<Sparkles className="size-4 text-violet-600 dark:text-violet-400" />}
                        title={t("skills2")}
                        description={t("reusableCapabilityPackagesAvailableToThis")}
                        open={skillsOpen}
                        onOpenChange={setSkillsOpen}
                        options={skillOptions}
                        selectedIds={skillIds}
                        onChange={setSkillIds}
                      />
                      <CapabilityRow
                        icon={<Plug className="size-4 text-amber-600 dark:text-amber-400" />}
                        title={t("mcpServers2")}
                        description={t("connectedToolsAndExternalSystemsAvailable")}
                        open={mcpOpen}
                        onOpenChange={setMcpOpen}
                        options={mcpOptions}
                        selectedIds={mcpServerIds}
                        onChange={setMcpServerIds}
                      />
                      <CapabilityRow
                        icon={<Database className="size-4 text-sky-600 dark:text-sky-400" />}
                        title={t("vectorDatabases2")}
                        description={t("approvedSourcesTheAgentCanSearch")}
                        open={knowledgeOpen}
                        onOpenChange={setKnowledgeOpen}
                        options={knowledgeOptions}
                        selectedIds={knowledgeSourceIds}
                        onChange={setKnowledgeSourceIds}
                      />
                      <CapabilityRow
                        icon={<Brain className="size-4 text-emerald-600 dark:text-emerald-400" />}
                        title={t("memory")}
                        description={t("durableHindsightMemoryStoreBoundTo")}
                        open={memoryOpen}
                        onOpenChange={setMemoryOpen}
                        options={memoryOptions}
                        maxSelected={1}
                        selectedIds={durableMemoryId ? [durableMemoryId] : []}
                        onChange={(ids) => setDurableMemoryId(ids[0] ?? "")}
                      />
                    </CardContent>
                  </Card>

                  <SystemPromptViewer
                    allowEmpty={!selectedPersona}
                    defaultPrompt={defaultPersonaPrompt}
                    open={promptOpen}
                    onApply={setSystemPrompt}
                    onOpenChange={setPromptOpen}
                    presetName={selectedPersona?.name ?? "Blank"}
                    prompt={systemPrompt}
                  />
                </div>
              ) : null}

              {/* STEP 2: Governance (Uniform with Admin Create Agent's Security Boundaries) */}
              {step === 2 ? (
                <Card>
                  <CardHeader className="border-b pb-4">
                    <CardTitle>{t("governance")}</CardTitle>
                    <CardDescription>
                      {t("configureAccessPoliciesOpenshellRuntimePolicy")}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <section className="space-y-2" aria-label={t("accessPolicies")}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-1.5">
                          <KeyRound className="size-3.5 text-amber-600 dark:text-amber-400" />
                          <Label
                            htmlFor="studio-access-policies"
                            className="text-sm font-medium text-foreground"
                          >
                            {t("accessPolicies")}
                          </Label>
                        </span>
                        <span className="font-mono text-[11px] text-muted-foreground">
                          {accessPolicyIds.length} {t("selected")}
                        </span>
                      </div>
                      <MultiSelectCombobox
                        id="studio-access-policies"
                        ariaLabel={t("selectAccessPolicies")}
                        value={accessPolicyIds}
                        options={accessPolicyOptions}
                        maxSelected={64}
                        disabled={accessPoliciesQuery.isPending || !accessPolicies.length}
                        placeholder={
                          accessPoliciesQuery.isPending
                            ? t("loadingAccessPolicies")
                            : t("selectOneOrMoreActivePolicies")
                        }
                        searchPlaceholder={t("searchAccessPolicies")}
                        emptyMessage={t("noAccessPoliciesMatch")}
                        onValueChange={setAccessPolicyIds}
                      />
                    </section>

                    <section
                      className="space-y-2 border-t pt-5"
                      aria-label={t("openshellRuntimePolicy")}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="inline-flex items-center gap-1.5">
                          <ShieldCheck className="size-3.5 text-indigo-600 dark:text-indigo-400" />
                          <Label
                            htmlFor="studio-runtime-policy"
                            className="text-sm font-medium text-foreground"
                          >
                            {t("openshellRuntimePolicy")}
                          </Label>
                        </span>
                      </div>
                      <Select
                        value={policyId || DEFAULT_SELECT_VALUE}
                        disabled={runtimePoliciesQuery.isPending}
                        onValueChange={(value) =>
                          setPolicyId(value === DEFAULT_SELECT_VALUE ? "" : value)
                        }
                      >
                        <SelectTrigger
                          id="studio-runtime-policy"
                          aria-label={t("openshellRuntimePolicy")}
                          className="h-auto min-h-10 w-full py-2"
                        >
                          <SelectValue placeholder={t("selectARuntimePolicy")}>
                            {selectedRuntimePolicy ? (
                              <span className="flex items-center gap-2">
                                <span className="font-medium">
                                  {selectedRuntimePolicy.name}
                                </span>
                                {selectedRuntimePolicy.id === defaultRuntimePolicyId ? (
                                  <Badge
                                    variant="secondary"
                                    className="h-4 px-1.5 font-mono text-[10px] font-normal"
                                  >
                                    {t("default")}
                                  </Badge>
                                ) : null}
                              </span>
                            ) : (
                              t("projectDefaultRuntimePolicy")
                            )}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={DEFAULT_SELECT_VALUE}>
                            {t("projectDefaultRuntimePolicy")}
                          </SelectItem>
                          {runtimePolicies.map((rp) => (
                            <SelectItem key={rp.id} value={rp.id} className="py-2">
                              <div className="flex flex-col gap-0.5 text-left">
                                <span className="inline-flex items-center gap-1.5 font-medium">
                                  {rp.name}
                                  {rp.id === defaultRuntimePolicyId ? (
                                    <Badge
                                      variant="secondary"
                                      className="h-4 px-1.5 font-mono text-[10px] font-normal"
                                    >
                                      {t("default")}
                                    </Badge>
                                  ) : null}
                                </span>
                                {rp.description ? (
                                  <span className="text-xs text-muted-foreground">
                                    {rp.description}
                                  </span>
                                ) : null}
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </section>

                    <section className="border-t pt-5" aria-label={t("taliGuardrails")}>
                      <GuardrailsPolicyPicker
                        id="studio-tali-guardrails"
                        value={guardrailIds}
                        onChange={setGuardrailIds}
                      />
                    </section>

                    <section
                      className="space-y-2 border-t pt-5"
                      aria-label={t("evaluationSuite")}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <FlaskConical className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                        <Label
                          htmlFor="studio-eval-suite"
                          className="text-sm font-medium text-foreground"
                        >
                          {t("evaluationSuite")}
                        </Label>
                      </span>
                      <Select
                        value={evaluationSuiteId || NONE_SELECT_VALUE}
                        onValueChange={(value) =>
                          setEvaluationSuiteId(value === NONE_SELECT_VALUE ? "" : value)
                        }
                      >
                        <SelectTrigger
                          id="studio-eval-suite"
                          aria-label={t("evaluationSuite")}
                          className="w-full"
                        >
                          <SelectValue placeholder={t("noneOptionalQualityGate")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE_SELECT_VALUE}>
                            {t("noneOptionalQualityGate")}
                          </SelectItem>
                          {evalSuites.map((ds) => (
                            <SelectItem key={ds.id} value={ds.id}>
                              {ds.name}
                              {ds.latestRun
                                ? t("pass", { value1: Math.round(ds.latestRun.passRate * 100) })
                                : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </section>
                  </CardContent>
                </Card>
              ) : null}

              {/* STEP 3: Model & Budget (Uniform with Admin Create Agent) */}
              {step === 3 ? (
                <Card>
                  <CardHeader className="border-b pb-4">
                    <CardTitle>{t("modelBudget")}</CardTitle>
                    <CardDescription>
                      {t("selectDefaultModelRoutingAndConfigure")}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    <section className="space-y-2" aria-label={t("modelRouting")}>
                      <span className="inline-flex items-center gap-1.5">
                        <RouteIcon className="size-3.5 text-sky-600 dark:text-sky-400" />
                        <Label
                          htmlFor="studio-model-routing"
                          className="text-sm font-medium text-foreground"
                        >
                          {t("defaultModelRouting")}
                        </Label>
                      </span>
                      <Select
                        value={modelRoutingId || DEFAULT_SELECT_VALUE}
                        disabled={routingsQuery.isPending}
                        onValueChange={(value) =>
                          setModelRoutingId(value === DEFAULT_SELECT_VALUE ? "" : value)
                        }
                      >
                        <SelectTrigger
                          id="studio-model-routing"
                          aria-label={t("defaultModelRouting")}
                          className="h-auto min-h-10 w-full py-2"
                        >
                          <SelectValue placeholder={t("selectAReadyRouting")}>
                            {selectedRouting ? (
                              <span className="flex items-center gap-2">
                                <span className="font-medium">
                                  {selectedRouting.name}
                                </span>
                                <Badge
                                  variant="secondary"
                                  className="h-4 px-1.5 font-mono text-[10px] font-normal"
                                >
                                  {selectedRouting.routingPolicy.mode}
                                </Badge>
                              </span>
                            ) : (
                              t("projectDefault")
                            )}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={DEFAULT_SELECT_VALUE}>
                            {t("projectDefault")}
                          </SelectItem>
                          {readyRoutings.map((r) => (
                            <SelectItem key={r.id} value={r.id} className="py-2">
                              <span className="inline-flex items-center gap-2">
                                <span className="font-medium">{r.name}</span>
                                <Badge
                                  variant="secondary"
                                  className="h-4 px-1.5 font-mono text-[10px] font-normal"
                                >
                                  {r.routingPolicy.mode}
                                </Badge>
                              </span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </section>

                    <section className="border-t pt-5" aria-label={t("budgetQuotas")}>
                      <AgentBudgetFields value={budget} onChange={setBudget} />
                    </section>
                  </CardContent>
                </Card>
              ) : null}

              {/* Step Navigation Footer */}
              <div className="flex items-center justify-between border-t border-border pt-4">
                <div className="flex items-center gap-3">
                  {step > 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setStep((s) => Math.max(0, s - 1))}
                    >
                      <ArrowLeft className="size-4" />
                      {t("back")}
                    </Button>
                  ) : null}
                  <span className="font-mono text-xs text-muted-foreground">
                    {t("stepProgress", { step: step + 1, total: steps.length })}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {!isLastStep && nextStepMeta ? (
                    <Button
                      type="button"
                      onClick={() =>
                        setStep((s) => Math.min(steps.length - 1, s + 1))
                      }
                    >
                      {t("next")} {nextStepMeta.label}
                      <ArrowRight className="size-4" />
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!canSave}
                        onClick={() => saveCardMutation.mutate("save")}
                      >
                        <Save className="size-4" />
                        {t("saveCard")}
                      </Button>
                      <Button
                        type="button"
                        disabled={!canSave}
                        onClick={() => saveCardMutation.mutate("instantiate")}
                      >
                        {t("saveCreateInstance")}
                        <ArrowRight className="size-4" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          </CreationFlow>
        </div>

        {/* RIGHT: Sticky Live Agent Card Preview & Interactive Readiness */}
        <aside className="space-y-4 xl:sticky xl:top-6">
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
                {t("liveAgentCardPreview")}
              </span>
              <Badge variant="outline" className="font-mono text-[10px]">
                {t("ready")}
              </Badge>
            </div>

            <div className="rounded-md border border-border bg-background p-4">
              <div className="flex items-start gap-3">
                <AgentGardenIcon
                  type={agentPlatform}
                  catalogIcon={inferredIcon}
                  className="size-10 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-foreground">
                    {name.trim() || t("untitledAgentCard")}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {t("developerCard")} {selectedPlatformDef.name}
                  </div>
                </div>
              </div>

              <p className="mt-3 line-clamp-3 text-xs leading-5 text-muted-foreground">
                {description.trim() ||
                  t("addAClearDescriptionOfWhat")}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary" className="bg-primary/10 text-link">
                  {t("service")}
                </Badge>
                <Badge variant="outline" className="font-mono text-[10px] font-normal">
                  <Waypoints className="size-3" />
                  A2A 1.0
                </Badge>
                {selectedEvalSuite?.latestRun ? (
                  <Badge
                    variant="outline"
                    className="border-emerald-500/30 bg-emerald-500/10 font-mono text-[10px] text-emerald-700 dark:text-emerald-300"
                  >
                    <FlaskConical className="size-3" />
                    {t("eval")} {Math.round(selectedEvalSuite.latestRun.passRate * 100)}%
                  </Badge>
                ) : null}
              </div>
            </div>

            <dl className="mt-4 divide-y divide-border/60 text-xs">
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">{t("harness")}</dt>
                <dd className="font-mono font-medium text-foreground">
                  {selectedPlatformDef.name}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">{t("capabilities")}</dt>
                <dd className="font-mono font-medium text-foreground">
                  {mcpServerIds.length} {t("mcp")} {skillIds.length} {t("skill")} {knowledgeSourceIds.length}{" "}
                  {t("kb")} {durableMemoryId ? 1 : 0} {t("mem")}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">{t("governance")}</dt>
                <dd className="font-mono font-medium text-foreground">
                  {accessPolicyIds.length} {t("access")} {policyId ? 1 : 0} {t("runtime")}{" "}
                  {guardrailIds.length} {t("guard")}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">{t("modelRouting")}</dt>
                <dd className="truncate pl-4 font-mono font-medium text-foreground">
                  {selectedRouting?.name ?? t("projectDefault")}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">{t("budget")}</dt>
                <dd className="truncate pl-4 font-mono font-medium text-foreground">
                  {formatBudgetSummary(budget, t, formatting)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
              {t("readiness")}
            </div>
            <ul className="space-y-1 text-xs">
              {readiness.map((item) => (
                <li key={item.label}>
                  <button
                    type="button"
                    onClick={() => setStep(item.stepIndex)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/50",
                      step === item.stepIndex && "bg-muted/60 font-medium",
                    )}
                  >
                    <CheckCircle2
                      className={cn(
                        "size-3.5 shrink-0",
                        item.done ? "text-emerald-600" : "text-muted-foreground/35",
                      )}
                    />
                    <span className={item.done ? "text-foreground" : "text-muted-foreground"}>
                      {item.label}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-border bg-card p-4">
            <button
              type="button"
              onClick={() => setShowCardJson((v) => !v)}
              className="flex w-full items-center justify-between text-left text-xs font-semibold text-foreground"
            >
              <span className="inline-flex items-center gap-1.5">
                <Code2 className="size-3.5 text-primary" />
                {t("a2aAgentCardJsonPreview")}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {showCardJson ? t("hide") : t("show")}
              </span>
            </button>
            {showCardJson ? (
              <pre className="mt-3 max-h-64 overflow-auto rounded-md border border-border bg-muted/30 p-3 font-mono text-[11px] leading-relaxed text-foreground">
                {JSON.stringify(liveA2aPreview, null, 2)}
              </pre>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
