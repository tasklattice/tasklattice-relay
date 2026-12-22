import {
  DEFAULT_ACCESS_POLICY_ID,
  hindsightCodingSkillId,
  type AgentSpecializationDefinition,
  type CreateInstanceInput,
  type Instance,
  type ModelRoutingStatus,
} from "@tali/contracts";
import { PrismaPg } from "@prisma/adapter-pg";
import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { PrismaClient } from "../../infra/generated/prisma/client";
import { ModelRoutingResolver } from "../model-routings/model-routing-service";
import { ProjectStore } from "../projects/project-store";
import { PersonalHermesService, personalHermesConfiguration } from "./personal-hermes-service";
import {
  personalHermesDescription,
  personalHermesInstanceName,
  personalHermesProfileName,
  personalHermesUserKey,
} from "./personal-hermes-identity";

const persona: AgentSpecializationDefinition = {
  id: "general-purpose",
  name: "General Purpose",
  roleLabel: "Generalist",
  description: "Helpful personal assistant for day-to-day project work.",
  icon: "sparkles",
  systemPrompt: "Help users with their project work concisely and accurately.",
  defaultSkillIds: ["systematic-debugging", hindsightCodingSkillId],
  defaultMcpServerIds: ["docs-mcp"],
  defaultKnowledgeSourceIds: ["kb-handbook"],
  defaultMemoryId: "00000000-0000-4000-8000-000000000002",
};

const baseInstance = {
  id: "hermes-instance",
  name: "personal-hermes",
  status: "READY",
  agentPlatform: "hermes",
  modelRoutingId: "project-chat",
  accessPolicyIds: [],
  systemPrompt: persona.systemPrompt,
} as unknown as Instance;

it("names the Profile with the login username and uses a display name for email-only accounts", () => {
  const user = { username: "user1", email: "user1@example.test", displayName: "User One" };
  expect(personalHermesProfileName(user)).toBe("user1");
  expect(personalHermesProfileName({ ...user, username: user.email })).toBe("User One");
});

it("generates readable personal-<username>-hermes DNS labels with collision disambiguation and non-ASCII fallback", () => {
  expect(
    personalHermesInstanceName({ username: "Guohao_Dev", email: "guohao@example.test", displayName: "Guohao" }, "a1b2c3d4"),
  ).toBe("personal-guohao-dev-hermes");
  expect(
    personalHermesInstanceName({ username: "alice.wang@example.test", email: "alice.wang@example.test", displayName: "Alice" }, "a1b2c3d4"),
  ).toBe("personal-alice-wang-hermes");
  expect(
    personalHermesInstanceName(
      { username: "guohao", email: "guohao@example.test", displayName: "Guohao" },
      "a1b2c3d4",
      new Set(["personal-guohao-hermes"]),
    ),
  ).toBe("personal-guohao-hermes-a1b2");
  expect(
    personalHermesInstanceName({ username: "张三", email: "", displayName: "张三" }, "deadbeef"),
  ).toBe("personal-user-deadbeef-hermes");
  expect(
    personalHermesDescription({ username: "guohao", email: "guohao@example.test", displayName: "Guohao" }),
  ).toBe("Personal Hermes · Guohao (@guohao)");
});

it("builds personal Hermes configuration from a Persona without sharing its default memory bank", () => {
  const native = personalHermesConfiguration(
    persona,
    { modelRoutingId: "project-chat", memory: "native" },
    "personal-hermes",
  );
  expect(native).toMatchObject({
    agentPlatform: "hermes",
    specializationId: "general-purpose",
    modelRoutingId: "project-chat",
    accessPolicyIds: [DEFAULT_ACCESS_POLICY_ID],
    systemPrompt: persona.systemPrompt,
    skillIds: ["systematic-debugging"],
    mcpServerIds: ["docs-mcp"],
    knowledgeSourceIds: ["kb-handbook"],
    memory: { mode: "native" },
  });
  expect(native.durableMemoryId).toBeUndefined();

  const durable = personalHermesConfiguration(
    { ...persona, systemPrompt: "" },
    { modelRoutingId: "project-chat", memory: "durable" },
    "personal-hermes",
  );
  expect(durable.memory).toBeUndefined();
  expect(durable.durableMemoryId).toBeUndefined();
  expect(durable.systemPrompt).toContain("General Purpose");
});

const databaseUrl = process.env.WORK_TEST_DATABASE_URL;
it.skipIf(!databaseUrl)("provisions personal Hermes directly from a Persona with zero template instances", async () => {
  const url = new URL(databaseUrl!);
  if (!/^(127\.0\.0\.1|localhost)$/.test(url.hostname) || !url.pathname.includes("relay_work")) {
    throw new Error("Use an isolated local relay_work database");
  }
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }, { schema: "tasklattice" }) });
  const suffix = randomUUID().slice(0, 8);
  const projectId = `hermes-test-${suffix}`;
  const owner = `hermes-user-a-${suffix}`;
  const member = `hermes-user-b-${suffix}`;
  const instances = new Map<string, Instance>();
  const setRouting = async (id: string, status: ModelRoutingStatus, isDefault: boolean) => {
    const payload = { id, name: id, status, isDefault };
    await db.modelRoutingRecord.upsert({
      where: { projectId_id: { projectId, id } },
      create: { projectId, id, payload, createdAt: new Date() },
      update: { payload },
    });
  };
  try {
    await db.user.createMany({ data: [owner, member].map((id) => ({ id, displayName: id, email: `${id}@example.test` })) });
    await db.project.create({ data: { id: projectId, name: projectId, departmentId: "dep1", createdBy: owner } });
    await db.projectMember.createMany({ data: [owner, member].map((userId) => ({ projectId, userId, role: "user" })) });

    const create = vi.fn(async (config: CreateInstanceInput, ownerUserId: string, creationIdempotencyKey: string) => {
      const id = `runtime-${instances.size + 1}`;
      const instance: Instance = { ...baseInstance, id, name: config.name, modelRoutingId: config.modelRoutingId };
      await db.agentRecord.create({ data: {
        projectId, id, ownerUserId, creationIdempotencyKey, createdAt: new Date(), payload: { agentPlatform: "hermes" },
      } });
      instances.set(id, instance);
      return instance;
    });
    const store = new ProjectStore(projectId, db);
    const service = new PersonalHermesService(projectId, db, {
      store: {
        get: async (id) => instances.get(id),
        listAgentSpecializations: async () => [persona],
        listSkillDefinitions: async () => [{ id: "systematic-debugging" } as never],
        listMcpServerDefinitions: async () => [{ id: "docs-mcp" } as never],
        listKnowledgeSourceDefinitions: async () => [{ id: "kb-handbook" } as never],
        listModelDeployments: async () => [],
        listModelRoutings: () => store.listModelRoutings(),
      },
      modelRoutings: { resolver: new ModelRoutingResolver(store) },
      create,
      runnerRuntimeTarget: async () => ({ namespace: projectId }),
    });
    await expect(service.status(owner)).resolves.toEqual({ state: "not_configured" });
    await expect(service.saveConfig({ personaId: "missing-persona", memory: "native" })).rejects.toMatchObject({ status: 409, code: "hermes_persona_unavailable" });
    await service.saveConfig({ personaId: persona.id, modelRoutingId: null, memory: "native" });
    await expect(service.status(owner)).resolves.toEqual({ state: "routing_unavailable" });
    await expect(service.start(owner)).rejects.toMatchObject({ status: 409, code: "hermes_routing_unavailable" });
    await setRouting("project-chat", "READY", true);
    await expect(service.status(owner)).resolves.toEqual({ state: "available" });
    const [first, replay] = await Promise.all([service.start(owner), service.start(owner)]);
    expect(replay).toEqual(first);
    const second = await service.start(member);
    expect(first).toMatchObject({ state: "ready", instanceId: "runtime-1" });
    expect(second).toMatchObject({ state: "ready", instanceId: "runtime-2" });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls.map(([config]) => config.specializationId)).toEqual(["general-purpose", "general-purpose"]);
    expect(create.mock.calls[1]?.[2]).toMatch(personalHermesUserKey(member));
  } finally {
    try {
      await db.agentRecord.deleteMany({ where: { projectId } });
      await db.project.deleteMany({ where: { id: projectId } });
      await db.user.deleteMany({ where: { id: { in: [owner, member] } } });
    } finally {
      await db.$disconnect();
    }
  }
});
