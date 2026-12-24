import { afterEach, describe, expect, it, vi } from "vitest";
import { getControlConfig, setControlConfigForTests } from "../../infra/config/control-config";
import type {
  AgentPlatformId,
  Instance as Agent,
  OnboardContainerImageAgentInput,
  OnboardExistingAgentInput,
} from "@tali/contracts";
import { createTestStore } from "../../infra/test/store";
import type { ManagedAgentRuntimeClient } from "../../infra/kubernetes/managed-agent-runtime-client";
import type { SecretStore } from "../../infra/secrets/secret-store";
import type { AgentDiscoveryClient } from "./agent-discovery";
import { AgentGardenService } from "./agent-garden-service";
import { AgentGardenStore } from "./agent-garden-store";

afterEach(() => setControlConfigForTests(undefined));

function coordinator(
  id = "coordinator-a",
  agentPlatform: AgentPlatformId = "hermes",
): Agent {
  const now = new Date().toISOString();
  return {
    schemaVersion: 2,
    id,
    name: "Hermes Coordinator",
    description: "",
    runtime: "openshell",
    agentPlatform,
    modelDeploymentId: "model-a",
    providerAccountId: "provider-a",
    providerName: "LiteLLM",
    model: "production-chat",
    modelType: "llm",
    inferenceMode: "PLATFORM_MANAGED",
    accessPolicyIds: ["11111111-1111-4111-8111-111111111111"],
    modelRoutingId: "routing-a",
    modelRoutingBindingId: "binding-a",
    modelRoutingStatus: "READY",
    modelRoutingComplianceDomain: "GLOBAL",
    modelRoutingCapabilities: {
      automaticRouting: "ENABLED",
      routerType: "COMPLEXITY_ROUTER",
      complexityTierCount: 4,
      sessionAffinity: "ENABLED",
      adaptiveRouting: "DISABLED",
      failover: "ENABLED",
      generalFallback: "ENABLED",
      contextWindowFallback: "DISABLED",
      contentPolicyFallback: "DISABLED",
      retries: "ENABLED",
      requestAudit: "ENABLED",
    },
    modelRoutingKeyFingerprint: "sha256:123456789abc",
    costKeyAlias: `tali-${id}`,
    sandboxName: `tali-${id}`,
    status: "READY",
    policyId: "restricted",
    systemPrompt: "Coordinate work and report the resulting evidence.",
    createdAt: now,
    updatedAt: now,
    logs: [],
  };
}

const githubAgentInput: OnboardExistingAgentInput = {
  sourceType: "existing-agent",
  name: "GitHub Operations",
  description: "Handles repository triage and pull request review tasks.",
  agentCardUrl: "https://agents.example.com/.well-known/agent-card.json",
  category: "Developer Tools",
  owner: "Developer Experience",
  tags: ["GitHub", "Automation"],
  authType: "none",
  authReference: "",
  internalNetworkOnly: false,
};

const a2aProfile = {
  protocolBinding: "JSONRPC" as const,
  protocolVersion: "1.0" as const,
  tenant: null,
  streaming: false,
  pushNotifications: false,
  extendedAgentCard: false,
  defaultInputModes: ["text/plain"],
  defaultOutputModes: ["text/plain"],
};

const imageAgentInput: OnboardContainerImageAgentInput = {
  sourceType: "container-image",
  name: "Research Container",
  description: "Handles delegated research and source validation tasks.",
  category: "Research",
  owner: "Research Platform",
  tags: ["Research", "A2A"],
  usageMode: "CALLABLE",
  image: "ghcr.io/acme/research-agent:v1.4.0",
  containerPort: 8_080,
  agentCardPath: "/.well-known/agent-card.json",
  imagePullSecretName: "",
  command: [],
  args: [],
};

describe("AgentGardenService", () => {
  it("keeps interactive runtimes out of the delegatable Agent set", async () => {
    const projectStore = createTestStore();
    const service = new AgentGardenService(
      new AgentGardenStore(projectStore.projectId, projectStore.database()),
      projectStore,
    );

    const snapshot = await service.snapshot();
    expect(snapshot.agents.map(agent => agent.integrationType)).not.toContain("deepagents");
    const hermes = snapshot.agents.find(
      (agent) => agent.integrationType === "hermes",
    );
    const claude = snapshot.agents.find(
      (agent) => agent.integrationType === "claude",
    );

    expect(hermes?.usageCapabilities).toEqual({
      interactive: true,
      canDelegate: true,
      acceptsDelegation: false,
    });
    expect(claude).toMatchObject({
      id: "claude-coding-agent",
      name: "Claude Code",
      source: "BUILT_IN",
      status: "READY",
      usageCapabilities: { acceptsDelegation: false },
    });
    expect(
      snapshot.agents
        .filter((agent) => agent.usageMode === "INTERACTIVE")
        .map((agent) => agent.name),
    ).toEqual(["Hermes", "OpenClaw", "Codex", "Claude Code"]);
    expect(
      snapshot.agents
        .filter((agent) => agent.configuration.onboardingSource === "MANAGED_BLUEPRINT")
        .map((agent) => ({ id: agent.id, status: agent.status })),
    ).toEqual([
      { id: "k8s-ops", status: "UNAVAILABLE" },
      { id: "argocd-ops", status: "UNAVAILABLE" },
      { id: "argo-workflows-ops", status: "UNAVAILABLE" },
      { id: "jupyter-analyst", status: "UNAVAILABLE" },
    ]);
    expect(
      snapshot.agents.some((agent) => agent.id === "claude-code"),
    ).toBe(false);
    expect(
      snapshot.agents.some((agent) => agent.id === "langgraph-support-escalation-router"),
    ).toBe(false);
    expect(
      snapshot.agents.filter((agent) => agent.integrationType === "a2a"),
    ).toHaveLength(0);
    expect(
      snapshot.agents.some(
        (agent) => agent.id === "hermes-incident-investigator",
      ),
    ).toBe(false);
    expect(
      snapshot.agents.filter(
        (agent) => agent.configuration.catalogKind === "EXAMPLE_BLUEPRINT",
      ),
    ).toHaveLength(0);

    await service.snapshot();
    await expect(service.store.listAgents()).resolves.toHaveLength(0);
  });

  it("registers, discovers, and instantiates an external A2A Agent", async () => {
    const projectStore = createTestStore();
    await projectStore.save(coordinator(), "local-admin");
    const discovery: AgentDiscoveryClient = {
      discover: vi.fn(async (agent) => ({
        endpoint: "https://agents.example.com/a2a",
        agentCardUrl: "https://agents.example.com/.well-known/agent-card.json",
        a2a: a2aProfile,
        skills: [
          {
            id: "daily-repository-triage",
            name: "Daily repository triage",
            description: "Reviews the current day of repository activity.",
            tags: ["GitHub"],
          },
        ],
      })),
    };
    const secrets: SecretStore = {
      referenceFor: (projectId, resourceId) => `memory://${projectId}/${resourceId}`,
      put: vi.fn(async () => "memory://test/secret"),
      get: vi.fn(async () => "secret"),
      delete: vi.fn(async () => undefined),
    };
    const service = new AgentGardenService(
      new AgentGardenStore(projectStore.projectId, projectStore.database()),
      projectStore,
      discovery,
      secrets,
    );

    await expect(service.onboard(githubAgentInput)).rejects.toThrow(
      "owner user is required",
    );
    const agent = await service.onboard(githubAgentInput, "local-admin");
    expect(agent).toMatchObject({
      source: "PROJECT_REGISTERED",
      integrationType: "a2a",
      status: "READY",
      endpoint: "https://agents.example.com/a2a",
      a2a: a2aProfile,
      usageCapabilities: {
        interactive: false,
        canDelegate: false,
        acceptsDelegation: true,
      },
    });
    expect(agent.skills.map((skill) => skill.id)).toEqual([
      "daily-repository-triage",
    ]);
    await projectStore.database().user.create({
      data: {
        id: "other-owner",
        username: "other-owner",
        email: "other-owner@tasklattice.local",
        displayName: "Other Owner",
      },
    });
    await projectStore.database().projectMember.create({
      data: {
        projectId: projectStore.projectId,
        userId: "other-owner",
        role: "developer",
      },
    });
    await service.store.saveAgent(
      { ...agent, description: "Updated without ownership transfer." },
      "other-owner",
    );
    await expect(service.store.ownerUserId(agent.id)).resolves.toBe(
      "local-admin",
    );

    await expect(service.store.listManagedInstances()).resolves.toEqual([
      expect.objectContaining({
        agentId: agent.id,
        runtime: "external",
        status: "READY",
        endpoint: "https://agents.example.com/a2a",
      }),
    ]);
    expect(await service.remove(agent.id)).toBe(true);
    await expect(service.remove(agent.id)).resolves.toBe(false);
    await expect(service.store.listManagedInstances()).resolves.toEqual([]);
  });

  it("deploys, discovers, and removes a Container Image Agent", async () => {
    const projectStore = createTestStore();
    await projectStore.database().projectRuntimeTarget.create({
      data: {
        projectId: projectStore.projectId,
        clusterId: "in-cluster",
        namespace: "tp-abcdefghijklm",
        status: "ready",
      },
    });
    const runtime: ManagedAgentRuntimeClient = {
      onboard: vi.fn(async (input) => ({
        endpoint: `http://managed.${input.namespace}.svc.cluster.local:8080`,
        agentCardUrl: `http://managed.${input.namespace}.svc.cluster.local:8080/.well-known/agent-card.json`,
        deploymentName: "tali-a2a-managed",
        serviceName: "tali-a2a-managed",
        podName: "tali-a2a-managed-76d8d9f4d9-h7k2p",
        namespace: input.namespace,
        imageReference: input.image,
        imageDigest: "ghcr.io/acme/research-agent@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      })),
      remove: vi.fn(async () => undefined),
    };
    const discovery: AgentDiscoveryClient = {
      discover: vi.fn(async (agent) => ({
        endpoint: agent.endpoint!,
        agentCardUrl: agent.agentCardUrl!,
        a2a: a2aProfile,
        skills: [{
          id: "research",
          name: "Research",
          description: "Researches a delegated topic.",
          tags: ["Research"],
        }],
      })),
    };
    const secrets: SecretStore = {
      referenceFor: (projectId, resourceId) => `memory://${projectId}/${resourceId}`,
      put: vi.fn(async () => "memory://test/secret"),
      get: vi.fn(async () => "secret"),
      delete: vi.fn(async () => undefined),
    };
    const service = new AgentGardenService(
      new AgentGardenStore(projectStore.projectId, projectStore.database()),
      projectStore,
      discovery,
      secrets,
      runtime,
    );

    const agent = await service.onboard(imageAgentInput, "local-admin");

    expect(agent).toMatchObject({
      platformLabel: "A2A Container",
      status: "READY",
      internalNetworkOnly: true,
      usageMode: "CALLABLE",
      configuration: {
        onboardingSource: "CONTAINER_IMAGE",
        imageReference: imageAgentInput.image,
        imageDigest: expect.stringContaining("@sha256:"),
        deploymentName: "tali-a2a-managed",
      },
    });
    expect(agent.skills.map((skill) => skill.id)).toEqual(["research"]);
    expect(runtime.onboard).toHaveBeenCalledWith(expect.objectContaining({
      agentId: agent.id,
      instanceId: agent.configuration.managedInstanceId,
      image: imageAgentInput.image,
      projectId: projectStore.projectId,
    }));
    await expect(service.store.listManagedInstances()).resolves.toEqual([
      expect.objectContaining({
        agentId: agent.id,
        id: agent.configuration.managedInstanceId,
        status: "READY",
        runtimeNamespace: "tp-abcdefghijklm",
        deploymentName: "tali-a2a-managed",
        podName: "tali-a2a-managed-76d8d9f4d9-h7k2p",
        imageDigest: expect.stringContaining("@sha256:"),
      }),
    ]);
    await expect(
      projectStore.database().agentRecord.findUniqueOrThrow({
        where: {
          projectId_id: {
            projectId: projectStore.projectId,
            id: agent.configuration.managedInstanceId!,
          },
        },
        select: { kind: true, catalogAgentId: true },
      }),
    ).resolves.toEqual({ kind: "A2A", catalogAgentId: agent.id });

    await service.discover(agent.id);
    expect(runtime.onboard).toHaveBeenLastCalledWith(expect.objectContaining({
      image: "ghcr.io/acme/research-agent@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    }));

    // Registered containers and presets have the same Instance deletion semantics.
    await service.removeInstance(agent.configuration.managedInstanceId!);
    expect(await service.store.getAgent(agent.id)).toBeDefined();
    const recreated = await service.discover(agent.id);
    expect(recreated.configuration.managedInstanceId).not.toBe(agent.configuration.managedInstanceId);
    const recreatedId = recreated.configuration.managedInstanceId!;
    await service.removeInstance(recreatedId);
    const instantiated = await service.instantiate(agent.id, "local-admin");
    expect(instantiated.runtime).toBe("kubernetes");
    expect(instantiated.id).not.toBe(recreatedId);
    expect((await service.store.getAgent(agent.id))?.configuration.managedInstanceId).toBe(instantiated.id);
    expect(runtime.onboard).toHaveBeenLastCalledWith(expect.objectContaining({
      image: "ghcr.io/acme/research-agent@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    }));
    await service.removeInstance(agent.configuration.managedInstanceId!);
    expect(await service.store.getManagedInstance(instantiated.id)).toBeDefined();

    await expect(service.remove(agent.id)).resolves.toBe(true);
    await expect(service.remove(agent.id)).resolves.toBe(false);
    expect(runtime.remove).toHaveBeenCalledTimes(3);
    expect(runtime.remove).toHaveBeenCalledWith(expect.objectContaining({
      agentId: agent.id,
      instanceId: agent.configuration.managedInstanceId,
      projectId: projectStore.projectId,
    }));
    await expect(service.store.listManagedInstances()).resolves.toEqual([]);
  });

  it("keeps a failed Container Image onboarding visible for retry", async () => {
    const projectStore = createTestStore();
    await projectStore.database().projectRuntimeTarget.create({
      data: {
        projectId: projectStore.projectId,
        clusterId: "in-cluster",
        namespace: "tp-abcdefghijklm",
        status: "ready",
      },
    });
    const runtime: ManagedAgentRuntimeClient = {
      onboard: vi.fn(async () => {
        throw new Error("ImagePullBackOff: registry authentication failed");
      }),
      remove: vi.fn(async () => undefined),
    };
    const discovery: AgentDiscoveryClient = {
      discover: vi.fn(),
    };
    const service = new AgentGardenService(
      new AgentGardenStore(projectStore.projectId, projectStore.database()),
      projectStore,
      discovery,
      undefined,
      runtime,
    );

    const agent = await service.onboard(imageAgentInput, "local-admin");

    expect(agent).toMatchObject({
      status: "UNAVAILABLE",
      lastDiscoveryError: "ImagePullBackOff: registry authentication failed",
    });
    expect(discovery.discover).not.toHaveBeenCalled();
    await expect(service.store.getAgent(agent.id)).resolves.toMatchObject({
      status: "UNAVAILABLE",
    });
    await expect(service.store.listManagedInstances()).resolves.toEqual([
      expect.objectContaining({
        agentId: agent.id,
        id: agent.configuration.managedInstanceId,
        status: "FAILED",
        error: "ImagePullBackOff: registry authentication failed",
      }),
    ]);
  });

  it("rejects Repository onboarding until the isolated builder is enabled", async () => {
    const projectStore = createTestStore();
    const service = new AgentGardenService(
      new AgentGardenStore(projectStore.projectId, projectStore.database()),
      projectStore,
    );

    await expect(service.onboard({
      sourceType: "git-repository",
      name: "Repository Agent",
      description: "Builds and runs the Agent from a Git repository.",
      category: "Developer Tools",
      owner: "Developer Experience",
      tags: [],
      usageMode: "CALLABLE",
      repositoryUrl: "https://github.com/acme/repository-agent",
      revision: "main",
      contextDir: ".",
      dockerfile: "Dockerfile",
      containerPort: 8_080,
      agentCardPath: "/.well-known/agent-card.json",
    }, "local-admin")).rejects.toThrow("not enabled yet");
  });
});
