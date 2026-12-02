import type { AgentSpecializationDefinition } from "@tali/contracts";

export type SpecializationId = string;
export type Specialization = AgentSpecializationDefinition;

export const BLANK_PERSONA_ID = "__blank__";

export const BLANK_PERSONA: Specialization = {
  id: BLANK_PERSONA_ID,
  name: "None (Start blank)",
  roleLabel: "Blank",
  icon: "sparkles",
  description:
    "Start without a Persona. Compatible with all Harnesses (Hermes, OpenClaw, Codex, Claude Code).",
  systemPrompt: "",
  defaultSkillIds: [],
  defaultMcpServerIds: [],
  defaultKnowledgeSourceIds: [],
};

export function getSpecialization(
  specializations: readonly Specialization[],
  id: SpecializationId,
): Specialization {
  if (!id || id === BLANK_PERSONA_ID) {
    return BLANK_PERSONA;
  }
  return specializations.find((item) => item.id === id) ?? BLANK_PERSONA;
}
