import type { CreateInstanceInput, Instance, ModelRoutingStatus } from "@tali/contracts";
import { PrismaPg } from "@prisma/adapter-pg";
import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { PrismaClient } from "../generated/prisma/client";
import { ModelRoutingResolver } from "../model-routings/model-routing-service";
import { ProjectStore } from "../projects/project-store";
import { PersonalHermesService, personalHermesConfiguration } from "./personal-hermes-service";
import {
  personalHermesDescription,
  personalHermesInstanceName,
  personalHermesProfileName,
  personalHermesUserKey,
} from "./personal-hermes-identity";

const template = {
  id: "hermes-template",
  name: "hermes-template",
  status: "READY",
  agentPlatform: "hermes",
  modelRoutingId: "template-chat",
  accessPolicyIds: ["00000000-0000-4000-8000-000000000001"],
  systemPrompt: "Help users with their work.",
  mcpServerIds: ["admin-mcp"],
  knowledgeSourceIds: ["admin-knowledge"],
} as Instance;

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

it("uses the template's Model Routing and memory mode without importing its bank or resource connections", () => {
  const native = personalHermesConfiguration(template, "personal-hermes");
  expect(native).toMatchObject({ agentPlatform: "hermes", memory: { mode: "native" }, modelRoutingId: "template-chat" });
  expect(native.mcpServerIds).toBeUndefined();
  expect(native.knowledgeSourceIds).toBeUndefined();

  const durable = personalHermesConfiguration(
    { ...template, durableMemoryId: "00000000-0000-4000-8000-000000000002" },
    "personal-hermes",
  );
  expect(durable.memory).toBeUndefined();
  expect(durable.durableMemoryId).toBeUndefined();
});

const databaseUrl = process.env.WORK_TEST_DATABASE_URL;
it.skipIf(!databaseUrl)("uses the template's ready routing on creation and reopens existing personal Hermes instances", async () => {
  const url = new URL(databaseUrl!);
  if (!/^(127\.0\.0\.1|localhost)$/.test(url.hostname) || !url.pathname.includes("relay_work")) {
    throw new Error("Use an isolated local relay_work database");
  }
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }, { schema: "tasklattice" }) });
  const suffix = randomUUID().slice(0, 8);
  const projectId = `hermes-test-${suffix}`;
  const owner = `hermes-user-a-${suffix}`;
  const member = `hermes-user-b-${suffix}`;
  const instances = new Map([[template.id, template]]);
  const setRouting = async (id: string, status: ModelRoutingStatus, isDefault: boolean) => {
    const payload = { id, status, isDefault };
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
    await db.agentRecord.create({ data: {
      projectId, id: template.id, ownerUserId: owner, createdAt: new Date(), payload: { agentPlatform: "hermes" },
    } });

    const create = vi.fn(async (config: CreateInstanceInput, ownerUserId: string, creationIdempotencyKey: string) => {
      const id = `runtime-${instances.size}`;
      const instance: Instance = { ...template, id, name: config.name, modelRoutingId: config.modelRoutingId };
      await db.agentRecord.create({ data: {
        projectId, id, ownerUserId, creationIdempotencyKey, createdAt: new Date(), payload: { agentPlatform: "hermes" },
      } });
      instances.set(id, instance);
      return instance;
    });
    const service = new PersonalHermesService(projectId, db, {
      store: { get: async (id) => instances.get(id), listModelDeployments: async () => [] },
      modelRoutings: { resolver: new ModelRoutingResolver(new ProjectStore(projectId, db)) },
      create,
      runnerRuntimeTarget: async () => ({ namespace: projectId }),
    });
    await expect(service.status(owner)).resolves.toEqual({ state: "not_configured" });
    await service.setTemplate(template.id);
    await setRouting("project-chat", "READY", true);
    await expect(service.status(owner)).resolves.toEqual({ state: "routing_unavailable" });
    await expect(service.start(owner)).rejects.toMatchObject({ status: 409, code: "hermes_template_routing_unavailable" });
    await setRouting(template.modelRoutingId, "DRAFT", false);
    await expect(service.status(owner)).resolves.toEqual({ state: "routing_unavailable" });
    await expect(service.start(owner)).rejects.toMatchObject({ status: 409, code: "hermes_template_routing_unavailable" });
    expect(create).not.toHaveBeenCalled();
    await setRouting(template.modelRoutingId, "READY", false);
    await expect(service.status(owner)).resolves.toEqual({ state: "available" });
    const [first, replay] = await Promise.all([service.start(owner), service.start(owner)]);
    expect(replay).toEqual(first);
    await setRouting("project-chat", "READY", false);
    await setRouting("next-project-chat", "READY", true);
    const second = await service.start(member);
    expect(first).toMatchObject({ state: "ready", instanceId: "runtime-1" });
    expect(second).toMatchObject({ state: "ready", instanceId: "runtime-2" });
    await expect(service.start(owner)).resolves.toEqual(first);
    await expect(service.start(member)).resolves.toEqual(second);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls.map(([config]) => config.modelRoutingId)).toEqual(["template-chat", "template-chat"]);
    expect(create.mock.calls[1]?.[2]).toMatch(personalHermesUserKey(member));
    await expect(service.setTemplate("runtime-1")).rejects.toMatchObject({ status: 409 });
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
