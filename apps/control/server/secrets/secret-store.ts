import { CoreV1Api, KubeConfig, type V1Secret } from "@kubernetes/client-node";
import { kubernetesResourceName } from "@tali/contracts/resource-identity";
import { DatabaseSecretStore } from "./database-secret-store";

export interface SecretStore {
  referenceFor(projectId: string, resourceId: string): string;
  put(projectId: string, resourceId: string, secret: string): Promise<string>;
  get(reference: string): Promise<string>;
  delete(reference: string): Promise<void>;
}

type SecretCoreApi = Pick<
  CoreV1Api,
  | "readNamespacedSecret"
  | "createNamespacedSecret"
  | "replaceNamespacedSecret"
  | "deleteNamespacedSecret"
>;

const memorySecrets = new Map<string, string>();

function kubernetesSlug(value: string, fallback: string): string {
  return value.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+|-+$/g, "") || fallback;
}

function kubernetesSecretName(projectId: string, resourceId: string): string {
  return kubernetesResourceName("secret", JSON.stringify([projectId, resourceId]));
}

function kubernetesStatusCode(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as { code?: unknown; statusCode?: unknown };
  const status = Number(candidate.code ?? candidate.statusCode);
  return Number.isFinite(status) ? status : undefined;
}

export function kubernetesSecretLabels(
  projectId: string,
  resourceId: string,
): Record<string, string> {
  return {
    "app.kubernetes.io/managed-by": "tali",
    "tali.io/project-id": kubernetesSlug(projectId, "project").slice(0, 63),
    "tali.io/resource-id": kubernetesSlug(resourceId, "resource").slice(0, 63),
  };
}

export class DevelopmentSecretStore implements SecretStore {
  referenceFor(projectId: string, resourceId: string): string {
    return `memory://${projectId}/${resourceId}`;
  }
  async put(
    projectId: string,
    resourceId: string,
    secret: string,
  ): Promise<string> {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "Secret storage failed: Kubernetes Secret storage is required in production.",
      );
    }
    const reference = this.referenceFor(projectId, resourceId);
    memorySecrets.set(reference, secret);
    return reference;
  }

  async get(reference: string): Promise<string> {
    const secret = memorySecrets.get(reference);
    if (!secret) {
      throw new Error(
        "Managed credential is unavailable from the development secret store.",
      );
    }
    return secret;
  }

  async delete(reference: string): Promise<void> {
    memorySecrets.delete(reference);
  }
}

export class KubernetesSecretStore implements SecretStore {
  private readonly namespace: string;
  private core?: SecretCoreApi;

  constructor(options: { namespace?: string; core?: SecretCoreApi } = {}) {
    this.namespace = options.namespace ?? process.env.POD_NAMESPACE ?? "tali";
    if (options.core) this.core = options.core;
  }

  private api(): SecretCoreApi {
    if (!this.core) {
      const config = new KubeConfig();
      config.loadFromDefault();
      this.core = config.makeApiClient(CoreV1Api);
    }
    return this.core;
  }

  referenceFor(projectId: string, resourceId: string): string {
    return `k8s://${this.namespace}/${kubernetesSecretName(projectId, resourceId)}#CREDENTIAL`;
  }

  async put(
    projectId: string,
    resourceId: string,
    secret: string,
  ): Promise<string> {
    const name = kubernetesSecretName(projectId, resourceId);
    const core = this.api();
    let current: V1Secret | undefined;
    try {
      current = await core.readNamespacedSecret({ name, namespace: this.namespace });
    } catch (error) {
      if (kubernetesStatusCode(error) !== 404) {
        throw this.storageError(error);
      }
    }

    const body: V1Secret = {
      apiVersion: "v1",
      kind: "Secret",
      metadata: {
        name,
        namespace: this.namespace,
        labels: kubernetesSecretLabels(projectId, resourceId),
        ...(current?.metadata?.resourceVersion
          ? { resourceVersion: current.metadata.resourceVersion }
          : {}),
      },
      type: "Opaque",
      data: { CREDENTIAL: Buffer.from(secret).toString("base64") },
    };

    try {
      if (current) {
        await core.replaceNamespacedSecret({ name, namespace: this.namespace, body });
      } else {
        await core.createNamespacedSecret({ namespace: this.namespace, body });
      }
    } catch (error) {
      throw this.storageError(error);
    }
    return this.referenceFor(projectId, resourceId);
  }

  async get(reference: string): Promise<string> {
    const match = reference.match(/^k8s:\/\/([^/]+)\/([^#]+)#(.+)$/);
    if (!match) throw new Error("Invalid Kubernetes Secret reference.");
    const [, namespace, name, key] = match;
    let resource: V1Secret;
    try {
      resource = await this.api().readNamespacedSecret({
        namespace: namespace!,
        name: name!,
      });
    } catch (error) {
      throw this.storageError(error);
    }
    const encoded = resource.data?.[key!];
    if (!encoded) {
      throw new Error("Managed credential is missing from Kubernetes Secret.");
    }
    return Buffer.from(encoded, "base64").toString("utf8");
  }

  async delete(reference: string): Promise<void> {
    const match = reference.match(/^k8s:\/\/([^/]+)\/([^#]+)#/);
    if (!match) return;
    try {
      await this.api().deleteNamespacedSecret({
        namespace: match[1]!,
        name: match[2]!,
      });
    } catch (error) {
      if (kubernetesStatusCode(error) !== 404) {
        throw this.storageError(error);
      }
    }
  }

  private storageError(error: unknown): Error {
    const status = kubernetesStatusCode(error);
    return new Error(
      status !== undefined
        ? `Secret storage failed: Kubernetes API returned ${status}.`
        : `Secret storage failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function createSecretStore(): SecretStore {
  const primary = process.env.KUBERNETES_SERVICE_HOST
    ? new KubernetesSecretStore()
    : new DevelopmentSecretStore();
  return {
    referenceFor: (projectId, resourceId) => primary.referenceFor(projectId, resourceId),
    put: (projectId, resourceId, secret) => primary.put(projectId, resourceId, secret),
    get: (reference) => reference.startsWith("db://") ? new DatabaseSecretStore().get(reference) : primary.get(reference),
    delete: (reference) => reference.startsWith("db://") ? new DatabaseSecretStore().delete(reference) : primary.delete(reference),
  };
}
