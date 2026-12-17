import {
  harnessServingModes,
  isAgentPlatformId,
  type AgentPlatformId,
  type HarnessServingMode,
} from "@tali/contracts";
import type { SelectedCapability } from "@/components/agents/capability-selection";
import type { SpecializationId } from "@/components/agents/specializations";

export const CREATE_INSTANCE_DRAFT_VERSION = 11;
const CREATE_INSTANCE_DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface CreateInstanceFormValues {
  name: string;
  description: string;
  agentPlatform: AgentPlatformId;
  servingMode: HarnessServingMode;
  policyId: string;
  accessPolicyIds: string[];
  modelRoutingId: string;
}

export interface CreateInstanceDraft {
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

export const CREATE_INSTANCE_STEP_SLUGS = [
  "toolbox",
  "foundation",
  "security",
  "budget",
  "review",
] as const;

export type CreateInstanceStepSlug = (typeof CREATE_INSTANCE_STEP_SLUGS)[number];

export function capabilityName(
  id: string,
  skills: readonly { id: string; name: string }[],
  mcpServers: readonly { id: string; name: string }[],
  knowledgeSources: readonly { id: string; name: string }[],
): string {
  return (
    skills.find((item) => item.id === id)?.name
    ?? mcpServers.find((item) => item.id === id)?.name
    ?? knowledgeSources.find((item) => item.id === id)?.name
    ?? id
  );
}

export function selectedIds(items: readonly SelectedCapability[]): string[] {
  return items.map((item) => item.id);
}

export function createInstanceDraftStorageKey(
  projectId: string,
  initialAgentPlatform: AgentPlatformId,
  initialSpecializationId: string,
  blueprintId?: string,
): string {
  return [
    "tali:create-instance-draft",
    CREATE_INSTANCE_DRAFT_VERSION,
    projectId,
    initialAgentPlatform,
    initialSpecializationId,
    ...(blueprintId ? ["blueprint", blueprintId] : []),
  ].join(":");
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isSelectedCapabilityArray(value: unknown): value is SelectedCapability[] {
  return Array.isArray(value) && value.every((item) => {
    if (!item || typeof item !== "object") return false;
    const candidate = item as { id?: unknown; source?: unknown };
    return typeof candidate.id === "string"
      && (candidate.source === "manual" || candidate.source === "specialization");
  });
}

export function readCreateInstanceDraft(storageKey: string): CreateInstanceDraft | null {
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

export function writeCreateInstanceDraft(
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

export function clearCreateInstanceDraft(storageKey: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(storageKey);
  } catch {
    // The creation flow remains usable when browser storage is unavailable.
  }
}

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
