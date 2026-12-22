import { createHash, randomUUID } from "node:crypto";
import {
  DEFAULT_ACCESS_POLICY_ID,
  createInstanceSchema,
  defaultNativeAgentMemoryConfiguration,
  hasValidatedEmbeddingModel,
  hindsightCodingSkillId,
  type AgentSpecializationDefinition,
  type Instance,
  type ProvisioningStage,
} from "@tali/contracts";
import { z } from "zod";
import { ensureDefaultAccessPolicy } from "../access-policies/default-access-policy";
import { prisma } from "../../infra/db/prisma";
import type { Prisma } from "../../infra/generated/prisma/client";
import { ProblemError } from "../../infra/http/problem-error";
import type { InstanceService } from "../instances/instance-service";
import { durableMemoryAvailableForProject } from "../memories/durable-memory-feature";
import type { ProjectStore } from "../projects/project-store";
import {
  BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES,
  dismissProjectBootstrapMarker,
  recordProjectBootstrapMarker,
} from "../projects/project-reconciler";
import { getInstanceServiceForProject } from "../../services";
import {
  personalHermesDescription,
  personalHermesInstanceName,
  personalHermesKeyPrefix,
  personalHermesUserKey,
} from "./personal-hermes-identity";

export type PersonalHermesMemoryMode = "durable" | "native";

export interface PersonalHermesConfig {
  personaId: string;
  modelRoutingId: string | null;
  memory: PersonalHermesMemoryMode;
}

export interface PersonalHermesConfigInput {
  personaId: string | null;
  modelRoutingId?: string | null;
  memory?: PersonalHermesMemoryMode;
}

export interface PersonalHermesPersonaOption {
  id: string;
  name: string;
  roleLabel: string;
  description: string;
  icon: AgentSpecializationDefinition["icon"];
  skillCount: number;
  mcpCount: number;
  knowledgeCount: number;
}

export interface PersonalHermesRoutingOption {
  id: string;
  name: string;
  status: string;
  isDefault: boolean;
}

export interface PersonalHermesAssignment {
  instanceId: string;
  instanceName: string;
  sandboxName: string;
  status: Instance["status"];
  memory: PersonalHermesMemoryMode;
  durableMemoryId: string | null;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    username: string;
    displayName: string;
    email: string;
    image: string | null;
  };
}

const storedPersonalHermesConfigSchema = z.object({
  personaId: z.string().trim().min(1).max(64),
  modelRoutingId: z.string().trim().min(1).max(160).nullable().default(null),
  memory: z.enum(["durable", "native"]).default("durable"),
});

type PersonalHermesInstances = Pick<InstanceService, "create" | "runnerRuntimeTarget"> & {
  store: Pick<
    ProjectStore,
    | "get"
    | "listAgentSpecializations"
    | "listSkillDefinitions"
    | "listMcpServerDefinitions"
    | "listKnowledgeSourceDefinitions"
    | "listModelDeployments"
    | "listModelRoutings"
  >;
  modelRoutings: {
    resolver: Pick<InstanceService["modelRoutings"]["resolver"], "resolve" | "resolveDefault">;
  };
};

function personaUnavailable() {
  return new ProblemError(
    409,
    "hermes_persona_unavailable",
    "Ask a Project Administrator to select an available Persona for Personal Hermes in Project Settings.",
  );
}

function routingUnavailable() {
  return new ProblemError(
    409,
    "hermes_routing_unavailable",
    "Ask a Project Administrator to configure a ready Model Routing for Personal Hermes.",
  );
}

function fallbackSystemPrompt(persona: AgentSpecializationDefinition): string {
  const prompt = persona.systemPrompt.trim();
  if (prompt.length >= 10) return prompt;
  const synthesized = `${persona.name} (${persona.roleLabel}): ${persona.description}`.trim();
  return synthesized.length >= 10
    ? synthesized
    : "You are a helpful personal Hermes assistant for this workspace.";
}

export interface PersonalHermesResolvedResources {
  skillIds?: string[];
  mcpServerIds?: string[];
  knowledgeSourceIds?: string[];
}

export function personalHermesConfiguration(
  persona: AgentSpecializationDefinition,
  options: {
    modelRoutingId: string;
    memory: PersonalHermesMemoryMode;
    accessPolicyIds?: string[];
    resources?: PersonalHermesResolvedResources;
  },
  name: string,
  description?: string,
) {
  const skillIds = (options.resources?.skillIds ?? persona.defaultSkillIds)
    .filter((id) => id !== hindsightCodingSkillId);
  const mcpServerIds = options.resources?.mcpServerIds ?? persona.defaultMcpServerIds;
  const knowledgeSourceIds = options.resources?.knowledgeSourceIds ?? persona.defaultKnowledgeSourceIds;
  const accessPolicyIds = options.accessPolicyIds?.length
    ? options.accessPolicyIds
    : [DEFAULT_ACCESS_POLICY_ID];

  return createInstanceSchema.parse({
    name,
    ...(description ? { description } : {}),
    runtime: "openshell",
    agentPlatform: "hermes",
    modelRoutingId: options.modelRoutingId,
    systemPrompt: fallbackSystemPrompt(persona),
    accessPolicyIds,
    specializationId: persona.id,
    ...(skillIds.length ? { skillIds } : {}),
    ...(mcpServerIds.length ? { mcpServerIds } : {}),
    ...(knowledgeSourceIds.length ? { knowledgeSourceIds } : {}),
    ...(options.memory === "native" ? { memory: defaultNativeAgentMemoryConfiguration } : {}),
  });
}

export class PersonalHermesService {
  constructor(
    private readonly projectId: string,
    private readonly db = prisma(),
    private readonly instances: PersonalHermesInstances = getInstanceServiceForProject(projectId),
  ) {}

  private async readConfig(): Promise<PersonalHermesConfig | null> {
    const project = await this.db.project.findUniqueOrThrow({
      where: { id: this.projectId },
      select: { personalHermesConfig: true },
    });
    const parsed = storedPersonalHermesConfigSchema.safeParse(project.personalHermesConfig);
    return parsed.success ? parsed.data : null;
  }

  private async findPersona(id: string): Promise<AgentSpecializationDefinition | undefined> {
    const personas = await this.instances.store.listAgentSpecializations();
    return personas.find((persona) => persona.id === id);
  }

  private async resolveRouting(modelRoutingId: string | null) {
    return modelRoutingId
      ? this.instances.modelRoutings.resolver.resolve(modelRoutingId).catch(() => undefined)
      : this.instances.modelRoutings.resolver.resolveDefault().catch(() => undefined);
  }

  async assignments(): Promise<PersonalHermesAssignment[]> {
    const rows = await this.db.agentRecord.findMany({
      where: {
        projectId: this.projectId,
        kind: "SUPERVISOR",
        deletedAt: null,
        creationIdempotencyKey: { startsWith: personalHermesKeyPrefix },
      },
      select: { id: true, ownerUserId: true },
      orderBy: { createdAt: "desc" },
    });
    if (!rows.length) return [];
    const ownerIds = [...new Set(rows.map((row) => row.ownerUserId).filter((id): id is string => Boolean(id)))];
    const [instances, users] = await Promise.all([
      Promise.all(rows.map(({ id }) => this.instances.store.get(id))),
      ownerIds.length
        ? this.db.user.findMany({
          where: { id: { in: ownerIds } },
          select: { id: true, username: true, displayName: true, email: true, image: true },
        })
        : Promise.resolve([]),
    ]);
    const userById = new Map(users.map((user) => [user.id, user]));
    const result: PersonalHermesAssignment[] = [];
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index]!;
      const instance = instances[index];
      if (!instance || instance.agentPlatform !== "hermes") continue;
      const user = row.ownerUserId ? userById.get(row.ownerUserId) : undefined;
      result.push({
        instanceId: instance.id,
        instanceName: instance.name,
        sandboxName: instance.sandboxName,
        status: instance.status,
        memory: instance.durableMemoryId ? "durable" : "native",
        durableMemoryId: instance.durableMemoryId ?? null,
        createdAt: instance.createdAt,
        updatedAt: instance.updatedAt,
        user: {
          id: user?.id ?? row.ownerUserId ?? "unknown",
          username: user?.username ?? user?.email ?? row.ownerUserId ?? "unknown",
          displayName: user?.displayName ?? user?.username ?? user?.email ?? row.ownerUserId ?? "Unknown user",
          email: user?.email ?? "",
          image: user?.image ?? null,
        },
      });
    }
    return result.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async directory() {
    const [config, assignments] = await Promise.all([
      this.readConfig(),
      this.assignments(),
    ]);
    return { personaId: config?.personaId ?? null, assignments };
  }

  async settings() {
    const [config, specializations, routings, durableMemoryAvailable, assignments] = await Promise.all([
      this.readConfig(),
      this.instances.store.listAgentSpecializations(),
      this.instances.store.listModelRoutings(),
      durableMemoryAvailableForProject(this.projectId, this.instances.store),
      this.assignments(),
    ]);
    const personas: PersonalHermesPersonaOption[] = specializations.map((persona) => ({
      id: persona.id,
      name: persona.name,
      roleLabel: persona.roleLabel,
      description: persona.description,
      icon: persona.icon,
      skillCount: persona.defaultSkillIds.length,
      mcpCount: persona.defaultMcpServerIds.length,
      knowledgeCount: persona.defaultKnowledgeSourceIds.length,
    }));
    const modelRoutings: PersonalHermesRoutingOption[] = routings
      .filter((routing) => routing.status === "READY")
      .map((routing) => ({
        id: routing.id,
        name: routing.name,
        status: routing.status,
        isDefault: routing.isDefault,
      }));
    return {
      config,
      personas,
      modelRoutings,
      durableMemoryAvailable,
      assignments,
    };
  }

  async saveConfig(input: PersonalHermesConfigInput) {
    if (!input.personaId) {
      await this.db.project.update({
        where: { id: this.projectId },
        data: { personalHermesConfig: null as unknown as Prisma.InputJsonValue },
      });
      await dismissProjectBootstrapMarker(
        this.db,
        this.projectId,
        BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES,
      );
      return this.settings();
    }
    const persona = await this.findPersona(input.personaId);
    if (!persona) throw personaUnavailable();

    const modelRoutingId = input.modelRoutingId ?? null;
    if (modelRoutingId && !(await this.resolveRouting(modelRoutingId))) {
      throw routingUnavailable();
    }

    const durableAvailable = await durableMemoryAvailableForProject(this.projectId, this.instances.store);
    const memory: PersonalHermesMemoryMode = input.memory ?? (durableAvailable ? "durable" : "native");
    if (memory === "durable" && !durableAvailable) {
      throw new ProblemError(
        409,
        "hermes_memory_unavailable",
        "Durable Memory requires a validated embedding model in this Project.",
      );
    }

    const nextConfig: PersonalHermesConfig = {
      personaId: persona.id,
      modelRoutingId,
      memory,
    };
    await this.db.project.update({
      where: { id: this.projectId },
      data: { personalHermesConfig: nextConfig as unknown as Prisma.InputJsonValue },
    });
    await recordProjectBootstrapMarker(
      this.db,
      this.projectId,
      BOOTSTRAP_MARKER_DEFAULT_PERSONAL_HERMES,
      "applied",
    );
    return this.settings();
  }

  async findPersonalInstance(userId: string) {
    const row = await this.db.agentRecord.findFirst({
      where: {
        projectId: this.projectId,
        ownerUserId: userId,
        kind: "SUPERVISOR",
        creationIdempotencyKey: { startsWith: personalHermesUserKey(userId) },
        deletedAt: null,
      },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    return row ? this.instances.store.get(row.id) : undefined;
  }

  async status(userId: string) {
    const instance = await this.findPersonalInstance(userId);
    if (instance) return this.statusForInstance(instance);
    const config = await this.readConfig();
    const persona = config ? await this.findPersona(config.personaId) : undefined;
    if (!config || !persona) return { state: "not_configured" as const };
    if (!await this.resolveRouting(config.modelRoutingId)) return { state: "routing_unavailable" as const };
    return { state: "available" as const };
  }

  private statusForInstance(instance: Instance) {
    const memory: PersonalHermesMemoryMode = instance.durableMemoryId ? "durable" : "native";
    const stage: ProvisioningStage = instance.status === "READY"
      ? "READY"
      : (instance.provisioningStage ?? "QUEUED");
    if (instance.status === "READY") {
      return {
        state: "ready" as const,
        memory,
        instanceId: instance.id,
        instanceName: instance.name,
        sandboxName: instance.sandboxName,
        durableMemoryId: instance.durableMemoryId ?? null,
      };
    }
    if (instance.status === "PROVISIONING") {
      return {
        state: "starting" as const,
        memory,
        instanceId: instance.id,
        instanceName: instance.name,
        stage,
        memoryReady: Boolean(instance.durableMemoryId),
      };
    }
    return {
      state: "unavailable" as const,
      memory,
      instanceId: instance.id,
      instanceName: instance.name,
      stage,
      instanceStatus: instance.status,
    };
  }

  async start(userId: string) {
    const userKey = personalHermesUserKey(userId);
    const lock = createHash("sha256").update(`${this.projectId}:${userKey}`).digest();
    return this.db.$transaction(async (transaction) => {
      // Hold the same lock across Control replicas while the instance service persists
      // the record, prepares its bank and hands off to the existing lifecycle queue.
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(${lock.readInt32BE(0)}, ${lock.readInt32BE(4)})::text AS locked`;
      const existing = await this.findPersonalInstance(userId);
      if (existing) return this.statusForInstance(existing);

      const config = await this.readConfig();
      const persona = config ? await this.findPersona(config.personaId) : undefined;
      if (!config || !persona) throw personaUnavailable();

      const routing = await this.resolveRouting(config.modelRoutingId);
      if (!routing) throw routingUnavailable();

      const target = await this.instances.runnerRuntimeTarget().catch(() => undefined);
      if (!target) {
        throw new ProblemError(409, "hermes_runtime_unavailable", "The Project runtime is not ready. Try again when the Project is ready.");
      }

      const [durableAvailable, deployments, availableSkills, availableMcpServers, availableKnowledgeSources] = await Promise.all([
        durableMemoryAvailableForProject(this.projectId, this.instances.store),
        this.instances.store.listModelDeployments(),
        this.instances.store.listSkillDefinitions(),
        this.instances.store.listMcpServerDefinitions(),
        this.instances.store.listKnowledgeSourceDefinitions(),
      ]);
      if (config.memory === "durable" && !durableAvailable) {
        throw new ProblemError(409, "hermes_memory_unavailable", "Personal Hermes requires Durable Memory and a validated embedding model.");
      }

      const embeddingAvailable = hasValidatedEmbeddingModel(deployments);
      const skillSet = new Set(availableSkills.map((item) => item.id));
      const mcpSet = new Set(availableMcpServers.map((item) => item.id));
      const knowledgeSet = new Set(availableKnowledgeSources.map((item) => item.id));

      const [user, existingRows] = await Promise.all([
        transaction.user.findUnique({
          where: { id: userId },
          select: { username: true, email: true, displayName: true },
        }),
        transaction.agentRecord.findMany({
          where: { projectId: this.projectId, deletedAt: null },
          select: { payload: true },
        }),
      ]);
      const existingNames = new Set(
        existingRows
          .map((row) => {
            const payload = row.payload as { name?: unknown } | null;
            return typeof payload?.name === "string" ? payload.name.toLowerCase() : "";
          })
          .filter(Boolean),
      );
      const name = personalHermesInstanceName(user, lock.toString("hex", 0, 8), existingNames);
      const description = personalHermesDescription(user);
      const key = `${userKey}${randomUUID()}`;
      await ensureDefaultAccessPolicy(this.db, this.projectId);
      const instanceConfig = personalHermesConfiguration(
        persona,
        {
          modelRoutingId: routing.id,
          memory: config.memory,
          accessPolicyIds: [DEFAULT_ACCESS_POLICY_ID],
          resources: {
            skillIds: persona.defaultSkillIds.filter((id) => skillSet.has(id)),
            mcpServerIds: persona.defaultMcpServerIds.filter((id) => mcpSet.has(id)),
            knowledgeSourceIds: embeddingAvailable
              ? persona.defaultKnowledgeSourceIds.filter((id) => knowledgeSet.has(id))
              : [],
          },
        },
        name,
        description,
      );
      const instance = await this.instances.create(instanceConfig, userId, key);
      return this.statusForInstance(instance);
    }, { timeout: 60_000 });
  }
}
