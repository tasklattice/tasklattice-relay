import type { AgentGardenEntry, CreateInstanceInput } from "@tali/contracts";
import type { PrismaClient } from "../../infra/generated/prisma/client";
import { ProjectStore } from "../projects/project-store";
import { AgentGardenStore } from "./agent-garden-store";
import {
  applyBuiltinSpecialistCreationDefaults,
  ensureBuiltinSpecialistBlueprintById,
  getBuiltinSpecialistBlueprint,
  K8S_READONLY_ALLOWED_TOOLS,
  K8S_READONLY_CARD_ID,
  K8S_READONLY_CORE_TOOLS,
  K8S_READONLY_DISPLAY_NAME,
  K8S_READONLY_POLICY_NAME,
  K8S_READONLY_SYSTEM_PROMPT,
  LEGACY_K8S_READONLY_CARD_ID,
  LEGACY_K8S_READONLY_MCP_ID,
  LEGACY_K8S_READONLY_POLICY_NAME,
  type BuiltinSpecialistBlueprintResult,
} from "./builtin-specialist-blueprints";

export {
  K8S_READONLY_ALLOWED_TOOLS,
  K8S_READONLY_CARD_ID,
  K8S_READONLY_CORE_TOOLS,
  K8S_READONLY_DISPLAY_NAME,
  K8S_READONLY_POLICY_NAME,
  K8S_READONLY_SYSTEM_PROMPT,
  LEGACY_K8S_READONLY_CARD_ID,
  LEGACY_K8S_READONLY_MCP_ID,
  LEGACY_K8S_READONLY_POLICY_NAME,
};

export const DEFAULT_K8S_READONLY_PROJECT_ID = "tp-v3i65n4c7jslo";
const inFlightDefaultInstantiations = new Set<string>();

export type K8sReadonlyCodexBlueprintResult = Omit<BuiltinSpecialistBlueprintResult, "blueprintId">;

export function k8sInspectorCreationDefaults(
  card: AgentGardenEntry,
  blueprint: K8sReadonlyCodexBlueprintResult | null,
): AgentGardenEntry {
  const results = new Map<string, BuiltinSpecialistBlueprintResult>();
  if (blueprint) {
    results.set(K8S_READONLY_CARD_ID, { blueprintId: K8S_READONLY_CARD_ID, ...blueprint });
  }
  return applyBuiltinSpecialistCreationDefaults(card, results);
}

export async function ensureK8sReadonlyCodexBlueprint(
  database: PrismaClient,
  projectId: string,
): Promise<K8sReadonlyCodexBlueprintResult | null> {
  return ensureBuiltinSpecialistBlueprintById(database, projectId, K8S_READONLY_CARD_ID);
}

export type DefaultCodexInstanceCreator = (
  input: CreateInstanceInput,
  ownerUserId: string,
  creationIdempotencyKey: string,
) => Promise<unknown>;

/**
 * Automatically deploys the built-in read-only Kubernetes Operations Agent
 * (`k8s-ops`) in the default Project (`proj1` / `tp-v3i65n4c7jslo`) once both
 * a healthy read-only Self-Hosted Kubernetes MCP server and a READY Model
 * Routing are available.
 *
 * Idempotent & non-respawning: checks existing `agent_records` (including
 * soft-deleted rows matching the creation idempotency key) so deleting the
 * Agent manually will not cause it to be recreated.
 */
export async function ensureDefaultK8sReadonlyCodexInstance(
  database: PrismaClient,
  projectId: string,
  options?: {
    createInstance?: DefaultCodexInstanceCreator;
    targetProjectId?: string;
  },
): Promise<boolean> {
  const allowedProjectId = options?.targetProjectId ?? DEFAULT_K8S_READONLY_PROJECT_ID;
  if (projectId !== allowedProjectId) return false;

  if (inFlightDefaultInstantiations.has(projectId)) return false;
  inFlightDefaultInstantiations.add(projectId);

  try {
    const spec = getBuiltinSpecialistBlueprint(K8S_READONLY_CARD_ID)!;
    const specSkillIds = spec.skills.map((skill) => skill.id);
    const projectStore = new ProjectStore(projectId, database);
    const [project, existingByKey, existingByName, routings, skillRows, ownerUser, fallbackAdmin] =
      await Promise.all([
        database.project.findFirst({
          where: { id: projectId, deletedAt: null },
          select: { id: true },
        }),
        database.agentRecord.findFirst({
          where: {
            projectId,
            creationIdempotencyKey: { in: [K8S_READONLY_CARD_ID, LEGACY_K8S_READONLY_CARD_ID] },
          },
          select: { id: true },
        }),
        database.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM tasklattice.agents
          WHERE project_id = ${projectId}
            AND deleted_at IS NULL
            AND payload->>'name' IN (${K8S_READONLY_CARD_ID}, ${LEGACY_K8S_READONLY_CARD_ID})
          LIMIT 1
        `,
        projectStore.listModelRoutings(),
        database.skillRecord.findMany({
          where: { projectId, deletedAt: null, id: { in: specSkillIds } },
          select: { id: true },
        }),
        database.user.findUnique({ where: { id: "local-admin" }, select: { id: true } }),
        database.projectMember.findFirst({
          where: { projectId, role: "admin" },
          select: { userId: true },
        }),
      ]);

    if (!project || existingByKey || existingByName.length > 0) return false;

    const readyRouting =
      routings.find((routing) => routing.status === "READY" && routing.isDefault)
      ?? routings.find((routing) => routing.status === "READY");
    if (!readyRouting) return false;

    const ownerUserId = ownerUser?.id ?? fallbackAdmin?.userId;
    if (!ownerUserId) return false;

    const blueprint = await ensureK8sReadonlyCodexBlueprint(database, projectId);
    if (!blueprint?.policyId) return false;

    const availableSkills = new Set(skillRows.map((skill) => skill.id));
    const skillIds = specSkillIds.filter((skillId) => availableSkills.has(skillId));

    const createInput: CreateInstanceInput = {
      name: K8S_READONLY_CARD_ID,
      description: spec.description,
      agentPlatform: "codex",
      servingMode: "hybrid",
      runtime: "openshell",
      policyId: spec.runtimePolicyId,
      modelRoutingId: readyRouting.id,
      systemPrompt: spec.systemPrompt,
      skillIds,
      mcpServerIds: [blueprint.mcpServerId],
      accessPolicyIds: [blueprint.policyId],
    };

    if (options?.createInstance) {
      await options.createInstance(createInput, ownerUserId, K8S_READONLY_CARD_ID);
    } else {
      const { InstanceService } = await import("../instances/instance-service");
      await new InstanceService(projectStore).create(
        createInput,
        ownerUserId,
        K8S_READONLY_CARD_ID,
      );
    }

    if (!blueprint.card.configuration.defaultModelRoutingId) {
      await new AgentGardenStore(projectId, database).saveAgent({
        ...blueprint.card,
        configuration: {
          ...blueprint.card.configuration,
          defaultModelRoutingId: readyRouting.id,
        },
        updatedAt: new Date().toISOString(),
      });
    }

    return true;
  } finally {
    inFlightDefaultInstantiations.delete(projectId);
  }
}
