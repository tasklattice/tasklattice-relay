import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  defaultAgentPlatformId,
  getAgentPlatformDefinition,
  hasValidatedEmbeddingModel,
  hindsightCodingSkillId,
  type AgentBudgetConfiguration,
  type AgentPlatformId,
  type CreateInstanceInput,
} from "@tali/contracts";
import {
  ArrowLeft,
  ArrowRight,
  FileCode2,
  ShieldCheck,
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
  DEFAULT_AGENT_BUDGET,
  formatBudgetSummary,
  validateAgentBudgetDraft,
} from "@/components/agents/agent-budget-step";
import { parseAgentBlueprintConfiguration } from "@/components/agents/agent-blueprint-config";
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
  blueprintInstanceName,
  buildAgentName,
  generateAgentNameSuffix,
} from "@/components/agents/agent-name-generator";
import {
  evaluateAllHarnessCompatibility,
  resolveCompatibleHarness,
} from "@/components/agents/persona-harness-compatibility";
import {
  CREATE_INSTANCE_STEP_SLUGS,
  capabilityName,
  clearCreateInstanceDraft,
  createInstanceDraftStorageKey,
  parseCreateInstanceStep,
  readCreateInstanceDraft,
  selectedIds,
  writeCreateInstanceDraft,
  type CreateInstanceDraft,
  type CreateInstanceFormValues,
  type CreateInstanceStepSlug,
} from "@/components/agents/create-instance-draft";
import {
  CreationReadinessNotice,
  FooterAction,
  ReviewAssessment,
} from "@/components/agents/create-instance-helpers";
import {
  ModelBudgetStep,
  SecurityBoundariesStep,
} from "@/components/agents/create-instance-governance-steps";
import { CreationFlow } from "@/components/shared/creation-flow";
import { EntitySheet } from "@/components/shared/entity-sheet";
import { Button } from "@/components/ui/button";
import type { MultiSelectOption } from "@/components/ui/multi-select-combobox";
import { api } from "@/lib/api";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";
import { useProjectQueryScope } from "@/hooks/use-project-query-scope";
import { usePlatformFormatting } from "@/hooks/use-platform-formatting";
import { useCurrentProjectId, useProject } from "@/hooks/use-project";
import { useProjectPermissions } from "@/hooks/use-project-permissions";

export {
  CREATE_INSTANCE_STEP_SLUGS,
  parseCreateInstanceStep,
  type CreateInstanceStepSlug,
};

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
    initialBlueprintId,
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
  const [regeneratedName, setRegeneratedName] = useState(false);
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
  const gardenBlueprintQuery = useQuery({
    queryKey: scope.key("agent-garden"),
    queryFn: api.getAgentGarden,
    enabled: Boolean(initialBlueprintId && open),
  });
  // The Garden provisions project-local MCP and policy records on first use.
  const catalogReady = !initialBlueprintId || gardenBlueprintQuery.isSuccess;
  const resourceCatalog = useQuery({
    queryKey: scope.key("resource-catalog"),
    queryFn: api.getResourceCatalog,
    enabled: catalogReady,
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
    enabled: catalogReady,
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
  const blueprintName = activeBlueprint?.configuration.defaultInstanceName;
  const generatedAgentName = (blueprintName && blueprintInstanceName(
    blueprintName, regeneratedName ? nameSuffix.hash : undefined,
  )) || buildAgentName(draftFormValues.agentPlatform, specializationId, nameSuffix, specialization?.name);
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
  const builtInBlueprint = activeBlueprint?.source === "BUILT_IN"
    && activeBlueprint.configuration.onboardingSource === "MANAGED_BLUEPRINT";
  const defaultModelRouting = builtInBlueprint
    ? defaultModelRoutings.find((routing) => routing.status === "READY")
      ?? modelRoutings.data?.find((routing) => routing.status === "READY")
    : defaultModelRoutings.length === 1 ? defaultModelRoutings[0] : undefined;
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
      activeBlueprint.status === "UNAVAILABLE" ||
      (builtInBlueprint && modelRoutings.isPending) ||
      blueprintAppliedRef.current === activeBlueprint.id
    ) {
      return;
    }
    const parsed = parseAgentBlueprintConfiguration(activeBlueprint.configuration);
    if (builtInBlueprint && !modelRoutings.data?.some(
      (routing) => routing.id === parsed.modelRoutingId && routing.status === "READY",
    )) {
      parsed.modelRoutingId = defaultModelRouting?.id;
    }
    const blueprintSkills = availableCapabilityIds(
      parsed.skillIds,
      skills.map((item) => item.id),
    );
    const blueprintMcps = availableCapabilityIds(
      parsed.mcpServerIds,
      mcpServers.map((item) => item.id),
    );
    const blueprintKnowledge = availableCapabilityIds(
      parsed.knowledgeSourceIds,
      selectableKnowledgeSources.map((item) => item.id),
    );

    if (blueprintSkills.length) {
      setSelectedSkills(specializationSelections(blueprintSkills));
    }
    if (blueprintMcps.length) {
      setSelectedMcps(specializationSelections(blueprintMcps));
    }
    if (blueprintKnowledge.length) {
      setSelectedKnowledgeSources(specializationSelections(blueprintKnowledge));
    }
    if (parsed.budget) {
      setBudget(parsed.budget);
    }
    if (parsed.servingMode) {
      form.setFieldValue("servingMode", parsed.servingMode);
    }
    if (parsed.accessPolicyIds.length) {
      form.setFieldValue("accessPolicyIds", parsed.accessPolicyIds);
    }
    if (parsed.policyId) {
      form.setFieldValue("policyId", parsed.policyId);
    }
    if (parsed.guardrailIds.length) {
      setSelectedGuardrailIds(parsed.guardrailIds);
    }
    if (parsed.modelRoutingId) {
      form.setFieldValue("modelRoutingId", parsed.modelRoutingId);
    }
    if (parsed.systemPrompt) {
      setSystemPrompt(parsed.systemPrompt);
      setCustomSystemPrompt(parsed.systemPrompt);
      setSystemPromptInitialized(true);
    }
    if (parsed.durableMemoryId && durableMemoryAvailable) {
      setDurableMemoryId(parsed.durableMemoryId);
    }
    if (activeBlueprint.description) {
      form.setFieldValue("description", activeBlueprint.description);
    }
    setDraftFormValues((current) => ({
      ...current,
      ...(parsed.servingMode ? { servingMode: parsed.servingMode } : {}),
      ...(parsed.accessPolicyIds.length ? { accessPolicyIds: parsed.accessPolicyIds } : {}),
      ...(parsed.policyId ? { policyId: parsed.policyId } : {}),
      ...(parsed.modelRoutingId ? { modelRoutingId: parsed.modelRoutingId } : {}),
      ...(activeBlueprint.description ? { description: activeBlueprint.description } : {}),
    }));
    blueprintAppliedRef.current = activeBlueprint.id;
  }, [
    activeBlueprint,
    builtInBlueprint,
    defaultModelRouting?.id,
    draftHydrated,
    form,
    mcpServers,
    modelRoutings.data,
    modelRoutings.isPending,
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

  if ((catalogReady && resourceCatalog.isPending) || (initialBlueprintId && gardenBlueprintQuery.isPending))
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
  const blueprintError = initialBlueprintId && (!activeBlueprint || activeBlueprint.status === "UNAVAILABLE")
    ? gardenBlueprintQuery.error?.message ?? activeBlueprint?.lastDiscoveryError ?? "The selected Agent Card is unavailable."
    : undefined;
  if (resourceCatalog.error || blueprintError)
    return (
      <EntitySheet
        {...shellProps}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" onClick={discardAndClose}>
              Close
            </Button>
            <Button onClick={() => {
              void resourceCatalog.refetch();
              if (initialBlueprintId) {
                void gardenBlueprintQuery.refetch();
                void accessPolicies.refetch();
              }
            }}>
              Try again
            </Button>
          </div>
        }
      >
        <p
          role="alert"
          className="border-l-2 border-destructive bg-destructive/5 p-4 text-sm text-destructive"
        >
          {blueprintError ?? resourceCatalog.error?.message}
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
                selector={(state) => state.values.agentPlatform}
              >
                {(agentPlatform) => (
                  <AgentFoundationStep
                    name={generatedAgentName}
                    agentPlatform={agentPlatform as AgentPlatformId}
                    compatibilityByPlatform={harnessCompatibility}
                    durableMemories={durableMemories.data?.items ?? []}
                    durableMemoriesLoading={durableMemories.isPending}
                    durableMemoryAvailable={durableMemoryAvailable}
                    durableMemoryFeatureEnabled={durableMemoryFeatureEnabled}
                    durableMemoryId={durableMemoryId}
                    embeddingModelsError={modelDeployments.error}
                    embeddingModelsPending={modelDeployments.isPending}
                    canManageProject={permissions.canManageProject}
                    onRegenerateName={() => {
                      setRegeneratedName(true);
                      setNameSuffix(generateAgentNameSuffix());
                    }}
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
                    onDurableMemoryIdChange={setDurableMemoryId}
                  />
                )}
              </form.Subscribe>
            ) : null}

            {step === 2 ? (
              <form.Subscribe
                selector={(state) => ({
                  accessPolicyIds: state.values.accessPolicyIds,
                  policyId: state.values.policyId,
                })}
              >
                {({ accessPolicyIds, policyId }) => (
                  <SecurityBoundariesStep
                    projectId={projectId}
                    accessPolicyIds={accessPolicyIds}
                    onAccessPolicyIdsChange={(ids) => {
                      const values = { ...draftFormValues, accessPolicyIds: ids };
                      form.setFieldValue("accessPolicyIds", ids);
                      setDraftFormValues(values);
                      persistDraftSnapshot(values);
                    }}
                    accessPolicyOptions={accessPolicyOptions}
                    accessPolicies={accessPolicies}
                    policyId={policyId}
                    onPolicyIdChange={(nextPolicyId) => {
                      const values = { ...draftFormValues, policyId: nextPolicyId };
                      form.setFieldValue("policyId", nextPolicyId);
                      setDraftFormValues(values);
                      persistDraftSnapshot(values);
                    }}
                    policies={policies}
                    workloadIdentity={workloadIdentity}
                    selectedGuardrailIds={selectedGuardrailIds}
                    onGuardrailIdsChange={setSelectedGuardrailIds}
                  />
                )}
              </form.Subscribe>
            ) : null}

            {step === 3 ? (
              <form.Subscribe selector={(state) => state.values.modelRoutingId}>
                {(modelRoutingId) => (
                  <ModelBudgetStep
                    projectId={projectId}
                    modelRoutingId={modelRoutingId}
                    onModelRoutingIdChange={(nextId) => {
                      const values = { ...draftFormValues, modelRoutingId: nextId };
                      form.setFieldValue("modelRoutingId", nextId);
                      setDraftFormValues(values);
                      persistDraftSnapshot(values);
                    }}
                    modelRoutings={modelRoutings}
                    budget={budget}
                    onBudgetChange={setBudget}
                  />
                )}
              </form.Subscribe>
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
