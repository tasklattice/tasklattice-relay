import type {
  SelfHostedMcpLogs,
  SelfHostedMcpRuntimeStatus,
} from "@tali/contracts";
import { prisma } from "../../infra/db/prisma";
import type { PrismaClient } from "../../infra/generated/prisma/client";
import {
  createManagedMcpRuntimeClient,
  managedMcpResourceName,
  selfHostedMcpServiceEndpoint,
  type ManagedMcpRuntimeClient,
} from "../../infra/kubernetes/managed-mcp-runtime-client";
import { createSecretStore, type SecretStore } from "../../infra/secrets/secret-store";
import { ensureK8sReadonlyCodexBlueprint } from "../agent-garden/k8s-readonly-codex-seed";
import { ProjectStore } from "../projects/project-store";
import { discoverUpstreamMcpTools } from "./relay-mcp-client";

function safeError(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 4_000);
}

export class SelfHostedMcpService {
  constructor(
    private readonly db: PrismaClient = prisma(),
    private readonly runtime: ManagedMcpRuntimeClient = createManagedMcpRuntimeClient(),
    private readonly secrets: Pick<SecretStore, "get" | "put" | "delete"> = createSecretStore(),
  ) {}

  private async resolveNamespace(projectId: string): Promise<string> {
    const target = await this.db.projectRuntimeTarget.findUnique({
      where: { projectId },
      select: { namespace: true, status: true },
    });
    if (!target?.namespace) {
      throw new Error("Project runtime namespace is not initialized yet.");
    }
    return target.namespace;
  }

  async deploy(projectId: string, serverId: string, restartNonce?: string): Promise<void> {
    const store = new ProjectStore(projectId, this.db);
    const server = await store.getMcpServerDefinition(serverId);
    if (!server || server.hostingMode !== "self_hosted" || !server.selfHosted) {
      return;
    }

    const namespace = server.selfHosted.namespace || await this.resolveNamespace(projectId);
    const resourceName = managedMcpResourceName(server.id);
    const endpoint = selfHostedMcpServiceEndpoint(
      namespace,
      resourceName,
      server.selfHosted.port,
      server.selfHosted.mcpPath,
    );

    try {
      const envSecrets: Record<string, string> = {};
      for (const [envKey, secretRef] of Object.entries(server.selfHosted.secretRefs)) {
        envSecrets[envKey] = await this.secrets.get(secretRef);
      }
      const inboundAuthToken = server.authReference
        ? await this.secrets.get(server.authReference)
        : undefined;

      const deployed = await this.runtime.deploy({
        projectId,
        namespace,
        serverId: server.id,
        serverName: server.name,
        deployment: server.selfHosted,
        envSecrets,
        ...(inboundAuthToken ? { inboundAuthToken } : {}),
        customArgs: server.args,
        ...(restartNonce ? { restartNonce } : {}),
      });

      const now = new Date().toISOString();
      const latest = await store.getMcpServerDefinition(serverId);
      if (!latest || latest.hostingMode !== "self_hosted" || !latest.selfHosted) {
        return;
      }
      const updated = await store.saveMcpServerDefinition({
        ...latest,
        endpoint: deployed.endpoint,
        selfHosted: {
          ...latest.selfHosted,
          namespace: deployed.namespace,
          deploymentName: deployed.deploymentName,
          serviceName: deployed.serviceName,
          ...(deployed.podName ? { podName: deployed.podName } : {}),
          phase: deployed.phase,
          desiredReplicas: deployed.desiredReplicas,
          readyReplicas: deployed.readyReplicas,
          lastDeployedAt: now,
          lastError: null,
        },
      });

      // Automatically discover live MCP tools once the Pod is ready
      try {
        const tools = await discoverUpstreamMcpTools(updated, this.secrets, projectId);
        await store.saveMcpDiscovery(updated.id, {
          status: "HEALTHY",
          attemptedAt: now,
          discoveredAt: new Date().toISOString(),
          tools,
        });
        if (updated.selfHosted?.presetId === "kubernetes" && updated.selfHosted.readOnly) {
          await ensureK8sReadonlyCodexBlueprint(this.db, projectId).catch((blueprintError) => {
            console.warn(
              `[self-hosted-mcp] failed to sync Kubernetes inspector blueprint for ${projectId}: ${safeError(blueprintError)}`,
            );
          });
        }
      } catch (discoveryError) {
        await store.saveMcpDiscovery(updated.id, {
          status: "UNAVAILABLE",
          attemptedAt: now,
          error: safeError(discoveryError),
        });
      }
    } catch (error) {
      const latest = await store.getMcpServerDefinition(serverId);
      if (!latest || latest.hostingMode !== "self_hosted" || !latest.selfHosted) {
        return;
      }
      const superseded = latest.selfHosted.image !== server.selfHosted.image
        || latest.selfHosted.port !== server.selfHosted.port
        || latest.selfHosted.readOnly !== server.selfHosted.readOnly
        || JSON.stringify(latest.selfHosted.config) !== JSON.stringify(server.selfHosted.config);
      if (superseded) {
        // User updated configuration while this attempt was timing out; retry immediately with latest spec.
        return this.deploy(projectId, serverId, restartNonce);
      }
      await store.saveMcpServerDefinition({
        ...latest,
        endpoint,
        selfHosted: {
          ...latest.selfHosted,
          namespace,
          deploymentName: resourceName,
          serviceName: resourceName,
          phase: "FAILED",
          lastError: safeError(error),
        },
      });
      throw error;
    }
  }

  async restart(projectId: string, serverId: string): Promise<void> {
    const store = new ProjectStore(projectId, this.db);
    const server = await store.getMcpServerDefinition(serverId);
    if (!server || server.hostingMode !== "self_hosted" || !server.selfHosted) {
      return;
    }
    const namespace = server.selfHosted.namespace || await this.resolveNamespace(projectId);
    await this.runtime.restart({ namespace, serverId });
    await this.deploy(projectId, serverId, new Date().toISOString());
  }

  async remove(projectId: string, serverId: string, namespaceOverride?: string): Promise<void> {
    const namespace = namespaceOverride || await this.resolveNamespace(projectId).catch(() => "");
    if (!namespace) return;
    await this.runtime.remove({ namespace, serverId });
  }

  async inspect(projectId: string, serverId: string): Promise<SelfHostedMcpRuntimeStatus> {
    const store = new ProjectStore(projectId, this.db);
    const server = await store.getMcpServerDefinition(serverId);
    if (!server) throw new Error("MCP server was not found.");
    if (server.hostingMode !== "self_hosted" || !server.selfHosted) {
      throw new Error("Runtime inspection is only available for self-hosted MCP servers.");
    }
    const namespace = server.selfHosted.namespace || await this.resolveNamespace(projectId);
    const resourceName = managedMcpResourceName(server.id);
    const endpoint = server.endpoint || selfHostedMcpServiceEndpoint(
      namespace,
      resourceName,
      server.selfHosted.port,
      server.selfHosted.mcpPath,
    );
    return this.runtime.inspect({
      namespace,
      serverId: server.id,
      endpoint,
      image: server.selfHosted.image,
    });
  }

  async readLogs(
    projectId: string,
    serverId: string,
    options?: { tailLines?: number; previous?: boolean },
  ): Promise<SelfHostedMcpLogs> {
    const store = new ProjectStore(projectId, this.db);
    const server = await store.getMcpServerDefinition(serverId);
    if (!server) throw new Error("MCP server was not found.");
    if (server.hostingMode !== "self_hosted" || !server.selfHosted) {
      throw new Error("Container logs are only available for self-hosted MCP servers.");
    }
    const namespace = server.selfHosted.namespace || await this.resolveNamespace(projectId);
    return this.runtime.readLogs({
      namespace,
      serverId: server.id,
      ...(options?.tailLines !== undefined ? { tailLines: options.tailLines } : {}),
      ...(options?.previous !== undefined ? { previous: options.previous } : {}),
    });
  }
}
