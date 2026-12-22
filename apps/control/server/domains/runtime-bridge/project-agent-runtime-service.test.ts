import { afterEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "../../infra/generated/prisma/client";
import { createTestStore } from "../../infra/test/store";
import { ProjectAgentRuntimeService } from "./project-agent-runtime-service";

let database: PrismaClient | undefined;

afterEach(async () => {
  await database?.$disconnect();
  database = undefined;
});

describe("ProjectAgentRuntimeService service/hybrid A2A registration", () => {
  it("lists READY service/hybrid OpenShell instances in the Project A2A Registry and routes SendMessage", async () => {
    const store = createTestStore();
    database = store.database();
    const projectId = store.projectId;
    const now = new Date();

    await database.projectRuntimeTarget.upsert({
      where: { projectId },
      create: {
        projectId,
        clusterId: "in-cluster",
        namespace: projectId,
        status: "ready",
        createdAt: now,
        updatedAt: now,
      },
      update: { namespace: projectId, status: "ready", updatedAt: now },
    });

    await database.agentRecord.createMany({
      data: [
        {
          projectId,
          id: "ti-coord-hermes",
          kind: "SUPERVISOR",
          ownerUserId: "local-admin",
          payload: {
            id: "ti-coord-hermes",
            name: "personal-admin-hermes",
            agentPlatform: "hermes",
            servingMode: "interactive",
            status: "READY",
            sandboxName: `${projectId}--ti-coord-hermes`,
          },
          createdAt: now,
        },
        {
          projectId,
          id: "ti-sre-codex",
          kind: "SUPERVISOR",
          ownerUserId: "local-admin",
          payload: {
            id: "ti-sre-codex",
            name: "sre-k8s-readonly-codex",
            description: "Strictly read-only Kubernetes & disk triage Codex agent.",
            agentPlatform: "codex",
            servingMode: "hybrid",
            status: "READY",
            sandboxName: `${projectId}--ti-sre-codex`,
            skillIds: ["incident-triage", "kubernetes-expert"],
          },
          createdAt: now,
        },
        {
          projectId,
          id: "ti-interactive-codex",
          kind: "SUPERVISOR",
          ownerUserId: "local-admin",
          payload: {
            id: "ti-interactive-codex",
            name: "interactive-only-codex",
            agentPlatform: "codex",
            servingMode: "interactive",
            status: "READY",
            sandboxName: `${projectId}--ti-interactive-codex`,
          },
          createdAt: now,
        },
      ],
    });

    const mockServiceRequest = vi.fn(async (sandboxName: string, namespace: string, path: string, init?: RequestInit) => {
      expect(sandboxName).toBe(`${projectId}--ti-sre-codex`);
      expect(namespace).toBe(projectId);
      expect(path).toBe("/a2a");
      expect(init?.method).toBe("POST");
      return new Response(JSON.stringify({
        jsonrpc: "2.0",
        id: "rpc-1",
        result: {
          task: {
            id: "task-1",
            status: { state: "TASK_STATE_COMPLETED" },
            artifacts: [{ parts: [{ text: "Cluster disk health OK." }] }],
          },
        },
      }), { status: 200, headers: { "content-type": "application/json" } });
    });

    const service = new ProjectAgentRuntimeService(
      projectId,
      database,
      undefined,
      mockServiceRequest as never,
    );

    const peers = await service.listPeers("ti-coord-hermes");
    expect(peers.map((p) => p.id)).toEqual(["ti-sre-codex"]);
    expect(peers[0]).toMatchObject({
      id: "ti-sre-codex",
      name: "sre-k8s-readonly-codex",
      protocolVersion: "1.0",
    });

    const card = await service.agentCard(
      "ti-coord-hermes",
      "ti-sre-codex",
      "http://bridge/v1/a2a/ti-sre-codex",
    ) as { name: string; supportedInterfaces: Array<{ url: string; protocolVersion: string }> };
    expect(card.name).toBe("sre-k8s-readonly-codex");
    expect(card.supportedInterfaces[0]).toMatchObject({
      url: "http://bridge/v1/a2a/ti-sre-codex",
      protocolVersion: "1.0",
    });

    const rpcResult = await service.sendMessage("ti-coord-hermes", "ti-sre-codex", {
      jsonrpc: "2.0",
      id: "rpc-1",
      method: "SendMessage",
      params: { message: { role: "user", parts: [{ text: "Check DiskPressure" }] } },
    });
    expect(rpcResult.status).toBe(200);
    expect(mockServiceRequest).toHaveBeenCalledTimes(1);
  });
});
