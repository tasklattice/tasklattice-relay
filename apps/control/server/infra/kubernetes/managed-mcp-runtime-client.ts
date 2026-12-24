import { createHash } from "node:crypto";
import {
  AppsV1Api,
  CoreV1Api,
  KubeConfig,
  KubernetesObjectApi,
  PatchStrategy,
  RbacAuthorizationV1Api,
  type V1ClusterRoleBinding,
  type V1ConfigMap,
  type V1Deployment,
  type V1EnvVar,
  type V1Pod,
  type V1Secret,
  type V1Service,
  type V1ServiceAccount,
} from "@kubernetes/client-node";
import type {
  SelfHostedMcpDeployment,
  SelfHostedMcpLogs,
  SelfHostedMcpRuntimePhase,
  SelfHostedMcpRuntimeStatus,
} from "@tali/contracts";
import { getWorkerConfig } from "../config/worker-config";
import { readProjectNamespaceOwner, withNamespaceOwner } from "./project-resource-ownership";

const FIELD_MANAGER = "tali-control-self-hosted-mcp";
const DEFAULT_DEPLOY_TIMEOUT_MS = 120_000;
const DEFAULT_POLL_INTERVAL_MS = 1_500;

export function managedMcpResourceName(serverId: string): string {
  const hash = createHash("sha256").update(serverId).digest("hex").slice(0, 12);
  return `tali-mcp-${hash}`;
}

export function managedMcpClusterRoleBindingName(
  namespace: string,
  resourceName: string,
): string {
  const hash = createHash("sha256")
    .update(`${namespace}/${resourceName}`)
    .digest("hex")
    .slice(0, 16);
  return `tali-mcp-${hash}`;
}

export function selfHostedMcpServiceEndpoint(
  namespace: string,
  resourceName: string,
  port: number,
  mcpPath = "/mcp",
): string {
  const normalizedPath = mcpPath.startsWith("/") ? mcpPath : `/${mcpPath}`;
  return `http://${resourceName}.${namespace}.svc.cluster.local:${port}${normalizedPath}`;
}

export interface ManagedMcpDeployInput {
  projectId: string;
  namespace: string;
  serverId: string;
  serverName: string;
  deployment: SelfHostedMcpDeployment;
  /** Resolved secret key -> plaintext value to store inside the Pod's K8s Secret. */
  envSecrets: Record<string, string>;
  /** Optional inbound Bearer token expected by the MCP server (e.g. MCP_AUTH_TOKEN). */
  inboundAuthToken?: string;
  /** Extra plain args (used by custom containers). */
  customArgs?: string[];
  restartNonce?: string;
}

export interface ManagedMcpDeployResult {
  namespace: string;
  deploymentName: string;
  serviceName: string;
  endpoint: string;
  podName?: string;
  phase: SelfHostedMcpRuntimePhase;
  desiredReplicas: number;
  readyReplicas: number;
}

export interface ManagedMcpRuntimeClient {
  deploy(input: ManagedMcpDeployInput): Promise<ManagedMcpDeployResult>;
  restart(input: { namespace: string; serverId: string }): Promise<void>;
  remove(input: { namespace: string; serverId: string }): Promise<void>;
  inspect(input: {
    namespace: string;
    serverId: string;
    endpoint: string;
    image: string;
  }): Promise<SelfHostedMcpRuntimeStatus>;
  readLogs(input: {
    namespace: string;
    serverId: string;
    tailLines?: number;
    previous?: boolean;
  }): Promise<SelfHostedMcpLogs>;
}

function isNotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown; statusCode?: unknown }).code
    ?? (error as { statusCode?: unknown }).statusCode;
  if (code === 404) return true;
  const body = (error as { body?: unknown }).body;
  return typeof body === "string" && body.includes('"code":404');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function buildContainerSpec(input: ManagedMcpDeployInput, secretName: string | undefined) {
  const { deployment, inboundAuthToken, envSecrets, customArgs } = input;
  const port = deployment.port;
  const env: V1EnvVar[] = [];
  let args: string[] = [];
  let configFiles: Record<string, string> | undefined;
  let healthPath: string | undefined = "/healthz";
  let needsInClusterClusterRole: "kubernetes" | "argo-workflows" | undefined;

  const secretEnv = (name: string, key: string) => {
    if (!secretName) return;
    env.push({
      name,
      valueFrom: { secretKeyRef: { name: secretName, key } },
    });
  };

  switch (deployment.presetId) {
    case "kubernetes": {
      needsInClusterClusterRole = "kubernetes";
      args = ["--config", "/etc/tali-mcp/config.toml"];
      configFiles = {
        "config.toml": [
          `port = "${port}"`,
          `read_only = ${deployment.readOnly ? "true" : "false"}`,
          ...(!deployment.readOnly ? ["disable_destructive = true"] : []),
          "",
        ].join("\n"),
      };
      healthPath = "/healthz";
      break;
    }
    case "argocd": {
      args = ["http", "--stateless"];
      env.push(
        { name: "PORT", value: String(port) },
        { name: "MCP_BIND_ADDRESS", value: "0.0.0.0" },
        { name: "MCP_READ_ONLY", value: deployment.readOnly ? "true" : "false" },
      );
      if (deployment.config.argocdBaseUrl) {
        env.push({ name: "ARGOCD_BASE_URL", value: deployment.config.argocdBaseUrl });
      }
      if (deployment.config.insecureSkipVerify === "true") {
        env.push({ name: "NODE_TLS_REJECT_UNAUTHORIZED", value: "0" });
      }
      if (inboundAuthToken) {
        secretEnv("MCP_AUTH_TOKEN", "MCP_AUTH_TOKEN");
      } else {
        args.push("--allow-unauthenticated");
      }
      if (envSecrets.ARGOCD_API_TOKEN) {
        secretEnv("ARGOCD_API_TOKEN", "ARGOCD_API_TOKEN");
      }
      healthPath = "/healthz";
      break;
    }
    case "argo-workflows": {
      args = [
        "--transport",
        "streamable-http",
        "--http-addr",
        `:${port}`,
        ...(deployment.readOnly ? ["--read-only"] : []),
        ...(deployment.config.namespace ? ["--namespace", deployment.config.namespace] : []),
        ...(deployment.config.argoServer ? ["--argo-server", deployment.config.argoServer] : []),
        ...(deployment.config.insecureSkipVerify === "true" ? ["--argo-insecure-skip-verify"] : []),
      ];
      if (!deployment.config.argoServer) {
        needsInClusterClusterRole = "argo-workflows";
      }
      if (envSecrets.ARGO_TOKEN) {
        secretEnv("ARGO_TOKEN", "ARGO_TOKEN");
      }
      healthPath = undefined;
      break;
    }
    case "jupyter": {
      args = [
        "start",
        "--transport",
        "streamable-http",
        "--host",
        "0.0.0.0",
        "--port",
        String(port),
      ];
      env.push(
        { name: "TRANSPORT", value: "streamable-http" },
        { name: "HOST", value: "0.0.0.0" },
        { name: "PORT", value: String(port) },
        { name: "JUPYTERLAB", value: "True" },
        { name: "START_NEW_CODE_SANDBOX", value: deployment.readOnly ? "False" : "True" },
      );
      if (deployment.config.jupyterUrl) {
        env.push({ name: "JUPYTER_URL", value: deployment.config.jupyterUrl });
      }
      if (deployment.config.documentId) {
        env.push({ name: "DOCUMENT_ID", value: deployment.config.documentId });
      }
      if (inboundAuthToken) {
        secretEnv("MCP_TOKEN", "MCP_TOKEN");
      } else {
        args.push("--insecure-mcp-noauth");
      }
      if (envSecrets.JUPYTER_TOKEN) {
        secretEnv("JUPYTER_TOKEN", "JUPYTER_TOKEN");
      }
      healthPath = "/api/healthz";
      break;
    }
    case "custom":
    default: {
      args = [...(customArgs ?? [])];
      env.push({ name: "PORT", value: String(port) });
      for (const [key, value] of Object.entries(deployment.config)) {
        if (/^[A-Z_][A-Z0-9_]*$/.test(key)) {
          env.push({ name: key, value });
        }
      }
      if (inboundAuthToken) {
        secretEnv("MCP_TOKEN", "MCP_TOKEN");
      }
      for (const key of Object.keys(envSecrets)) {
        if (/^[A-Z_][A-Z0-9_]*$/.test(key)) {
          secretEnv(key, key);
        }
      }
      healthPath = undefined;
      break;
    }
  }

  return { args, env, configFiles, healthPath, needsInClusterClusterRole };
}

function summarizePod(pods: V1Pod[]): {
  podName: string | null;
  podPhase: string | null;
  restarts: number;
  startedAt: string | null;
  message: string | null;
} {
  if (!pods.length) {
    return { podName: null, podPhase: null, restarts: 0, startedAt: null, message: null };
  }
  const sorted = [...pods].sort((a, b) => {
    const aTime = a.metadata?.creationTimestamp ? new Date(a.metadata.creationTimestamp).getTime() : 0;
    const bTime = b.metadata?.creationTimestamp ? new Date(b.metadata.creationTimestamp).getTime() : 0;
    return bTime - aTime;
  });
  const pod = sorted[0]!;
  const statuses = pod.status?.containerStatuses ?? [];
  const restarts = statuses.reduce((sum, s) => sum + (s.restartCount ?? 0), 0);
  const waiting = statuses.find((s) => s.state?.waiting?.reason)?.state?.waiting;
  const terminated = statuses.find((s) => s.state?.terminated?.reason)?.state?.terminated;
  const message = waiting
    ? `${waiting.reason}${waiting.message ? `: ${waiting.message}` : ""}`
    : terminated?.exitCode
      ? `${terminated.reason} (exit ${terminated.exitCode})`
      : pod.status?.message ?? null;
  const startedAt = pod.status?.startTime
    ? new Date(pod.status.startTime).toISOString()
    : null;
  return {
    podName: pod.metadata?.name ?? null,
    podPhase: pod.status?.phase ?? null,
    restarts,
    startedAt,
    message,
  };
}

export class KubernetesManagedMcpRuntimeClient implements ManagedMcpRuntimeClient {
  private readonly apps: AppsV1Api;
  private readonly core: CoreV1Api;
  private readonly rbac: RbacAuthorizationV1Api;
  private readonly objects: KubernetesObjectApi;
  private readonly deployTimeoutMs: number;
  private readonly pollIntervalMs: number;

  constructor(options?: {
    apps?: AppsV1Api;
    core?: CoreV1Api;
    rbac?: RbacAuthorizationV1Api;
    objects?: KubernetesObjectApi;
    deployTimeoutMs?: number;
    pollIntervalMs?: number;
  }) {
    const kc = new KubeConfig();
    if (!options?.apps || !options?.core || !options?.rbac || !options?.objects) {
      kc.loadFromDefault();
    }
    this.apps = options?.apps ?? kc.makeApiClient(AppsV1Api);
    this.core = options?.core ?? kc.makeApiClient(CoreV1Api);
    this.rbac = options?.rbac ?? kc.makeApiClient(RbacAuthorizationV1Api);
    this.objects = options?.objects ?? KubernetesObjectApi.makeApiClient(kc);
    this.deployTimeoutMs = options?.deployTimeoutMs ?? DEFAULT_DEPLOY_TIMEOUT_MS;
    this.pollIntervalMs = options?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  }

  private async applyObject(body: Record<string, unknown>): Promise<void> {
    await this.objects.patch(
      body as never,
      undefined,
      undefined,
      FIELD_MANAGER,
      true,
      PatchStrategy.ServerSideApply,
    );
  }

  async deploy(input: ManagedMcpDeployInput): Promise<ManagedMcpDeployResult> {
    const resourceName = managedMcpResourceName(input.serverId);
    const workerCfg = getWorkerConfig();
    const owner = await readProjectNamespaceOwner(input.namespace, input.projectId);

    const labels: Record<string, string> = {
      "app.kubernetes.io/name": "tali-self-hosted-mcp",
      "app.kubernetes.io/instance": resourceName,
      "app.kubernetes.io/managed-by": "tali-control-worker",
      "tali.io/project-id": input.projectId,
      "tali.io/mcp-server-id": input.serverId,
      "tali.io/mcp-preset": input.deployment.presetId,
    };

    // 1. Store any secret env vars in a project-scoped Secret
    const secretData: Record<string, string> = { ...input.envSecrets };
    if (input.inboundAuthToken) {
      if (input.deployment.presetId === "argocd") {
        secretData.MCP_AUTH_TOKEN = input.inboundAuthToken;
      } else if (
        input.deployment.presetId === "custom"
        || input.deployment.presetId === "jupyter"
      ) {
        secretData.MCP_TOKEN = input.inboundAuthToken;
      }
    }
    const secretName = Object.keys(secretData).length > 0 ? `${resourceName}-env` : undefined;
    if (secretName) {
      const secretManifest: V1Secret = withNamespaceOwner({
        apiVersion: "v1",
        kind: "Secret",
        metadata: {
          name: secretName,
          namespace: input.namespace,
          labels,
        },
        type: "Opaque",
        stringData: secretData,
      }, owner);
      await this.applyObject(secretManifest as unknown as Record<string, unknown>);
    }

    const spec = buildContainerSpec(input, secretName);

    const configMapName = spec.configFiles && Object.keys(spec.configFiles).length > 0
      ? `${resourceName}-config`
      : undefined;
    if (configMapName && spec.configFiles) {
      const cmManifest: V1ConfigMap = withNamespaceOwner({
        apiVersion: "v1",
        kind: "ConfigMap",
        metadata: {
          name: configMapName,
          namespace: input.namespace,
          labels,
        },
        data: spec.configFiles,
      }, owner);
      await this.applyObject(cmManifest as unknown as Record<string, unknown>);
    }

    // 2. If in-cluster read-only K8s / Argo Workflows access is needed, bind dedicated SA to pre-created read-only ClusterRole
    let serviceAccountName: string | undefined;
    if (spec.needsInClusterClusterRole) {
      const clusterRoleName =
        spec.needsInClusterClusterRole === "kubernetes"
          ? workerCfg.self_hosted_mcp.k8sReadonlyClusterRole
          : workerCfg.self_hosted_mcp.argoWorkflowsReadonlyClusterRole;
      if (!clusterRoleName) {
        throw new Error(
          `In-cluster read-only ClusterRole for ${spec.needsInClusterClusterRole} is not configured in worker.self_hosted_mcp.`,
        );
      }
      serviceAccountName = resourceName;
      const sa: V1ServiceAccount = withNamespaceOwner({
        apiVersion: "v1",
        kind: "ServiceAccount",
        metadata: {
          name: serviceAccountName,
          namespace: input.namespace,
          labels,
        },
        automountServiceAccountToken: true,
      }, owner);
      await this.applyObject(sa as unknown as Record<string, unknown>);

      const crbName = managedMcpClusterRoleBindingName(input.namespace, resourceName);
      const crb: V1ClusterRoleBinding = {
        apiVersion: "rbac.authorization.k8s.io/v1",
        kind: "ClusterRoleBinding",
        metadata: {
          name: crbName,
          labels,
        },
        subjects: [
          {
            kind: "ServiceAccount",
            name: serviceAccountName,
            namespace: input.namespace,
          },
        ],
        roleRef: {
          apiGroup: "rbac.authorization.k8s.io",
          kind: "ClusterRole",
          name: clusterRoleName,
        },
      };
      await this.applyObject(crb as unknown as Record<string, unknown>);
    }

    // 3. Apply hardened Deployment
    const probe = spec.healthPath
      ? { httpGet: { path: spec.healthPath, port: "http" } }
      : { tcpSocket: { port: "http" } };
    const podAnnotations: Record<string, string> = {
      "tali.io/mcp-config-hash": createHash("sha256")
        .update(JSON.stringify({
          image: input.deployment.image,
          port: input.deployment.port,
          readOnly: input.deployment.readOnly,
          config: input.deployment.config,
          secretKeys: Object.keys(secretData).sort(),
          args: spec.args,
        }))
        .digest("hex")
        .slice(0, 16),
    };
    if (input.restartNonce) {
      podAnnotations["tali.io/restarted-at"] = input.restartNonce;
    }

    const deploymentManifest: V1Deployment = withNamespaceOwner({
      apiVersion: "apps/v1",
      kind: "Deployment",
      metadata: {
        name: resourceName,
        namespace: input.namespace,
        labels,
      },
      spec: {
        replicas: 1,
        selector: {
          matchLabels: {
            "app.kubernetes.io/instance": resourceName,
          },
        },
        template: {
          metadata: {
            labels,
            annotations: podAnnotations,
          },
          spec: {
            ...(serviceAccountName
              ? { serviceAccountName, automountServiceAccountToken: true }
              : { automountServiceAccountToken: false }),
            ...(workerCfg.self_hosted_mcp.imagePullSecrets.length
              ? { imagePullSecrets: workerCfg.self_hosted_mcp.imagePullSecrets }
              : {}),
            securityContext: {
              runAsNonRoot: true,
              ...(!workerCfg.openshift.enabled ? { runAsUser: 1000, runAsGroup: 1000 } : {}),
              seccompProfile: { type: "RuntimeDefault" },
            },
            containers: [
              {
                name: "mcp",
                image: input.deployment.image,
                imagePullPolicy: workerCfg.self_hosted_mcp.imagePullPolicy,
                args: spec.args,
                env: spec.env,
                ...(configMapName
                  ? {
                      volumeMounts: [
                        { name: "mcp-config", mountPath: "/etc/tali-mcp", readOnly: true },
                      ],
                    }
                  : {}),
                ports: [{ name: "http", containerPort: input.deployment.port }],
                readinessProbe: {
                  ...probe,
                  initialDelaySeconds: 2,
                  periodSeconds: 5,
                },
                livenessProbe: {
                  ...probe,
                  initialDelaySeconds: 5,
                  periodSeconds: 15,
                },
                resources: {
                  requests: { cpu: "25m", memory: "64Mi" },
                  limits: { cpu: "250m", memory: "256Mi" },
                },
                securityContext: {
                  allowPrivilegeEscalation: false,
                  capabilities: { drop: ["ALL"] },
                },
              },
            ],
            ...(configMapName
              ? {
                  volumes: [
                    { name: "mcp-config", configMap: { name: configMapName } },
                  ],
                }
              : {}),
          },
        },
      },
    }, owner);
    await this.applyObject(deploymentManifest as unknown as Record<string, unknown>);

    // 4. Apply ClusterIP Service
    const serviceManifest: V1Service = withNamespaceOwner({
      apiVersion: "v1",
      kind: "Service",
      metadata: {
        name: resourceName,
        namespace: input.namespace,
        labels,
      },
      spec: {
        type: "ClusterIP",
        selector: {
          "app.kubernetes.io/instance": resourceName,
        },
        ports: [
          {
            name: "http",
            port: input.deployment.port,
            targetPort: "http",
          },
        ],
      },
    }, owner);
    await this.applyObject(serviceManifest as unknown as Record<string, unknown>);

    // 5. Wait for Pod readiness
    const endpoint = selfHostedMcpServiceEndpoint(
      input.namespace,
      resourceName,
      input.deployment.port,
      input.deployment.mcpPath,
    );
    const deadline = Date.now() + this.deployTimeoutMs;
    while (Date.now() < deadline) {
      const status = await this.inspect({
        namespace: input.namespace,
        serverId: input.serverId,
        endpoint,
        image: input.deployment.image,
      });
      if (status.phase === "RUNNING" && status.readyReplicas >= 1) {
        return {
          namespace: input.namespace,
          deploymentName: resourceName,
          serviceName: resourceName,
          endpoint,
          ...(status.podName ? { podName: status.podName } : {}),
          phase: "RUNNING",
          desiredReplicas: status.desiredReplicas,
          readyReplicas: status.readyReplicas,
        };
      }
      await sleep(this.pollIntervalMs);
    }

    const finalStatus = await this.inspect({
      namespace: input.namespace,
      serverId: input.serverId,
      endpoint,
      image: input.deployment.image,
    });
    throw new Error(
      `Self-hosted MCP "${input.serverName}" did not become ready within ${Math.round(this.deployTimeoutMs / 1000)}s${finalStatus.message ? ` (${finalStatus.message})` : ""}.`,
    );
  }

  async restart(input: { namespace: string; serverId: string }): Promise<void> {
    const resourceName = managedMcpResourceName(input.serverId);
    const restartedAt = new Date().toISOString();
    await this.applyObject({
      apiVersion: "apps/v1",
      kind: "Deployment",
      metadata: {
        name: resourceName,
        namespace: input.namespace,
      },
      spec: {
        template: {
          metadata: {
            annotations: {
              "tali.io/restarted-at": restartedAt,
            },
          },
        },
      },
    });
  }

  async remove(input: { namespace: string; serverId: string }): Promise<void> {
    const resourceName = managedMcpResourceName(input.serverId);
    const crbName = managedMcpClusterRoleBindingName(input.namespace, resourceName);
    const ignoreNotFound = async (fn: () => Promise<unknown>) => {
      try {
        await fn();
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    };
    await ignoreNotFound(() =>
      this.apps.deleteNamespacedDeployment({ name: resourceName, namespace: input.namespace }),
    );
    await ignoreNotFound(() =>
      this.core.deleteNamespacedService({ name: resourceName, namespace: input.namespace }),
    );
    await ignoreNotFound(() =>
      this.core.deleteNamespacedConfigMap({ name: `${resourceName}-config`, namespace: input.namespace }),
    );
    await ignoreNotFound(() =>
      this.core.deleteNamespacedSecret({ name: `${resourceName}-env`, namespace: input.namespace }),
    );
    await ignoreNotFound(() =>
      this.core.deleteNamespacedServiceAccount({ name: resourceName, namespace: input.namespace }),
    );
    await ignoreNotFound(() =>
      this.rbac.deleteClusterRoleBinding({ name: crbName }),
    );
  }

  async inspect(input: {
    namespace: string;
    serverId: string;
    endpoint: string;
    image: string;
  }): Promise<SelfHostedMcpRuntimeStatus> {
    const resourceName = managedMcpResourceName(input.serverId);
    let deployment: V1Deployment | undefined;
    try {
      deployment = await this.apps.readNamespacedDeployment({
        name: resourceName,
        namespace: input.namespace,
      });
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }

    const podList = await this.core.listNamespacedPod({
      namespace: input.namespace,
      labelSelector: `app.kubernetes.io/instance=${resourceName}`,
    });
    const podSummary = summarizePod(podList.items ?? []);
    const desiredReplicas = deployment?.spec?.replicas ?? 0;
    const readyReplicas = deployment?.status?.readyReplicas ?? 0;
    const activeImage = deployment?.spec?.template?.spec?.containers?.[0]?.image ?? input.image;

    let phase: SelfHostedMcpRuntimePhase;
    if (!deployment) {
      phase = "PROVISIONING";
    } else if (readyReplicas >= desiredReplicas && desiredReplicas > 0) {
      phase = "RUNNING";
    } else if (podSummary.restarts >= 3 || (podSummary.message && /CrashLoopBackOff|ImagePullBackOff|ErrImagePull/i.test(podSummary.message))) {
      phase = "DEGRADED";
    } else {
      phase = "PROVISIONING";
    }

    return {
      serverId: input.serverId,
      namespace: input.namespace,
      deploymentName: resourceName,
      serviceName: resourceName,
      endpoint: input.endpoint,
      image: activeImage,
      phase,
      desiredReplicas,
      readyReplicas,
      podName: podSummary.podName,
      podPhase: podSummary.podPhase,
      restarts: podSummary.restarts,
      startedAt: podSummary.startedAt,
      message: podSummary.message,
    };
  }

  async readLogs(input: {
    namespace: string;
    serverId: string;
    tailLines?: number;
    previous?: boolean;
  }): Promise<SelfHostedMcpLogs> {
    const resourceName = managedMcpResourceName(input.serverId);
    const tailLines = Math.min(Math.max(input.tailLines ?? 200, 1), 1000);
    const podList = await this.core.listNamespacedPod({
      namespace: input.namespace,
      labelSelector: `app.kubernetes.io/instance=${resourceName}`,
    });
    const podSummary = summarizePod(podList.items ?? []);
    if (!podSummary.podName) {
      return {
        serverId: input.serverId,
        namespace: input.namespace,
        podName: null,
        lines: [],
        truncated: false,
      };
    }

    try {
      const raw = await this.core.readNamespacedPodLog({
        name: podSummary.podName,
        namespace: input.namespace,
        container: "mcp",
        tailLines,
        previous: input.previous ?? false,
        timestamps: true,
      });
      const text = typeof raw === "string" ? raw : String(raw ?? "");
      const lines = text ? text.split(/\r?\n/).filter((line, idx, arr) => idx < arr.length - 1 || line.length > 0) : [];
      return {
        serverId: input.serverId,
        namespace: input.namespace,
        podName: podSummary.podName,
        lines,
        truncated: lines.length >= tailLines,
      };
    } catch (error) {
      const code = (error as { code?: unknown; statusCode?: unknown })?.code
        ?? (error as { statusCode?: unknown })?.statusCode;
      if (code === 400 || code === 404 || isNotFound(error)) {
        return {
          serverId: input.serverId,
          namespace: input.namespace,
          podName: podSummary.podName,
          lines: [],
          truncated: false,
        };
      }
      throw error;
    }
  }
}

let sharedManagedMcpClient: ManagedMcpRuntimeClient | undefined;

export function createManagedMcpRuntimeClient(): ManagedMcpRuntimeClient {
  sharedManagedMcpClient ??= new KubernetesManagedMcpRuntimeClient();
  return sharedManagedMcpClient;
}
