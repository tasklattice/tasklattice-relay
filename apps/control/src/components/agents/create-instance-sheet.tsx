import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  defaultAgentPlatformId,
  getAgentPlatformDefinition,
  harnessServingModes,
  hasValidatedEmbeddingModel,
  hindsightCodingSkillId,
  isAgentPlatformId,
  type AccessPolicy,
  type AgentBudgetConfiguration,
  type AgentPlatformId,
  type CreateInstanceInput,
  type HarnessServingMode,
  type ModelRouting,
  type SandboxPolicy,
} from "@tali/contracts";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  CircleHelp,
  FileCode2,
  KeyRound,
  Route,
  ShieldCheck,
  Waypoints,
} from "lucide-react";
import { activeDefaultAccessPolicyId } from "@/components/agents/access-policy-selection";
import { ChangeToolboxPresetDialog } from "@/components/agents/change-specialization-dialog";
import {
  availableCapabilityIds,
  changeSpecializationSelection,
  previewSpecializationChange,
  reconcileCapabilitySelection,
  specializationSelections,
  updateCapabilitySelection,
  type SelectedCapability,
} from "@/components/agents/capability-selection";
import {
  AgentFoundationStep,
  ToolboxStep,
} from "@/components/agents/agent-creation-steps";
import {
  bindableDurableMemories,
  supportsDurableMemoryPlatform,
  supportsNativeMemoryPlatform,
  nativeMemorySelection,
  instanceMemoryInput,
} from "@/components/agents/durable-memory-selection";
import {
  BLANK_PERSONA_ID,
  getSpecialization,
  type SpecializationId,
} from "@/components/agents/specializations";
import {
  AgentBudgetFields,
  DEFAULT_AGENT_BUDGET,
  formatBudgetSummary,
  validateAgentBudgetDraft,
} from "@/components/agents/agent-budget-step";
import { GuardrailsPolicyPicker } from "@/components/agents/guardrails-policy-picker";
import {
  serializeAgentManifestYaml,
  type AgentManifestDraft,
  type AgentManifestLookup,
} from "@/components/agents/agent-manifest-yaml";
import {
  AgentReviewPanel,
  AgentYamlImportSheet,
} from "@/components/agents/agent-review-panel";
import {
  buildAgentName,
  generateAgentNameSuffix,
} from "@/components/agents/agent-name-generator";
import {
  evaluateAllHarnessCompatibility,
  resolveCompatibleHarness,
} from "@/components/agents/persona-harness-compatibility";
import { StatusBadge, StatusBanner } from "@/components/shared/status";
import { SpiffeIcon } from "@/components/shared/spiffe-icon";
import { CreationFlow } from "@/components/shared/creation-flow";
import { EntitySheet } from "@/components/shared/entity-sheet";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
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
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useCurrentProjectId, useProject } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";

function capabilityName(
  id: string,
  skills: readonly { id: string; name: string }[],
  mcpServers: readonly { id: string; name: string }[],
  knowledgeSources: readonly { id: string; name: string }[],
): string {
  return (
    skills.find((item) => item.id === id)?.name ??
    mcpServers.find((item) => item.id === id)?.name ??
    knowledgeSources.find((item) => item.id === id)?.name ??
    id
  );
}

function selectedIds(items: readonly SelectedCapability[]): string[] {
  return items.map((item) => item.id);
}

const CREATE_INSTANCE_DRAFT_VERSION = 11;
const CREATE_INSTANCE_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface CreateInstanceFormValues {
  name: string;
  description: string;
  agentPlatform: AgentPlatformId;
  servingMode: HarnessServingMode;
  policyId: string;
  accessPolicyIds: string[];
  modelRoutingId: string;
}

interface CreateInstanceDraft {
  version: typeof CREATE_INSTANCE_DRAFT_VERSION;
  updatedAt: number;
  step: number;
  values: CreateInstanceFormValues;
  specializationId: SpecializationId;
  customSystemPrompt: string;
  systemPrompt: string;
  instructionsTouched: boolean;
  selectedSkills: SelectedCapability[];
  selectedMcps: SelectedCapability[];
  selectedKnowledgeSources: SelectedCapability[];
  skillsTouched: boolean;
  mcpsTouched: boolean;
  knowledgeSourcesTouched: boolean;
  durableMemoryId: string;
  capabilitiesInitialized: boolean;
}

function createInstanceDraftStorageKey(
  projectId: string,
  initialAgentPlatform: AgentPlatformId,
  initialSpecializationId: string,
): string {
  return [
    "tali:create-instance-draft",
    CREATE_INSTANCE_DRAFT_VERSION,
    projectId,
    initialAgentPlatform,
    initialSpecializationId,
  ].join(":");
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isSelectedCapabilityArray(
  value: unknown,
): value is SelectedCapability[] {
  return Array.isArray(value) && value.every((item) => {
    if (!item || typeof item !== "object") return false;
    const candidate = item as { id?: unknown; source?: unknown };
    return typeof candidate.id === "string"
      && (candidate.source === "manual" || candidate.source === "specialization");
  });
}

function readCreateInstanceDraft(storageKey: string): CreateInstanceDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Partial<CreateInstanceDraft>;
    const values = draft.values;
    const current = Date.now();
    if (
      draft.version !== CREATE_INSTANCE_DRAFT_VERSION
      || typeof draft.updatedAt !== "number"
      || current - draft.updatedAt > CREATE_INSTANCE_DRAFT_MAX_AGE_MS
      || typeof draft.step !== "number"
      || !values
      || typeof values.name !== "string"
      || typeof values.description !== "string"
      || !isAgentPlatformId(values.agentPlatform)
      || !(harnessServingModes as readonly string[]).includes(values.servingMode ?? "")
      || typeof values.policyId !== "string"
      || !isStringArray(values.accessPolicyIds)
      || typeof values.modelRoutingId !== "string"
      || typeof draft.specializationId !== "string"
      || typeof draft.customSystemPrompt !== "string"
      || typeof draft.systemPrompt !== "string"
      || typeof draft.instructionsTouched !== "boolean"
      || !isSelectedCapabilityArray(draft.selectedSkills)
      || !isSelectedCapabilityArray(draft.selectedMcps)
      || !isSelectedCapabilityArray(draft.selectedKnowledgeSources)
      || typeof draft.skillsTouched !== "boolean"
      || typeof draft.mcpsTouched !== "boolean"
      || typeof draft.knowledgeSourcesTouched !== "boolean"
      || typeof draft.durableMemoryId !== "string"
      || typeof draft.capabilitiesInitialized !== "boolean"
    ) {
      clearCreateInstanceDraft(storageKey);
      return null;
    }
    return {
      ...(draft as CreateInstanceDraft),
      step: Math.min(4, Math.max(0, Math.floor(draft.step))),
    };
  } catch {
    clearCreateInstanceDraft(storageKey);
    return null;
  }
}

function writeCreateInstanceDraft(
  storageKey: string,
  draft: Omit<CreateInstanceDraft, "updatedAt" | "version">,
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        ...draft,
        updatedAt: Date.now(),
        version: CREATE_INSTANCE_DRAFT_VERSION,
      } satisfies CreateInstanceDraft),
    );
  } catch {
    // Draft persistence is a recovery aid; storage restrictions must not block creation.
  }
}

function clearCreateInstanceDraft(storageKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(storageKey);
  } catch {
    // The creation flow remains usable when browser storage is unavailable.
  }
}

export const CREATE_INSTANCE_STEP_SLUGS = [
  "toolbox",
  "foundation",
  "security",
  "budget",
  "review",
] as const;

export type CreateInstanceStepSlug = (typeof CREATE_INSTANCE_STEP_SLUGS)[number];

export function parseCreateInstanceStep(
  raw?: CreateInstanceStepSlug | number | string | null,
): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= CREATE_INSTANCE_STEP_SLUGS.length) {
    return raw - 1;
  }
  const normalized = String(raw).trim().toLowerCase();
  const slugIndex = CREATE_INSTANCE_STEP_SLUGS.indexOf(
    normalized as CreateInstanceStepSlug,
  );
  if (slugIndex !== -1) return slugIndex;
  const numeric = Number(normalized);
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= CREATE_INSTANCE_STEP_SLUGS.length) {
    return numeric - 1;
  }
  return undefined;
}

export function CreateInstanceSheet({
  initialAgentPlatform = defaultAgentPlatformId,
  initialBlueprintId,
  initialSpecializationId = BLANK_PERSONA_ID,
  initialStep,
  onOpenChange,
  onStepUrlChange,
  open,
}: {
  initialAgentPlatform?: AgentPlatformId;
  initialBlueprintId?: string;
  initialSpecializationId?: string;
  initialStep?: CreateInstanceStepSlug | number;
  onOpenChange: (open: boolean) => void;
  onStepUrlChange?: (slug: CreateInstanceStepSlug) => void;
  open: boolean;
}) {
  const navigate = useNavigate();
  const projectId = useCurrentProjectId();
  const { currentProject } = useProject();
  const permissions = useProjectPermissions();
  const durableMemoryFeatureEnabled = currentProject?.features?.durableMemory !== false;
  const scope = useProjectQueryScope();
  const { t } = useTranslation("createInstance");
  const { t: tBudget } = useTranslation("studio");
  const formatting = usePlatformFormatting();
  const draftStorageKey = createInstanceDraftStorageKey(
    projectId,
    initialAgentPlatform,
    initialSpecializationId,
  );
  const [restoredDraft, setRestoredDraft] =
    useState<CreateInstanceDraft | null>(null);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const hydratedDraftKeyRef = useRef<string | null>(null);
  const steps = [
    {
      label: t("toolbox.title"),
      description: t("toolbox.stepDescription"),
    },
    {
      label: t("agentFoundation.title"),
      description: t("agentFoundation.stepDescription"),
    },
    {
      label: t("securityBoundaries.title"),
      description: t("securityBoundaries.stepDescription"),
    },
    {
      label: t("modelBudget.title"),
      description: t("modelBudget.stepDescription"),
    },
    {
      label: t("review.title"),
      description: t("review.stepDescription"),
    },
  ];
  const urlStepIndex = parseCreateInstanceStep(initialStep);
  const [step, setStepState] = useState(() => urlStepIndex ?? 0);
  const setStep = (next: number | ((current: number) => number)) => {
    setStepState((current) => {
      const resolved = Math.max(
        0,
        Math.min(
          CREATE_INSTANCE_STEP_SLUGS.length - 1,
          typeof next === "function" ? next(current) : next,
        ),
      );
      const slug = CREATE_INSTANCE_STEP_SLUGS[resolved];
      if (slug) onStepUrlChange?.(slug);
      return resolved;
    });
  };
  useEffect(() => {
    if (urlStepIndex !== undefined) {
      setStepState(urlStepIndex);
    }
  }, [urlStepIndex]);
  useEffect(() => {
    if (!open || urlStepIndex !== undefined) return;
    const slug = CREATE_INSTANCE_STEP_SLUGS[step];
    if (slug) onStepUrlChange?.(slug);
  }, [open, urlStepIndex, step, onStepUrlChange]);
  const [nameSuffix, setNameSuffix] = useState(() => generateAgentNameSuffix());
  const [budget, setBudget] = useState<AgentBudgetConfiguration>(DEFAULT_AGENT_BUDGET);
  const [selectedGuardrailIds, setSelectedGuardrailIds] = useState<string[]>([
    "guardrail-pii-secret-shield",
  ]);
  const [yamlImportOpen, setYamlImportOpen] = useState(false);
  const [specializationId, setSpecializationId] = useState<SpecializationId>(
    initialSpecializationId,
  );
  const [customSystemPrompt, setCustomSystemPrompt] = useState("");
  const [systemPrompt, setSystemPrompt] = useState("");
  const [instructionsTouched, setInstructionsTouched] = useState(false);
  const [systemPromptInitialized, setSystemPromptInitialized] = useState(false);
  const [selectedSkills, setSelectedSkills] = useState<SelectedCapability[]>(
    [],
  );
  const [selectedMcps, setSelectedMcps] = useState<SelectedCapability[]>([]);
  const [selectedKnowledgeSources, setSelectedKnowledgeSources] = useState<
    SelectedCapability[]
  >([]);
  const [skillsTouched, setSkillsTouched] = useState(false);
  const [mcpsTouched, setMcpsTouched] = useState(false);
  const [knowledgeSourcesTouched, setKnowledgeSourcesTouched] = useState(false);
  const [durableMemoryId, setDurableMemoryId] = useState<string>(nativeMemorySelection);
  const [capabilitiesInitialized, setCapabilitiesInitialized] = useState(false);
  const [draftFormValues, setDraftFormValues] =
    useState<CreateInstanceFormValues>({
      name: "",
      description: "",
      agentPlatform: initialAgentPlatform,
      servingMode: getAgentPlatformDefinition(initialAgentPlatform).capabilities.defaultMode,
      policyId: "",
      accessPolicyIds: [],
      modelRoutingId: "",
    });
  const [pendingSpecializationId, setPendingSpecializationId] =
    useState<SpecializationId | null>(null);
  const resourceCatalog = useQuery({
    queryKey: scope.key("resource-catalog"),
    queryFn: api.getResourceCatalog,
  });
  const gardenBlueprintQuery = useQuery({
    queryKey: scope.key("agent-garden"),
    queryFn: api.getAgentGarden,
    enabled: Boolean(initialBlueprintId && open),
  });
  const activeBlueprint = useMemo(
    () =>
      initialBlueprintId
        ? gardenBlueprintQuery.data?.agents.find((a) => a.id === initialBlueprintId)
        : undefined,
    [gardenBlueprintQuery.data, initialBlueprintId],
  );
  const blueprintAppliedRef = useRef<string | null>(null);
  const workloadIdentity = useQuery({
    queryKey: scope.key("workload-identity"),
    queryFn: api.getProjectWorkloadIdentity,
    enabled: open,
  });
  const skills = resourceCatalog.data?.skills ?? [];
  const mcpServers = resourceCatalog.data?.mcpServers ?? [];
  const knowledgeSources = resourceCatalog.data?.vectorDatabases ?? [];
  const specializations = resourceCatalog.data?.specializations ?? [];
  const specialization = getSpecialization(specializations, specializationId);
  const pendingSpecialization = pendingSpecializationId
    ? getSpecialization(specializations, pendingSpecializationId)
    : null;
  const accessPolicies = useQuery({
    queryKey: scope.key("access-policies"),
    queryFn: api.listAccessPolicies,
  });
  const modelRoutings = useQuery({
    queryKey: scope.key("model-routings"),
    queryFn: api.listModelRoutings,
  });
  const modelDeployments = useQuery({
    queryKey: scope.key("model-deployments"),
    queryFn: api.listModelDeployments,
  });
  const embeddingModelReady = hasValidatedEmbeddingModel(
    modelDeployments.data ?? [],
  );
  const selectableKnowledgeSources = embeddingModelReady
    ? knowledgeSources
    : [];
  const durableMemoryAvailable = durableMemoryFeatureEnabled
    && embeddingModelReady;
  const bundledMemorySkill = durableMemoryAvailable
    && durableMemoryId !== nativeMemorySelection
    && draftFormValues.agentPlatform !== "hermes";
  const reviewSkills = selectedSkills.filter((item) => item.id !== hindsightCodingSkillId);
  const capabilityRequirements = useMemo(
    () => ({
      skillCount: reviewSkills.length,
      mcpServerCount: selectedMcps.length,
      vectorDatabaseCount: selectedKnowledgeSources.length,
    }),
    [reviewSkills.length, selectedMcps.length, selectedKnowledgeSources.length],
  );
  const harnessCompatibility = useMemo(
    () => evaluateAllHarnessCompatibility(capabilityRequirements),
    [capabilityRequirements],
  );
  const generatedAgentName = useMemo(
    () => buildAgentName(draftFormValues.agentPlatform, specializationId, nameSuffix, specialization?.name),
    [draftFormValues.agentPlatform, nameSuffix, specialization?.name, specializationId],
  );
  const durableMemories = useQuery({
    queryKey: scope.key("durable-memories", "agent-create"),
    queryFn: () => api.listMemories({ limit: 100, statuses: ["ready", "unbound"] }),
    enabled: durableMemoryAvailable,
  });
  const policies = useQuery({
    queryKey: scope.key("runtime-policies"),
    queryFn: api.listRuntimePolicies,
  });
  const defaultModelRoutings = (modelRoutings.data ?? []).filter(
    (routing) => routing.isDefault,
  );
  const defaultModelRouting =
    defaultModelRoutings.length === 1 ? defaultModelRoutings[0] : undefined;
  const defaultAccessPolicyId = activeDefaultAccessPolicyId(
    accessPolicies.data ?? [],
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
  const currentSystemPrompt = systemPrompt;
  const incompleteMcps = selectedIds(selectedMcps)
    .map((id) => mcpServers.find((item) => item.id === id))
    .filter((item) => item && item.status !== "HEALTHY");
  const mutation = useMutation({
    mutationFn: api.createInstance,
    onSuccess: (accepted) => {
      clearCreateInstanceDraft(draftStorageKey);
      void navigate({
        to: "/$projectId/instances/$instanceId",
        params: { projectId, instanceId: accepted.instanceId },
        search: { creating: true, operationId: accepted.operation.id },
      });
    },
  });
  const form = useForm({
    defaultValues: draftFormValues,
    onSubmit: ({ value }) => {
      const effectiveSystemPrompt =
        currentSystemPrompt.trim() ||
        "You are a helpful AI assistant operating inside the OpenShell sandbox.";
      return mutation.mutateAsync({
        ...value,
        name: generatedAgentName,
        runtime: "openshell",
        systemPrompt: effectiveSystemPrompt,
        ...(specializationId !== BLANK_PERSONA_ID ? { specializationId } : {}),
        skillIds: selectedIds(reviewSkills),
        mcpServerIds: selectedIds(selectedMcps),
        knowledgeSourceIds: embeddingModelReady
          ? selectedIds(selectedKnowledgeSources)
          : [],
        ...instanceMemoryInput(value.agentPlatform, durableMemoryAvailable, durableMemoryId),
        budget,
      } satisfies CreateInstanceInput);
    },
  });

  useEffect(() => {
    form.setFieldValue("name", generatedAgentName);
    setDraftFormValues((cur) =>
      cur.name === generatedAgentName ? cur : { ...cur, name: generatedAgentName },
    );
  }, [form, generatedAgentName]);

  useEffect(() => {
    const nextPlatform = resolveCompatibleHarness(
      draftFormValues.agentPlatform,
      capabilityRequirements,
    );
    if (nextPlatform === draftFormValues.agentPlatform) return;
    const nextMode = getAgentPlatformDefinition(nextPlatform).capabilities.defaultMode;
    form.setFieldValue("agentPlatform", nextPlatform);
    form.setFieldValue("servingMode", nextMode);
    setDraftFormValues((cur) => ({
      ...cur,
      agentPlatform: nextPlatform,
      servingMode: nextMode,
    }));
  }, [capabilityRequirements, draftFormValues.agentPlatform, form]);

  const availableDurableMemories = bindableDurableMemories(
    durableMemories.data?.items ?? [],
  );

  const manifestLookup = useMemo<AgentManifestLookup>(() => {
    const apItems = accessPolicies.data ?? [];
    const mrItems = modelRoutings.data ?? [];
    const memItems = availableDurableMemories;
    return {
      accessPolicyNameById: new Map(apItems.map((p) => [p.id, p.name])),
      accessPolicyIdByName: new Map(apItems.map((p) => [p.name, p.id])),
      modelRoutingNameById: new Map(mrItems.map((r) => [r.id, r.name])),
      modelRoutingIdByName: new Map(mrItems.map((r) => [r.name, r.id])),
      memoryNameById: new Map(memItems.map((m) => [m.id, m.displayName])),
      memoryIdByName: new Map(memItems.map((m) => [m.displayName, m.id])),
    };
  }, [accessPolicies.data, availableDurableMemories, modelRoutings.data]);

  const applyYamlManifest = (patch: Partial<AgentManifestDraft>) => {
    const nextValues = { ...draftFormValues };
    if (patch.personaId !== undefined) {
      setSpecializationId(patch.personaId);
    }
    if (patch.systemPrompt !== undefined) {
      setCustomSystemPrompt(patch.systemPrompt);
      setSystemPrompt(patch.systemPrompt);
      setInstructionsTouched(true);
    }
    if (patch.skillIds !== undefined) {
      setSelectedSkills(updateCapabilitySelection([], patch.skillIds));
      setSkillsTouched(true);
    }
    if (patch.mcpServerIds !== undefined) {
      setSelectedMcps(updateCapabilitySelection([], patch.mcpServerIds));
      setMcpsTouched(true);
    }
    if (patch.vectorDatabaseIds !== undefined) {
      setSelectedKnowledgeSources(updateCapabilitySelection([], patch.vectorDatabaseIds));
      setKnowledgeSourcesTouched(true);
    }
    if (patch.agentPlatform !== undefined) {
      nextValues.agentPlatform = patch.agentPlatform;
      form.setFieldValue("agentPlatform", patch.agentPlatform);
      const supported = getAgentPlatformDefinition(patch.agentPlatform).capabilities.supportedModes;
      const mode =
        patch.servingMode && supported.includes(patch.servingMode)
          ? patch.servingMode
          : getAgentPlatformDefinition(patch.agentPlatform).capabilities.defaultMode;
      nextValues.servingMode = mode;
      form.setFieldValue("servingMode", mode);
    } else if (patch.servingMode !== undefined) {
      nextValues.servingMode = patch.servingMode;
      form.setFieldValue("servingMode", patch.servingMode);
    }
    if (patch.memoryId !== undefined) {
      setDurableMemoryId(patch.memoryId);
    }
    if (patch.runtimePolicyId !== undefined) {
      nextValues.policyId = patch.runtimePolicyId;
      form.setFieldValue("policyId", patch.runtimePolicyId);
    }
    if (patch.accessPolicyIds !== undefined) {
      nextValues.accessPolicyIds = patch.accessPolicyIds;
      form.setFieldValue("accessPolicyIds", patch.accessPolicyIds);
    }
    if (patch.modelRoutingId !== undefined) {
      nextValues.modelRoutingId = patch.modelRoutingId;
      form.setFieldValue("modelRoutingId", patch.modelRoutingId);
    }
    if (patch.budget !== undefined) {
      setBudget(patch.budget);
    }
    setDraftFormValues(nextValues);
    persistDraftSnapshot(nextValues);
    setStep(4);
  };

  useEffect(() => {
    if (!modelDeployments.isPending && !durableMemoryAvailable) {
      setDurableMemoryId(nativeMemorySelection);
    }
  }, [durableMemoryAvailable, modelDeployments.isPending]);

  const persistDraftSnapshot = (
    values: CreateInstanceFormValues = draftFormValues,
  ) => {
    if (!draftHydrated || !open || mutation.isSuccess) return;
    writeCreateInstanceDraft(draftStorageKey, {
      step,
      values,
      specializationId,
      customSystemPrompt,
      systemPrompt,
      instructionsTouched,
      selectedSkills,
      selectedMcps,
      selectedKnowledgeSources,
      skillsTouched,
      mcpsTouched,
      knowledgeSourcesTouched,
      durableMemoryId,
      capabilitiesInitialized,
    });
  };

  useEffect(() => {
    if (hydratedDraftKeyRef.current === draftStorageKey) return;
    hydratedDraftKeyRef.current = draftStorageKey;
    const draft = readCreateInstanceDraft(draftStorageKey);
    if (draft) {
      setRestoredDraft(draft);
      if (urlStepIndex === undefined) {
        setStep(draft.step);
      }
      setDraftFormValues(draft.values);
      form.setFieldValue("name", draft.values.name);
      form.setFieldValue("description", draft.values.description);
      form.setFieldValue("agentPlatform", draft.values.agentPlatform);
      form.setFieldValue("servingMode", draft.values.servingMode);
      form.setFieldValue("policyId", draft.values.policyId);
      form.setFieldValue("accessPolicyIds", draft.values.accessPolicyIds);
      form.setFieldValue("modelRoutingId", draft.values.modelRoutingId);
      setSpecializationId(draft.specializationId);
      setCustomSystemPrompt(draft.customSystemPrompt);
      setSystemPrompt(draft.systemPrompt);
      setInstructionsTouched(draft.instructionsTouched);
      setSystemPromptInitialized(true);
      setSelectedSkills(draft.selectedSkills);
      setSelectedMcps(draft.selectedMcps);
      setSelectedKnowledgeSources(draft.selectedKnowledgeSources);
      setSkillsTouched(draft.skillsTouched);
      setMcpsTouched(draft.mcpsTouched);
      setKnowledgeSourcesTouched(draft.knowledgeSourcesTouched);
      setDurableMemoryId(draft.durableMemoryId);
      setCapabilitiesInitialized(draft.capabilitiesInitialized);
    }
    setDraftHydrated(true);
  }, [draftStorageKey, form]);

  useEffect(() => {
    persistDraftSnapshot();
  }, [
    capabilitiesInitialized,
    customSystemPrompt,
    draftHydrated,
    draftStorageKey,
    draftFormValues,
    durableMemoryId,
    instructionsTouched,
    knowledgeSourcesTouched,
    mcpsTouched,
    mutation.isSuccess,
    open,
    selectedKnowledgeSources,
    selectedMcps,
    selectedSkills,
    skillsTouched,
    specializationId,
    step,
    systemPrompt,
  ]);

  useEffect(() => {
    if (
      !draftHydrated
      || !policies.data?.defaultPolicyId
      || draftFormValues.policyId
    )
      return;
    form.setFieldValue("policyId", policies.data.defaultPolicyId);
    setDraftFormValues((current) => ({
      ...current,
      policyId: policies.data?.defaultPolicyId ?? current.policyId,
    }));
  }, [draftFormValues.policyId, draftHydrated, form, policies.data?.defaultPolicyId]);

  useEffect(() => {
    if (
      !draftHydrated ||
      !defaultAccessPolicyId ||
      draftFormValues.accessPolicyIds.length
    )
      return;
    form.setFieldValue("accessPolicyIds", [defaultAccessPolicyId]);
    setDraftFormValues((current) => ({
      ...current,
      accessPolicyIds: current.accessPolicyIds.length
        ? current.accessPolicyIds
        : [defaultAccessPolicyId],
    }));
  }, [defaultAccessPolicyId, draftFormValues.accessPolicyIds.length, draftHydrated, form]);

  useEffect(() => {
    if (
      !draftHydrated
      || !defaultModelRouting?.id
      || draftFormValues.modelRoutingId
    )
      return;
    form.setFieldValue("modelRoutingId", defaultModelRouting.id);
    setDraftFormValues((current) => ({
      ...current,
      modelRoutingId: current.modelRoutingId || defaultModelRouting.id,
    }));
  }, [defaultModelRouting?.id, draftFormValues.modelRoutingId, draftHydrated, form]);

  useEffect(() => {
    if (!draftHydrated || !specialization || systemPromptInitialized) return;
    setSystemPrompt(
      specialization.id === "custom"
        ? customSystemPrompt
        : specialization.systemPrompt,
    );
    setSystemPromptInitialized(true);
  }, [customSystemPrompt, draftHydrated, specialization, systemPromptInitialized]);

  useEffect(() => {
    if (
      !draftHydrated
      || !resourceCatalog.data
      || !specialization
      || capabilitiesInitialized
    )
      return;
    setSelectedSkills(
      specializationSelections(
        availableCapabilityIds(
          specialization.defaultSkillIds,
          skills.map((item) => item.id),
        ),
      ),
    );
    setSelectedMcps(
      specializationSelections(
        availableCapabilityIds(
          specialization.defaultMcpServerIds,
          mcpServers.map((item) => item.id),
        ),
      ),
    );
    setSelectedKnowledgeSources(
      specializationSelections(
        availableCapabilityIds(
          specialization.defaultKnowledgeSourceIds,
          selectableKnowledgeSources.map((item) => item.id),
        ),
      ),
    );
    setCapabilitiesInitialized(true);
  }, [
    capabilitiesInitialized,
    draftHydrated,
    selectableKnowledgeSources,
    mcpServers,
    resourceCatalog.data,
    skills,
    specialization,
  ]);

  // Pre-fill blueprint configuration when creating an Instance from a Developer Agent Card
  useEffect(() => {
    if (
      !open ||
      !draftHydrated ||
      !resourceCatalog.data ||
      !activeBlueprint ||
      blueprintAppliedRef.current === activeBlueprint.id
    ) {
      return;
    }
    const cfg = activeBlueprint.configuration;
    const parseIds = (raw?: string): string[] => {
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
      } catch {
        return [];
      }
    };
    const blueprintSkills = availableCapabilityIds(
      parseIds(cfg.defaultSkillIds),
      skills.map((item) => item.id),
    );
    const blueprintMcps = availableCapabilityIds(
      parseIds(cfg.defaultMcpServerIds),
      mcpServers.map((item) => item.id),
    );
    const blueprintKnowledge = availableCapabilityIds(
      parseIds(cfg.defaultKnowledgeSourceIds),
      selectableKnowledgeSources.map((item) => item.id),
    );
    const blueprintPolicies = parseIds(cfg.defaultAccessPolicyIds);
    const blueprintMode =
      cfg.servingMode && (harnessServingModes as readonly string[]).includes(cfg.servingMode)
        ? (cfg.servingMode as HarnessServingMode)
        : undefined;

    if (blueprintSkills.length) {
      setSelectedSkills(specializationSelections(blueprintSkills));
    }
    if (blueprintMcps.length) {
      setSelectedMcps(specializationSelections(blueprintMcps));
    }
    if (blueprintKnowledge.length) {
      setSelectedKnowledgeSources(specializationSelections(blueprintKnowledge));
    }
    if (cfg.defaultBudget) {
      try {
        const parsedBudget = JSON.parse(cfg.defaultBudget) as AgentBudgetConfiguration;
        if (parsedBudget && typeof parsedBudget === "object" && parsedBudget.preset) {
          setBudget({ ...DEFAULT_AGENT_BUDGET, ...parsedBudget });
        }
      } catch {
        // Ignore malformed budget payload
      }
    }
    if (blueprintMode) {
      form.setFieldValue("servingMode", blueprintMode);
    }
    if (blueprintPolicies.length) {
      form.setFieldValue("accessPolicyIds", blueprintPolicies);
    }
    if (cfg.defaultPolicyId) {
      form.setFieldValue("policyId", cfg.defaultPolicyId);
    }
    const blueprintGuardrails = parseIds(cfg.defaultGuardrailIds);
    if (blueprintGuardrails.length) {
      setSelectedGuardrailIds(blueprintGuardrails);
    }
    if (cfg.defaultModelRoutingId) {
      form.setFieldValue("modelRoutingId", cfg.defaultModelRoutingId);
    }
    if (cfg.defaultSystemPrompt?.trim()) {
      setSystemPrompt(cfg.defaultSystemPrompt);
      setCustomSystemPrompt(cfg.defaultSystemPrompt);
      setSystemPromptInitialized(true);
    }
    if (cfg.defaultDurableMemoryId && durableMemoryAvailable) {
      setDurableMemoryId(cfg.defaultDurableMemoryId);
    }
    if (activeBlueprint.description) {
      form.setFieldValue("description", activeBlueprint.description);
    }
    setDraftFormValues((current) => ({
      ...current,
      ...(blueprintMode ? { servingMode: blueprintMode } : {}),
      ...(blueprintPolicies.length ? { accessPolicyIds: blueprintPolicies } : {}),
      ...(cfg.defaultPolicyId ? { policyId: cfg.defaultPolicyId } : {}),
      ...(cfg.defaultModelRoutingId ? { modelRoutingId: cfg.defaultModelRoutingId } : {}),
      ...(activeBlueprint.description ? { description: activeBlueprint.description } : {}),
    }));
    blueprintAppliedRef.current = activeBlueprint.id;
  }, [
    activeBlueprint,
    draftHydrated,
    form,
    mcpServers,
    open,
    resourceCatalog.data,
    skills,
  ]);

  useEffect(() => {
    if (!capabilitiesInitialized) return;
    setSelectedSkills((current) => {
      const next = reconcileCapabilitySelection(
        current,
        skills.map((item) => item.id),
      );
      return next.length === current.length ? current : next;
    });
    setSelectedMcps((current) => {
      const next = reconcileCapabilitySelection(
        current,
        mcpServers.map((item) => item.id),
      );
      return next.length === current.length ? current : next;
    });
    setSelectedKnowledgeSources((current) => {
      const next = reconcileCapabilitySelection(
        current,
        selectableKnowledgeSources.map((item) => item.id),
      );
      return next.length === current.length ? current : next;
    });
  }, [capabilitiesInitialized, mcpServers, selectableKnowledgeSources, skills]);

  const policyName = (id: string) =>
    policies.data?.policies.find((policy) => policy.id === id)?.name ??
    (id || "Required");

  const applySpecialization = (id: SpecializationId) => {
    const next = getSpecialization(specializations, id);
    if (!next) return;
    const nextSkills = changeSpecializationSelection(
      selectedSkills,
      availableCapabilityIds(
        next.defaultSkillIds,
        skills.map((item) => item.id),
      ),
    );
    const nextMcps = changeSpecializationSelection(
      selectedMcps,
      availableCapabilityIds(
        next.defaultMcpServerIds,
        mcpServers.map((item) => item.id),
      ),
    );
    const nextKnowledgeSources = changeSpecializationSelection(
      selectedKnowledgeSources,
      availableCapabilityIds(
        next.defaultKnowledgeSourceIds,
        selectableKnowledgeSources.map((item) => item.id),
      ),
    );
    setSpecializationId(id);
    setSelectedSkills(nextSkills);
    setSelectedMcps(nextMcps);
    setSelectedKnowledgeSources(nextKnowledgeSources);
    setSkillsTouched(nextSkills.some((item) => item.source === "manual"));
    setMcpsTouched(nextMcps.some((item) => item.source === "manual"));
    setKnowledgeSourcesTouched(
      nextKnowledgeSources.some((item) => item.source === "manual"),
    );
    if (!instructionsTouched)
      setSystemPrompt(
        id === "custom" || id === BLANK_PERSONA_ID ? customSystemPrompt : next.systemPrompt,
      );
    if (next.defaultMemoryId && durableMemoryAvailable) {
      setDurableMemoryId(next.defaultMemoryId);
    }
    setPendingSpecializationId(null);
  };

  const requestSpecializationChange = (id: SpecializationId) => {
    if (id === specializationId) return;
    if (
      instructionsTouched ||
      skillsTouched ||
      mcpsTouched ||
      knowledgeSourcesTouched
    )
      setPendingSpecializationId(id);
    else applySpecialization(id);
  };

  const pendingChange = useMemo(() => {
    if (!pendingSpecialization) return { add: [], keep: [], remove: [] };
    const skillChange = previewSpecializationChange(
      selectedSkills,
      availableCapabilityIds(
        pendingSpecialization.defaultSkillIds,
        skills.map((item) => item.id),
      ),
    );
    const mcpChange = previewSpecializationChange(
      selectedMcps,
      availableCapabilityIds(
        pendingSpecialization.defaultMcpServerIds,
        mcpServers.map((item) => item.id),
      ),
    );
    const knowledgeChange = previewSpecializationChange(
      selectedKnowledgeSources,
      availableCapabilityIds(
        pendingSpecialization.defaultKnowledgeSourceIds,
        selectableKnowledgeSources.map((item) => item.id),
      ),
    );
    return {
      add: [...skillChange.add, ...mcpChange.add, ...knowledgeChange.add].map((id) =>
        capabilityName(id, skills, mcpServers, knowledgeSources),
      ),
      keep: [...skillChange.keep, ...mcpChange.keep, ...knowledgeChange.keep].map((id) =>
        capabilityName(id, skills, mcpServers, knowledgeSources),
      ),
      remove: [...skillChange.remove, ...mcpChange.remove, ...knowledgeChange.remove].map((id) =>
        capabilityName(id, skills, mcpServers, knowledgeSources),
      ),
    };
  }, [knowledgeSources, mcpServers, pendingSpecialization, selectableKnowledgeSources, selectedKnowledgeSources, selectedMcps, selectedSkills, skills]);

  const discardAndClose = () => {
    clearCreateInstanceDraft(draftStorageKey);
    onOpenChange(false);
  };

  const shellProps = {
    description: activeBlueprint
      ? activeBlueprint.description
      : "Choose a Persona (or start blank), select a compatible Harness, and configure security boundaries.",
    eyebrow: activeBlueprint
      ? `Agent Card · ${activeBlueprint.platformLabel}`
      : "Agent runtime",
    onOpenChange: (next: boolean) => {
      if (mutation.isPending) return;
      if (!next) discardAndClose();
    },
    open,
    title: activeBlueprint
      ? `Create Instance · ${activeBlueprint.name}`
      : "Create Agent",
    width: "xl" as const,
  };

  if (!draftHydrated)
    return (
      <EntitySheet
        {...shellProps}
        footer={
          <Button variant="outline" onClick={discardAndClose}>
            Cancel
          </Button>
        }
      >
        <div className="flex min-h-72 items-center justify-center border text-sm text-muted-foreground">
          Restoring your creation draft…
        </div>
      </EntitySheet>
    );

  if (resourceCatalog.isPending)
    return (
      <EntitySheet
        {...shellProps}
        footer={
          <Button variant="outline" onClick={discardAndClose}>
            Cancel
          </Button>
        }
      >
        <div className="flex min-h-72 items-center justify-center border text-sm text-muted-foreground">
          Loading Toolbox presets and resource catalog from PostgreSQL…
        </div>
      </EntitySheet>
    );
  if (resourceCatalog.error)
    return (
      <EntitySheet
        {...shellProps}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" onClick={discardAndClose}>
              Close
            </Button>
            <Button onClick={() => void resourceCatalog.refetch()}>
              Try again
            </Button>
          </div>
        }
      >
        <p
          role="alert"
          className="border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive"
        >
          {resourceCatalog.error.message}
        </p>
      </EntitySheet>
    );
  if (!specialization)
    return (
      <EntitySheet
        {...shellProps}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" onClick={discardAndClose}>
              Close
            </Button>
            <Button onClick={() => void resourceCatalog.refetch()}>
              Refresh catalog
            </Button>
          </div>
        }
      >
        <p
          role="alert"
          className="border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive"
        >
          The PostgreSQL catalog does not contain a Toolbox preset.
        </p>
      </EntitySheet>
    );

  return (
    <>
      <EntitySheet
        {...shellProps}
        bodyClassName="p-0 sm:p-0"
        footer={
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            {step === 0 ? (
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending}
                onClick={discardAndClose}
              >
                Cancel
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={mutation.isPending}
                onClick={() => setStep((current) => Math.max(0, current - 1))}
              >
                <ArrowLeft /> Back
              </Button>
            )}
            {step === 0 ? (
              <FooterAction
                reason={
                  specializationId !== BLANK_PERSONA_ID &&
                  currentSystemPrompt.trim().length < 10
                    ? "System Prompt requires at least 10 characters."
                    : ""
                }
              >
                <Button
                  type="button"
                  aria-describedby={
                    specializationId !== BLANK_PERSONA_ID &&
                    currentSystemPrompt.trim().length < 10
                      ? "create-instance-action-reason"
                      : undefined
                  }
                  disabled={
                    specializationId !== BLANK_PERSONA_ID &&
                    currentSystemPrompt.trim().length < 10
                  }
                  onClick={() => setStep(1)}
                >
                  Next: Harness &amp; Memory <ArrowRight />
                </Button>
              </FooterAction>
            ) : step === 1 ? (
              <form.Subscribe
                selector={(state) => [
                  state.values.agentPlatform,
                ]}
              >
                {([agentPlatform]) => {
                  const selectedPlatform = agentPlatform as AgentPlatformId;
                  const incompatible = harnessCompatibility[selectedPlatform] && !harnessCompatibility[selectedPlatform].compatible;
                  const unavailableMemory = durableMemoryAvailable
                    && supportsDurableMemoryPlatform(
                      selectedPlatform,
                    )
                    && durableMemoryId !== nativeMemorySelection
                    && Boolean(durableMemoryId)
                    && !availableDurableMemories.some(
                      (item) => item.id === durableMemoryId,
                    );
                  const reason = incompatible
                    ? harnessCompatibility[selectedPlatform].reason ?? "Selected Harness is not compatible with this Persona."
                    : unavailableMemory
                      ? "Choose an available Memory or create a new one."
                      : "";
                  return (
                    <FooterAction reason={reason}>
                      <Button
                        type="button"
                        aria-describedby={reason ? "create-instance-action-reason" : undefined}
                        disabled={Boolean(reason)}
                        onClick={() => setStep(2)}
                      >
                        Next: Security Boundaries <ArrowRight />
                      </Button>
                    </FooterAction>
                  );
                }}
              </form.Subscribe>
            ) : step === 2 ? (
              <form.Subscribe
                selector={(state) => [
                  state.values.policyId,
                  state.values.accessPolicyIds,
                ]}
              >
                {([policyId, accessPolicyIds]) => {
                  const selectedIds = Array.isArray(accessPolicyIds)
                    ? accessPolicyIds.map(String)
                    : [];
                  const selectedAreActive = selectedIds.every((id) =>
                    accessPolicies.data?.some(
                      (policy) =>
                        policy.id === id && policy.status === "ACTIVE",
                    ),
                  );
                  const reason = policies.isPending || accessPolicies.isPending
                    ? "Checking security policies…"
                    : policies.error
                      ? "Runtime Policies could not be loaded. Try again above."
                      : accessPolicies.error
                        ? "Access Policies could not be loaded. Try again above."
                        : !String(policyId)
                          ? "Select a Runtime Policy."
                          : !selectedIds.length
                            ? "Select at least one active Access Policy."
                            : !selectedAreActive
                              ? "Replace inactive or unavailable Access Policies."
                              : "";
                  return (
                    <FooterAction key="next-model-budget" reason={reason}>
                      <Button
                        type="button"
                        aria-describedby={reason ? "create-instance-action-reason" : undefined}
                        disabled={Boolean(reason)}
                        onClick={() => setStep(3)}
                      >
                        Next: Model &amp; Budget <ArrowRight />
                      </Button>
                    </FooterAction>
                  );
                }}
              </form.Subscribe>
            ) : step === 3 ? (
              <form.Subscribe
                selector={(state) => [state.values.modelRoutingId]}
              >
                {([modelRoutingId]) => {
                  const selectedModelIsReady = modelRoutings.data?.some(
                    (routing) =>
                      routing.id === String(modelRoutingId) &&
                      routing.status === "READY",
                  );
                  const budgetError = validateAgentBudgetDraft(budget);
                  const reason = modelRoutings.isPending
                    ? "Checking Model Routing…"
                    : modelRoutings.error
                      ? "Model Routing could not be loaded. Try again above."
                      : !selectedModelIsReady
                        ? "Select a ready Model Routing."
                        : budgetError;
                  return (
                    <FooterAction key="next-review" reason={reason}>
                      <Button
                        type="button"
                        aria-describedby={reason ? "create-instance-action-reason" : undefined}
                        disabled={Boolean(reason)}
                        onClick={() => setStep(4)}
                      >
                        Next: Review <ArrowRight />
                      </Button>
                    </FooterAction>
                  );
                }}
              </form.Subscribe>
            ) : (
              <form.Subscribe
                selector={(state) => [
                  state.canSubmit,
                  state.isSubmitting,
                  state.values.policyId,
                  state.values.accessPolicyIds,
                  state.values.modelRoutingId,
                ]}
              >
                {([
                  canSubmit,
                  isSubmitting,
                  policyId,
                  accessPolicyIds,
                  modelRoutingId,
                ]) => {
                  const selectedIds = Array.isArray(accessPolicyIds)
                    ? accessPolicyIds.map(String)
                    : [];
                  const selectedAreActive = selectedIds.every((id) =>
                    accessPolicies.data?.some(
                      (policy) =>
                        policy.id === id && policy.status === "ACTIVE",
                    ),
                  );
                  const selectedModelIsReady = modelRoutings.data?.some(
                    (routing) =>
                      routing.id === String(modelRoutingId) &&
                      routing.status === "READY",
                  );
                  const reason = policies.isPending
                    || accessPolicies.isPending
                    || modelRoutings.isPending
                    ? "Checking policies and routing…"
                    : policies.error
                      || accessPolicies.error
                      || modelRoutings.error
                      ? "Resolve the policy or routing loading error before creating."
                      : !canSubmit
                        ? "Review the required fields before creating this Agent."
                        : !String(policyId)
                          || !selectedIds.length
                          || !selectedAreActive
                          ? "Complete the required Security Boundaries."
                          : !selectedModelIsReady
                            ? "Select a ready Model Routing."
                            : "";
                  return (
                    <FooterAction key="approve-create" reason={reason}>
                      <Button
                        type="button"
                        aria-describedby={reason ? "create-instance-action-reason" : undefined}
                        disabled={
                          Boolean(reason) ||
                          Boolean(isSubmitting) ||
                          mutation.isPending ||
                          accessPolicies.isPending ||
                          accessPolicies.isError ||
                          modelRoutings.isPending ||
                          modelRoutings.isError
                        }
                        onClick={() => void form.handleSubmit()}
                      >
                        <ShieldCheck />{" "}
                        {mutation.isPending
                          ? "Creating Agent…"
                          : "Approve and Create Agent"}
                      </Button>
                    </FooterAction>
                  );
                }}
              </form.Subscribe>
            )}
          </div>
        }
      >
        <CreationFlow
          steps={steps}
          currentStep={step}
          onStepChange={setStep}
          progressLabel={t("progressLabel")}
          orientation="sidebar"
        >
          <div className="mb-4 flex items-center justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => setYamlImportOpen(true)}
            >
              <FileCode2 className="size-3.5" />
              Paste YAML
            </Button>
          </div>
          {restoredDraft ? (
            <p
              role="status"
              className="border-l-2 border-primary bg-primary/5 px-4 py-3 text-xs leading-5"
            >
              Your unfinished Agent draft was restored for this browser tab.
            </p>
          ) : null}
          {step === 0 ? (
            <CreationReadinessNotice
              accessPolicies={accessPolicies.data ?? []}
              accessPoliciesError={accessPolicies.error}
              accessPoliciesPending={accessPolicies.isPending}
              onRetryAccessPolicies={() => void accessPolicies.refetch()}
              modelRoutings={modelRoutings.data ?? []}
              modelRoutingsError={modelRoutings.error}
              modelRoutingsPending={modelRoutings.isPending}
              onRetryModelRoutings={() => void modelRoutings.refetch()}
              onRetryRuntimePolicies={() => void policies.refetch()}
              projectId={projectId}
              runtimePolicies={policies.data?.policies ?? []}
              runtimePoliciesError={policies.error}
              runtimePoliciesPending={policies.isPending}
            />
          ) : null}
          <form
            onSubmit={(event) => event.preventDefault()}
            className="min-w-0 space-y-5"
          >
            {step === 0 ? (
              <ToolboxStep
                nativeToolsOnly={false}
                supportsKnowledgeSources
                compatibilityByPlatform={harnessCompatibility}
                canManageProject={permissions.canManageProject}
                specialization={specialization}
                specializations={specializations}
                skills={skills.filter((item) => item.id !== hindsightCodingSkillId)}
                mcpServers={mcpServers}
                knowledgeSources={knowledgeSources}
                embeddingModelReady={embeddingModelReady}
                embeddingModelsError={modelDeployments.error}
                embeddingModelsPending={modelDeployments.isPending}
                customSystemPrompt={customSystemPrompt}
                selectedSkillIds={selectedIds(selectedSkills)}
                selectedMcpServerIds={selectedIds(selectedMcps)}
                selectedKnowledgeSourceIds={selectedIds(
                  selectedKnowledgeSources,
                )}
                onCustomSystemPromptChange={(value) => {
                  setCustomSystemPrompt(value);
                  setSystemPrompt(value);
                  setInstructionsTouched(true);
                }}
                onSpecializationChange={requestSpecializationChange}
                onSystemPromptChange={(value) => {
                  setSystemPrompt(value);
                  setInstructionsTouched(true);
                }}
                systemPrompt={currentSystemPrompt}
                onSkillIdsChange={(ids) => {
                  setSelectedSkills(
                    updateCapabilitySelection(selectedSkills, ids),
                  );
                  setSkillsTouched(true);
                }}
                onMcpServerIdsChange={(ids) => {
                  setSelectedMcps(
                    updateCapabilitySelection(selectedMcps, ids),
                  );
                  setMcpsTouched(true);
                }}
                onKnowledgeSourceIdsChange={(ids) => {
                  setSelectedKnowledgeSources(
                    updateCapabilitySelection(selectedKnowledgeSources, ids),
                  );
                  setKnowledgeSourcesTouched(true);
                }}
              />
            ) : null}

            {step === 1 ? (
              <form.Subscribe
                selector={(state) => [
                  state.values.agentPlatform,
                  state.values.servingMode,
                ]}
              >
                {([agentPlatform, servingMode]) => (
                  <AgentFoundationStep
                    name={generatedAgentName}
                    agentPlatform={agentPlatform as AgentPlatformId}
                    compatibilityByPlatform={harnessCompatibility}
                    servingMode={servingMode as HarnessServingMode}
                    durableMemories={durableMemories.data?.items ?? []}
                    durableMemoriesLoading={durableMemories.isPending}
                    durableMemoryAvailable={durableMemoryAvailable}
                    durableMemoryFeatureEnabled={durableMemoryFeatureEnabled}
                    durableMemoryId={durableMemoryId}
                    embeddingModelsError={modelDeployments.error}
                    embeddingModelsPending={modelDeployments.isPending}
                    canManageProject={permissions.canManageProject}
                    onRegenerateName={() => setNameSuffix(generateAgentNameSuffix())}
                    onAgentPlatformChange={(value) => {
                      const nextMode =
                        getAgentPlatformDefinition(value).capabilities.defaultMode;
                      const values = {
                        ...draftFormValues,
                        agentPlatform: value,
                        servingMode: nextMode,
                      };
                      form.setFieldValue("agentPlatform", value);
                      form.setFieldValue("servingMode", nextMode);
                      setDraftFormValues(values);
                      persistDraftSnapshot(values);
                    }}
                    onServingModeChange={(mode) => {
                      const values = {
                        ...draftFormValues,
                        servingMode: mode,
                      };
                      form.setFieldValue("servingMode", mode);
                      setDraftFormValues(values);
                      persistDraftSnapshot(values);
                    }}
                    onDurableMemoryIdChange={setDurableMemoryId}
                  />
                )}
              </form.Subscribe>
            ) : null}

            {step === 2 ? (
              <Card>
                <CardHeader className="border-b pb-4">
                  <CardTitle>Security Boundaries</CardTitle>
                  <CardDescription>
                    Configure Access Policies, OpenShell Runtime Policy, and SPIFFE Workload Identity for this Agent.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <section
                    className="space-y-2"
                    aria-label="Access Policies"
                  >
                    <form.Field name="accessPolicyIds">
                      {(field) => {
                        const selectedIds = field.state.value;
                        const invalidIds = selectedIds.filter(
                          (id) =>
                            !accessPolicies.data?.some(
                              (policy) =>
                                policy.id === id && policy.status === "ACTIVE",
                            ),
                        );
                        const missingIds = selectedIds.filter(
                          (id) =>
                            !accessPolicies.data?.some(
                              (policy) => policy.id === id,
                            ),
                        );
                        const activeCount = (accessPolicies.data ?? []).filter(
                          (policy) => policy.status === "ACTIVE",
                        ).length;
                        return (
                          <div className="space-y-2">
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
                              value={selectedIds}
                              options={accessPolicyOptions}
                              maxSelected={64}
                              disabled={
                                accessPolicies.isPending ||
                                accessPolicies.isError ||
                                !activeCount
                              }
                              placeholder={
                                accessPolicies.isPending
                                  ? "Loading Access Policies…"
                                  : "Select one or more active policies…"
                              }
                              searchPlaceholder="Search Access Policies…"
                              emptyMessage="No Access Policies match"
                              onValueChange={(ids) => {
                                const values = {
                                  ...draftFormValues,
                                  accessPolicyIds: ids,
                                };
                                field.handleChange(ids);
                                setDraftFormValues(values);
                                persistDraftSnapshot(values);
                              }}
                            />
                            {accessPolicies.isError ? (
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
                            ) : !accessPolicies.isPending &&
                              !accessPolicies.data?.length ? (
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
                                  A selected policy is missing or no longer
                                  active. Remove it or choose an active
                                  replacement.
                                </p>
                                {missingIds.length ? (
                                  <Button
                                    type="button"
                                    className="mt-2"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      const availableIds = selectedIds.filter(
                                        (id) => !missingIds.includes(id),
                                      );
                                      const values = {
                                        ...draftFormValues,
                                        accessPolicyIds: availableIds,
                                      };
                                      field.handleChange(availableIds);
                                      setDraftFormValues(values);
                                      persistDraftSnapshot(values);
                                    }}
                                  >
                                    Remove unavailable references (
                                    {missingIds.length})
                                  </Button>
                                ) : null}
                              </div>
                            ) : !selectedIds.length ? (
                              <p className="text-xs text-muted-foreground">
                                At least one active Access Policy is required.
                              </p>
                            ) : selectedIds.length >= 64 ? (
                              <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
                                Maximum of 64 Access Policies reached.
                              </p>
                            ) : null}
                          </div>
                        );
                      }}
                    </form.Field>
                  </section>

                  <section
                    className="space-y-2 border-t pt-5"
                    aria-label="Runtime Policy"
                  >
                    <form.Field name="policyId">
                      {(field) => (
                        <div className="space-y-2">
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
                          <Select
                            required
                            value={field.state.value}
                            disabled={
                              policies.isPending || Boolean(policies.error)
                            }
                            onValueChange={(policyId) => {
                              const values = {
                                ...draftFormValues,
                                policyId,
                              };
                              field.handleChange(policyId);
                              setDraftFormValues(values);
                              persistDraftSnapshot(values);
                            }}
                          >
                            <SelectTrigger
                              id="instance-sandbox-policy"
                              aria-label="Runtime Policy"
                              className="h-auto min-h-11 w-full py-2"
                            >
                              <SelectValue
                                placeholder={
                                  policies.isPending
                                    ? "Loading Runtime Policies…"
                                    : "Select a Runtime Policy"
                                }
                              >
                                {(() => {
                                  const selectedPolicy =
                                    policies.data?.policies.find(
                                      (policy) =>
                                        policy.id === field.state.value,
                                    );
                                  return selectedPolicy ? (
                                    <SandboxPolicyIdentity
                                      policy={selectedPolicy}
                                    />
                                  ) : null;
                                })()}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {policies.data?.policies.map((policy) => (
                                <SelectItem
                                  key={policy.id}
                                  value={policy.id}
                                  className="py-2.5"
                                >
                                  <SandboxPolicyIdentity
                                    policy={policy}
                                    showDescription
                                  />
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {policies.error ? (
                            <p
                              role="alert"
                              className="text-xs text-destructive"
                            >
                              {policies.error.message}
                            </p>
                          ) : null}
                        </div>
                      )}
                    </form.Field>
                  </section>

                  <section
                    className="space-y-3 border-t pt-5"
                    aria-label="Workload Identity (SPIFFE / SVID)"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-2">
                        <SpiffeIcon className="size-4" />
                        <span className="text-sm font-medium">
                          Workload Identity (SPIFFE / SVID)
                        </span>
                        {workloadIdentity.isPending ? null : (
                          <StatusBadge
                            label={
                              workloadIdentity.data?.enabled
                                ? "Auto-issued"
                                : "Unavailable"
                            }
                            tone={
                              workloadIdentity.data?.enabled
                                ? "success"
                                : "danger"
                            }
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
                          <strong className="font-medium text-foreground">
                            X.509 &amp; JWT SVID
                          </strong>{" "}
                          at{" "}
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
                            <dt className="text-[11px] text-muted-foreground">
                              Attestation rule
                            </dt>
                            <dd className="mt-0.5 font-mono text-[11px] text-foreground">
                              relay-openshell-sandbox-agents · TTL{" "}
                              {workloadIdentity.data.attestationRules.find(
                                (rule) =>
                                  rule.name === "relay-openshell-sandbox-agents",
                              )?.ttl ?? "1h"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[11px] text-muted-foreground">
                              SVID delivery
                            </dt>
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

                  <section
                    className="border-t pt-5"
                    aria-label="Tali Guardrails"
                  >
                    <GuardrailsPolicyPicker
                      value={selectedGuardrailIds}
                      onChange={setSelectedGuardrailIds}
                    />
                  </section>
                </CardContent>
              </Card>
            ) : null}

            {step === 3 ? (
              <Card>
                <CardHeader className="border-b pb-4">
                  <CardTitle>Model &amp; Budget</CardTitle>
                  <CardDescription>
                    Select Model Routing and configure rolling window and lifetime spend quotas for this Agent.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <section
                    className="space-y-2"
                    aria-label="Model Routing"
                  >
                    <form.Field name="modelRoutingId">
                      {(field) => {
                        const selectedRouting = modelRoutings.data?.find(
                          (routing) => routing.id === field.state.value,
                        );
                        const hasReadyRouting = modelRoutings.data?.some(
                          (routing) => routing.status === "READY",
                        );
                        return (
                          <div className="space-y-2">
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
                              <nav
                                aria-label="Manage routing settings"
                                className="flex items-center gap-4"
                              >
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
                              value={field.state.value}
                              disabled={
                                modelRoutings.isPending ||
                                modelRoutings.isError ||
                                !modelRoutings.data?.length
                              }
                              onValueChange={(modelRoutingId) => {
                                const values = {
                                  ...draftFormValues,
                                  modelRoutingId,
                                };
                                field.handleChange(modelRoutingId);
                                setDraftFormValues(values);
                                persistDraftSnapshot(values);
                              }}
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
                                  {selectedRouting ? (
                                    <ModelRoutingIdentity
                                      routing={selectedRouting}
                                    />
                                  ) : null}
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
                                    <ModelRoutingIdentity
                                      routing={routing}
                                      showDescription
                                    />
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {modelRoutings.isError ? (
                              <div
                                className="text-xs text-destructive"
                                role="alert"
                              >
                                <p>{modelRoutings.error.message}</p>
                                <Button
                                  className="mt-2"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void modelRoutings.refetch()}
                                >
                                  Try again
                                </Button>
                              </div>
                            ) : !modelRoutings.isPending &&
                              !modelRoutings.data?.length ? (
                              <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
                                Configure routing before creating an Agent.
                              </p>
                            ) : !modelRoutings.isPending &&
                              !hasReadyRouting ? (
                              <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
                                No ready routing is available. Resolve validation before creating an Agent.
                              </p>
                            ) : selectedRouting?.status !== "READY" ? (
                              <p className="border-l-2 border-warning-border bg-warning-surface px-3 py-2 text-xs text-warning">
                                Select a ready routing to continue.
                              </p>
                            ) : null}
                          </div>
                        );
                      }}
                    </form.Field>
                  </section>

                  <section
                    className="border-t pt-5"
                    aria-label="Budget & Quotas"
                  >
                    <AgentBudgetFields value={budget} onChange={setBudget} />
                  </section>
                </CardContent>
              </Card>
            ) : null}

            {step === 4 ? (
              <form.Subscribe selector={(state) => state.values}>
                {(values) => {
                  const selectedRoutingName =
                    modelRoutings.data?.find(
                      (routing) => routing.id === values.modelRoutingId,
                    )?.name ?? "Unavailable";
                  const selectedAccessPolicyNames = (accessPolicies.data ?? [])
                    .filter((policy) => values.accessPolicyIds.includes(policy.id))
                    .map((policy) => policy.name);
                  const harnessPresentation = getAgentPlatformPresentation(
                    values.agentPlatform,
                  );
                  const servingModeLabel =
                    values.servingMode === "service"
                      ? "Service"
                      : values.servingMode === "hybrid"
                        ? "Hybrid"
                        : "Interactive";
                  const memoryLabel = !supportsNativeMemoryPlatform(
                    values.agentPlatform,
                  )
                    ? "Not available"
                    : durableMemoryId === nativeMemorySelection ||
                        !supportsDurableMemoryPlatform(values.agentPlatform)
                      ? "Native Memory"
                      : durableMemoryAvailable && durableMemoryId
                        ? availableDurableMemories.find(
                            (item) => item.id === durableMemoryId,
                          )?.displayName ?? "Durable Memory"
                        : durableMemoryAvailable
                          ? "Durable Memory (automatic)"
                          : "Native Memory";
                  const systemPromptStatus =
                    specialization.id === BLANK_PERSONA_ID
                      ? customSystemPrompt.trim()
                        ? "Overridden"
                        : "Blank"
                      : specialization.id === "custom" ||
                          currentSystemPrompt !== specialization.systemPrompt
                        ? "Overridden"
                        : "Inherited from Persona";
                  const manifestYaml = serializeAgentManifestYaml(
                    {
                      name: generatedAgentName,
                      personaId: specializationId,
                      systemPrompt: currentSystemPrompt,
                      agentPlatform: values.agentPlatform,
                      servingMode: values.servingMode,
                      memoryId:
                        durableMemoryId === nativeMemorySelection
                          ? ""
                          : durableMemoryId,
                      skillIds: selectedIds(reviewSkills),
                      mcpServerIds: selectedIds(selectedMcps),
                      vectorDatabaseIds: selectedIds(selectedKnowledgeSources),
                      runtimePolicyId: values.policyId,
                      accessPolicyIds: values.accessPolicyIds,
                      modelRoutingId: values.modelRoutingId,
                      budget,
                    },
                    manifestLookup,
                  );
                  return (
                    <AgentReviewPanel
                      manifestYaml={manifestYaml}
                      onEditStep={setStep}
                      onOpenImportYaml={() => setYamlImportOpen(true)}
                      warnings={(
                        <ReviewAssessment
                          accessPolicyNames={selectedAccessPolicyNames}
                          incompleteMcpNames={incompleteMcps
                            .map((item) => item?.name)
                            .filter((name): name is string => Boolean(name))}
                        />
                      )}
                      summary={{
                        agentName: generatedAgentName,
                        personaId: specialization.id,
                        personaName: specialization.name,
                        systemPromptStatus,
                        harnessName: harnessPresentation.name,
                        servingModeLabel,
                        memoryLabel,
                        runtimePolicyName: policyName(values.policyId),
                        accessPolicyNames: selectedAccessPolicyNames,
                        modelRoutingName: selectedRoutingName,
                        budgetSummary: formatBudgetSummary(budget, tBudget, formatting),
                        skillNames: [
                          ...(bundledMemorySkill
                            ? ["Hindsight Coding Agent Memory"]
                            : []),
                          ...reviewSkills.map((item) =>
                            capabilityName(
                              item.id,
                              skills,
                              mcpServers,
                              knowledgeSources,
                            ),
                          ),
                        ],
                        mcpServerNames: selectedMcps.map((item) =>
                          capabilityName(
                            item.id,
                            skills,
                            mcpServers,
                            knowledgeSources,
                          ),
                        ),
                        vectorDatabaseNames: selectedKnowledgeSources.map(
                          (item) =>
                            knowledgeSources.find(
                              (source) => source.id === item.id,
                            )?.name ?? item.id,
                        ),
                      }}
                    />
                  );
                }}
              </form.Subscribe>
            ) : null}

            {mutation.error ? (
              <p
                role="alert"
                className="border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
              >
                {mutation.error.message}
              </p>
            ) : null}
          </form>
        </CreationFlow>
      </EntitySheet>
      <AgentYamlImportSheet
        open={yamlImportOpen}
        onOpenChange={setYamlImportOpen}
        lookup={manifestLookup}
        onApply={applyYamlManifest}
      />
      {pendingSpecialization ? (
        <ChangeToolboxPresetDialog
          open
          add={pendingChange.add}
          keep={pendingChange.keep}
          remove={pendingChange.remove}
          fromName={specialization.name}
          toName={pendingSpecialization.name}
          instructionsCustomized={instructionsTouched}
          onCancel={() => setPendingSpecializationId(null)}
          onConfirm={() => applySpecialization(pendingSpecialization.id)}
        />
      ) : null}
    </>
  );
}

function FooterAction({
  children,
  reason,
}: {
  children: ReactNode;
  reason: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 sm:items-end">
      {reason ? (
        <p
          id="create-instance-action-reason"
          role="status"
          className="max-w-sm text-xs leading-5 text-muted-foreground"
        >
          {reason}
        </p>
      ) : null}
      {children}
    </div>
  );
}

function CreationReadinessNotice({
  accessPolicies,
  accessPoliciesError,
  accessPoliciesPending,
  modelRoutings,
  modelRoutingsError,
  modelRoutingsPending,
  onRetryAccessPolicies,
  onRetryModelRoutings,
  onRetryRuntimePolicies,
  projectId,
  runtimePolicies,
  runtimePoliciesError,
  runtimePoliciesPending,
}: {
  accessPolicies: readonly AccessPolicy[];
  accessPoliciesError: Error | null;
  accessPoliciesPending: boolean;
  modelRoutings: readonly ModelRouting[];
  modelRoutingsError: Error | null;
  modelRoutingsPending: boolean;
  onRetryAccessPolicies: () => void;
  onRetryModelRoutings: () => void;
  onRetryRuntimePolicies: () => void;
  projectId: string;
  runtimePolicies: readonly SandboxPolicy[];
  runtimePoliciesError: Error | null;
  runtimePoliciesPending: boolean;
}) {
  const pending = accessPoliciesPending
    || modelRoutingsPending
    || runtimePoliciesPending;
  const hasActiveAccessPolicy = accessPolicies.some(
    (policy) => policy.status === "ACTIVE",
  );
  const hasReadyRouting = modelRoutings.some(
    (routing) => routing.status === "READY",
  );
  const hasError = Boolean(
    accessPoliciesError || modelRoutingsError || runtimePoliciesError,
  );
  const hasMissingPrerequisite = !pending
    && (!hasActiveAccessPolicy || !runtimePolicies.length || !hasReadyRouting);

  if (!pending && !hasError && !hasMissingPrerequisite) return null;

  return (
    <section
      aria-labelledby="creation-readiness-heading"
      className="border-l-2 border-amber-500 bg-amber-500/5 px-4 py-3"
    >
      <div className="flex items-start gap-3">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
        <div className="min-w-0 flex-1">
          <h3 id="creation-readiness-heading" className="text-sm font-semibold">
            Creation readiness
          </h3>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Resolve these Project prerequisites before the final review. Your
            draft stays in this browser tab if you leave to configure them.
          </p>
          <ul className="mt-3 space-y-2 text-xs leading-5">
            {pending ? (
              <li role="status">Checking policies and routing…</li>
            ) : null}
            {accessPoliciesError ? (
              <li className="flex flex-wrap items-center gap-x-2">
                <span>Access Policies could not be loaded.</span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto min-h-0 p-0 text-current"
                  onClick={onRetryAccessPolicies}
                >
                  Try again
                </Button>
              </li>
            ) : !accessPoliciesPending && !hasActiveAccessPolicy ? (
              <li>
                <Button
                  asChild
                  variant="link"
                  size="sm"
                  className="h-auto min-h-0 p-0 text-current"
                >
                  <Link to="/$projectId/access-policies" params={{ projectId }}>
                    Create or activate an Access Policy
                  </Link>
                </Button>
              </li>
            ) : null}
            {runtimePoliciesError ? (
              <li className="flex flex-wrap items-center gap-x-2">
                <span>Sandbox Policies could not be loaded.</span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto min-h-0 p-0 text-current"
                  onClick={onRetryRuntimePolicies}
                >
                  Try again
                </Button>
              </li>
            ) : !runtimePoliciesPending && !runtimePolicies.length ? (
              <li>
                <Button
                  asChild
                  variant="link"
                  size="sm"
                  className="h-auto min-h-0 p-0 text-current"
                >
                  <Link to="/$projectId/runtime-policies" params={{ projectId }}>
                    Configure a Sandbox Policy
                  </Link>
                </Button>
              </li>
            ) : null}
            {modelRoutingsError ? (
              <li className="flex flex-wrap items-center gap-x-2">
                <span>Model Routing could not be loaded.</span>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto min-h-0 p-0 text-current"
                  onClick={onRetryModelRoutings}
                >
                  Try again
                </Button>
              </li>
            ) : !modelRoutingsPending && !hasReadyRouting ? (
              <li>
                <Button
                  asChild
                  variant="link"
                  size="sm"
                  className="h-auto min-h-0 p-0 text-current"
                >
                  <Link
                    to="/$projectId/setting"
                    params={{ projectId }}
                    search={{ section: "routing" }}
                  >
                    Configure a ready Model Routing
                  </Link>
                </Button>
              </li>
            ) : null}
          </ul>
        </div>
      </div>
    </section>
  );
}

function ReviewGroup({
  children,
  description,
  title,
}: {
  children: ReactNode;
  description?: string;
  title: string;
}) {
  return (
    <section className="py-5 first:pt-0">
      <div className="mb-4">
        <h3 className="text-sm font-semibold">{title}</h3>
        {description ? (
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function ReviewFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-semibold">{value}</dd>
    </div>
  );
}

function ReviewSection({
  children,
  title,
}: {
  children: ReactNode;
  title: string;
}) {
  return (
    <section>
      <h4 className="mb-3 text-sm font-semibold">{title}</h4>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

function ReviewPill({
  label,
  source,
}: {
  label: string;
  source: SelectedCapability["source"] | "memory";
}) {
  return (
    <span className="mb-1.5 mr-1.5 inline-flex min-h-8 items-center gap-2 rounded-sm border bg-muted/40 px-2.5 text-xs font-medium">
      {label}
      <span className="text-[10px] font-normal text-muted-foreground">
        {source === "memory" ? "Memory" : source === "specialization" ? "Preset" : "Added"}
      </span>
    </span>
  );
}

function EmptyReview({ label }: { label: string }) {
  return <p className="text-xs text-muted-foreground">{label}</p>;
}

function ModelRoutingIdentity({
  routing,
  showDescription = false,
}: {
  routing: ModelRouting;
  showDescription?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3 text-left">
      <span className="grid size-8 shrink-0 place-items-center rounded-sm border border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400">
        <Route className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <strong className="text-sm">{routing.name}</strong>
          {routing.isDefault ? (
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Project default
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {routing.publicModelAlias} · {routing.status.replaceAll("_", " ")}
        </span>
        {showDescription && routing.description ? (
          <span className="mt-0.5 block max-w-lg truncate text-[11px] text-muted-foreground">
            {routing.description}
          </span>
        ) : null}
      </span>
    </span>
  );
}

function SandboxPolicyIdentity({
  policy,
  showDescription = false,
}: {
  policy: SandboxPolicy;
  showDescription?: boolean;
}) {
  return (
    <span className="flex min-w-0 items-center gap-3 text-left">
      <span className="grid size-8 shrink-0 place-items-center rounded-sm border border-indigo-500/25 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
        <ShieldCheck className="size-4" />
      </span>
      <span className="min-w-0">
        <strong className="block text-sm">{policy.name}</strong>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {policy.networkAccess}
        </span>
        {showDescription ? (
          <span className="mt-0.5 block max-w-lg truncate text-[11px] text-muted-foreground">
            {policy.description}
          </span>
        ) : null}
      </span>
    </span>
  );
}

function FieldLabel({
  htmlFor,
  label,
  required = false,
  tip,
}: {
  htmlFor?: string;
  label: string;
  required?: boolean;
  tip: string;
}) {
  return (
    <div className="flex items-center gap-0.5">
      <Label htmlFor={htmlFor} required={required}>{label}</Label>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`About ${label}`}
            className="relative inline-flex size-8 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors after:absolute after:-inset-1.5 after:content-[''] hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            <CircleHelp className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          sideOffset={6}
          className="max-w-72 leading-5"
        >
          {tip}
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

function ReviewAssessment({
  accessPolicyNames,
  incompleteMcpNames,
}: {
  accessPolicyNames: readonly string[];
  incompleteMcpNames: readonly string[];
}) {
  const warnings = [
    ...(!accessPolicyNames.length
      ? [
          "Select at least one active Access Policy before creating this Agent.",
        ]
      : []),
    ...(incompleteMcpNames.length
      ? [
          `Complete the connection or access request for ${incompleteMcpNames.join(", ")} before relying on those tools.`,
        ]
      : []),
  ];

  return (
    <StatusBanner
      tone={warnings.length ? "warning" : "success"}
      title={warnings.length ? "Ready with attention required" : "Ready to create"}
    >
      <p>
        Required deployment controls are complete: Agent definition, Memory,
        capabilities, Access Policies, Sandbox Policy, and Routing.
      </p>
      {accessPolicyNames.length ? (
        <p className="mt-2">
          <span>Effective Access Policies:</span>{" "}
          <strong className="font-semibold text-foreground">{accessPolicyNames.join(", ")}</strong>
        </p>
      ) : null}
      {warnings.length ? (
        <ul className="mt-2 space-y-1 text-foreground">
          {warnings.map((warning) => (
            <li key={warning}>• {warning}</li>
          ))}
        </ul>
      ) : null}
    </StatusBanner>
  );
}
