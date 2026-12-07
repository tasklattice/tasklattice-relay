import { createHash, randomUUID } from "node:crypto";
import {
  createInstanceSchema,
  defaultNativeAgentMemoryConfiguration,
  type Instance,
  type ProvisioningStage,
} from "@tali/contracts";
import { prisma } from "../db/prisma";
import { ProblemError } from "../http/problem-error";
import type { InstanceService } from "../instances/instance-service";
import { durableMemoryAvailableForProject } from "../memories/durable-memory-feature";
import type { ProjectStore } from "../projects/project-store";
import { getInstanceServiceForProject } from "../services";
import {
  personalHermesDescription,
  personalHermesInstanceName,
  personalHermesKeyPrefix,
  personalHermesUserKey,
} from "./personal-hermes-identity";

export interface PersonalHermesAssignment {
  instanceId: string;
  instanceName: string;
  sandboxName: string;
  status: Instance["status"];
  memory: "durable" | "native";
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

type PersonalHermesInstances = Pick<InstanceService, "create" | "runnerRuntimeTarget"> & {
  store: Pick<ProjectStore, "get" | "listModelDeployments">;
  modelRoutings: { resolver: Pick<InstanceService["modelRoutings"]["resolver"], "resolve"> };
};

function templateUnavailable() {
  return new ProblemError(409, "hermes_template_unavailable", "Ask a Project Administrator to select an available Hermes template in Project Settings.");
}

export function personalHermesConfiguration(template: Instance, name: string, description?: string) {
  return createInstanceSchema.parse({
    name,
    ...(description ? { description } : {}),
    runtime: "openshell",
    agentPlatform: "hermes",
    modelRoutingId: template.modelRoutingId,
    systemPrompt: template.systemPrompt,
    accessPolicyIds: template.accessPolicyIds,
    policyId: template.policyId,
    specializationId: template.specializationId,
    skillIds: template.skillIds,
    budget: template.budget,
    ...(template.durableMemoryId ? {} : { memory: template.memory ?? defaultNativeAgentMemoryConfiguration }),
  });
}

export class PersonalHermesService {
  constructor(
    private readonly projectId: string,
    private readonly db = prisma(),
    private readonly instances: PersonalHermesInstances = getInstanceServiceForProject(projectId),
  ) {}

  private async templateId() {
    const project = await this.db.project.findUniqueOrThrow({
      where: { id: this.projectId },
      select: { personalHermesTemplateInstanceId: true },
    });
    return project.personalHermesTemplateInstanceId;
  }

  private async findTemplate(id: string) {
    const row = await this.db.agentRecord.findFirst({
      where: { projectId: this.projectId, id, deletedAt: null, kind: "SUPERVISOR" },
      select: { creationIdempotencyKey: true },
    });
    if (!row || row.creationIdempotencyKey?.startsWith(personalHermesKeyPrefix)) return undefined;
    const instance = await this.instances.store.get(id);
    return instance?.agentPlatform === "hermes" && instance.status !== "DESTROYING" ? instance : undefined;
  }

  private async templateRouting(template: Instance) {
    if (!template.modelRoutingId) return undefined;
    return this.instances.modelRoutings.resolver.resolve(template.modelRoutingId).catch(() => undefined);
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
    const [templateInstanceId, assignments] = await Promise.all([
      this.templateId(),
      this.assignments(),
    ]);
    return { templateInstanceId, assignments };
  }

  async settings() {
    const [templateInstanceId, rows, assignments] = await Promise.all([
      this.templateId(),
      this.db.agentRecord.findMany({
        where: {
          projectId: this.projectId,
          kind: "SUPERVISOR",
          deletedAt: null,
          payload: { path: ["agentPlatform"], equals: "hermes" },
          OR: [{ creationIdempotencyKey: null }, { NOT: { creationIdempotencyKey: { startsWith: personalHermesKeyPrefix } } }],
        },
        select: { id: true },
        orderBy: { createdAt: "desc" },
      }),
      this.assignments(),
    ]);
    const instances = await Promise.all(rows.map(({ id }) => this.instances.store.get(id)));
    const templates = instances.flatMap((instance) => instance?.agentPlatform === "hermes" && instance.status !== "DESTROYING"
      ? [{ id: instance.id, name: instance.name, memory: instance.durableMemoryId ? "durable" as const : "native" as const }]
      : []);
    return { templateInstanceId, templates, assignments };
  }

  async setTemplate(id: string | null) {
    if (id && !(await this.findTemplate(id))) throw templateUnavailable();
    await this.db.project.update({ where: { id: this.projectId }, data: { personalHermesTemplateInstanceId: id } });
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
    const templateId = await this.templateId();
    const template = templateId ? await this.findTemplate(templateId) : undefined;
    if (!template) return { state: "not_configured" as const };
    if (!await this.templateRouting(template)) return { state: "routing_unavailable" as const };
    return { state: "available" as const };
  }

  private statusForInstance(instance: Instance) {
    const memory = instance.durableMemoryId ? "durable" as const : "native" as const;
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
      const templateId = await this.templateId();
      const template = templateId ? await this.findTemplate(templateId) : undefined;
      if (!template) throw templateUnavailable();
      if (!await this.templateRouting(template)) {
        throw new ProblemError(409, "hermes_template_routing_unavailable", "Ask a Project Administrator to check the Model Routing assigned to the Hermes template.");
      }
      const target = await this.instances.runnerRuntimeTarget().catch(() => undefined);
      if (!target) {
        throw new ProblemError(409, "hermes_runtime_unavailable", "The Project runtime is not ready. Try again when the Project is ready.");
      }
      if (template.durableMemoryId && !await durableMemoryAvailableForProject(this.projectId, this.instances.store)) {
        throw new ProblemError(409, "hermes_memory_unavailable", "The Hermes template requires Durable Memory and a validated embedding model.");
      }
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
      const instance = await this.instances.create(personalHermesConfiguration(template, name, description), userId, key);
      return this.statusForInstance(instance);
    }, { timeout: 60_000 });
  }
}
