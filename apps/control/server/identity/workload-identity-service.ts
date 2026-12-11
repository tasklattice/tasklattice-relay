import {
  CoreV1Api,
  CustomObjectsApi,
  KubeConfig,
  StorageV1Api,
  type V1Pod,
} from "@kubernetes/client-node";
import { PromiseMiddlewareWrapper } from "@kubernetes/client-node/dist/gen/middleware.js";
import type { Instance as Agent } from "@tali/contracts";
import { execOpenShellSandboxCommand, type OpenShellTarget } from "@tali/runner";
import { isSpiffeWebhookServerActive } from "./spiffe-admission-webhook";

export type WorkloadIdentityStatus =
  | "ISSUED"
  | "REGISTERED"
  | "PENDING"
  | "UNAVAILABLE";

export interface LiveSvidSnapshot {
  available: boolean;
  type: "X.509-SVID";
  spiffeId?: string;
  hint?: string;
  serialNumber?: string;
  fingerprintSha256?: string;
  validAfter?: string;
  validUntil?: string;
  caValidUntil?: string;
  jwtSupported: boolean;
  jwtAudience?: string;
  jwtIssuer?: string;
  jwtValidUntil?: string;
  error?: string;
}

export interface InstanceWorkloadIdentitySnapshot {
  collectedAt: string;
  enabled: boolean;
  trustDomain: string;
  instanceId: string;
  instanceName: string;
  runtimeKind: "openshell-sandbox" | "managed-a2a";
  status: WorkloadIdentityStatus;
  spiffeId: string | null;
  attestationRule: string | null;
  attestationSelector: string | null;
  ttl: string;
  podName?: string;
  podUid?: string;
  podPhase?: string;
  socketMounted: boolean;
  workloadApiSocket: string;
  svid: LiveSvidSnapshot | null;
}

export interface WorkloadIdentityComponentStatus {
  name: string;
  role: string;
  ready: boolean;
  readyCount: number;
  totalCount: number;
}

export interface AttestationRuleSnapshot {
  name: string;
  className: string;
  hint?: string;
  ttl: string;
  template: string;
  selectorSummary: string;
  fallback: boolean;
  podsSelected: number;
  entriesToSet: number;
  entryFailures: number;
}

export interface ProjectWorkloadIdentitySnapshot {
  collectedAt: string;
  enabled: boolean;
  trustDomain: string;
  jwtIssuer: string;
  trustBundlePem: string | null;
  spireNamespace: string;
  csiDriverRegistered: boolean;
  podInjectorReady: boolean;
  components: WorkloadIdentityComponentStatus[];
  attestationRules: AttestationRuleSnapshot[];
  identities: InstanceWorkloadIdentitySnapshot[];
}

const DEFAULT_WORKLOAD_SOCKET = "/run/spire/sockets/spire-agent.sock";
const SPIRE_NAMESPACE = process.env.TALI_SPIRE_NAMESPACE?.trim() || "spire-system";

function timeoutOptions(ms = 4000) {
  return {
    middleware: [
      new PromiseMiddlewareWrapper({
        pre: async (context) => {
          context.setSignal(AbortSignal.timeout(ms));
          return context;
        },
        post: async (context) => context,
      }),
    ],
  };
}

function makeKubeClients(): {
  core: CoreV1Api;
  custom: CustomObjectsApi;
  storage: StorageV1Api;
} | null {
  try {
    const config = new KubeConfig();
    config.loadFromDefault();
    return {
      core: config.makeApiClient(CoreV1Api),
      custom: config.makeApiClient(CustomObjectsApi),
      storage: config.makeApiClient(StorageV1Api),
    };
  } catch {
    return null;
  }
}

function isPodReady(pod: V1Pod): boolean {
  if (pod.status?.phase !== "Running") return false;
  const cond = pod.status?.conditions?.find((c) => c.type === "Ready");
  return cond?.status === "True";
}

function podHasSpiffeCsiMount(pod?: V1Pod): boolean {
  if (!pod?.spec) return false;
  const hasCsiVolume = (pod.spec.volumes ?? []).some(
    (vol) => vol.csi?.driver === "csi.spiffe.io",
  );
  const hasMount = (pod.spec.containers ?? []).some((container) =>
    (container.volumeMounts ?? []).some(
      (mount) =>
        mount.name === "spiffe-workload-api" ||
        mount.mountPath === "/run/spire/sockets",
    ),
  );
  return hasCsiVolume && hasMount;
}

interface RawClusterSpiffeId {
  metadata?: { name?: string };
  spec?: {
    className?: string;
    hint?: string;
    ttl?: string;
    fallback?: boolean;
    spiffeIDTemplate?: string;
    podSelector?: { matchLabels?: Record<string, string> };
  };
  status?: {
    stats?: {
      podsSelected?: number;
      entriesToSet?: number;
      entryFailures?: number;
    };
  };
}

function formatSelector(matchLabels?: Record<string, string>): string {
  if (!matchLabels || Object.keys(matchLabels).length === 0) {
    return "All non-system pods (fallback)";
  }
  return Object.entries(matchLabels)
    .map(([k, v]) => `${k}=${v}`)
    .join(", ");
}

function parseTrustDomainFromConfig(rawConfig?: string): string | null {
  if (!rawConfig) return null;
  const match = rawConfig.match(/trust_domain\s*=\s*"([^"]+)"/);
  return match?.[1]?.trim() || null;
}

interface SpireClusterState {
  enabled: boolean;
  trustDomain: string;
  jwtIssuer: string;
  trustBundlePem: string | null;
  csiDriverRegistered: boolean;
  podInjectorReady: boolean;
  components: WorkloadIdentityComponentStatus[];
  attestationRules: AttestationRuleSnapshot[];
}

async function inspectSpireCluster(
  clients: NonNullable<ReturnType<typeof makeKubeClients>>,
): Promise<SpireClusterState> {
  const opts = timeoutOptions(4000);
  let spirePods: V1Pod[] = [];
  let csiDriverRegistered = false;
  let rules: AttestationRuleSnapshot[] = [];
  let discoveredTrustDomain = process.env.TALI_SPIFFE_TRUST_DOMAIN?.trim() || "";
  let trustBundlePem: string | null = null;

  await Promise.all([
    clients.core
      .listNamespacedPod({ namespace: SPIRE_NAMESPACE }, opts)
      .then((res) => {
        spirePods = res.items ?? [];
      })
      .catch(() => undefined),
    clients.core
      .readNamespacedConfigMap({ name: "spire-server", namespace: SPIRE_NAMESPACE }, opts)
      .then((cm) => {
        const parsed = parseTrustDomainFromConfig(cm.data?.["server.conf"]);
        if (parsed && !discoveredTrustDomain) discoveredTrustDomain = parsed;
      })
      .catch(() => undefined),
    clients.core
      .readNamespacedConfigMap({ name: "spire-bundle", namespace: SPIRE_NAMESPACE }, opts)
      .then((cm) => {
        const pem = cm.data?.["bundle.crt"]?.trim();
        if (pem) {
          trustBundlePem = pem;
          return;
        }
        const rawSpiffe = cm.data?.["bundle.spiffe"]?.trim();
        if (rawSpiffe) {
          try {
            const parsed = JSON.parse(rawSpiffe) as {
              keys?: Array<{ use?: string; x5c?: string[] }>;
            };
            const certs = (parsed.keys ?? [])
              .filter((k) => k.use === "x509-svid" && Array.isArray(k.x5c))
              .flatMap((k) => k.x5c ?? [])
              .map((derB64) => {
                const wrapped = derB64.match(/.{1,64}/g)?.join("\n") ?? derB64;
                return `-----BEGIN CERTIFICATE-----\n${wrapped}\n-----END CERTIFICATE-----`;
              });
            trustBundlePem = certs.length > 0 ? certs.join("\n") : rawSpiffe;
          } catch {
            trustBundlePem = rawSpiffe;
          }
        }
      })
      .catch(() => undefined),
    clients.storage
      .readCSIDriver({ name: "csi.spiffe.io" }, opts)
      .then(() => {
        csiDriverRegistered = true;
      })
      .catch(() => undefined),
    clients.custom
      .listClusterCustomObject(
        {
          group: "spire.spiffe.io",
          version: "v1alpha1",
          plural: "clusterspiffeids",
        },
        opts,
      )
      .then((res) => {
        const items = ((res as { items?: RawClusterSpiffeId[] })?.items ?? []);
        rules = items
          .filter((item) => {
            const name = item.metadata?.name ?? "";
            return !name.endsWith("-oidc-discovery-provider") && !name.endsWith("-test-keys");
          })
          .map((item) => ({
            name: item.metadata?.name ?? "unknown",
            className: item.spec?.className ?? "",
            ...(item.spec?.hint !== undefined ? { hint: item.spec.hint } : {}),
            ttl: item.spec?.ttl || "1h",
            template: item.spec?.spiffeIDTemplate ?? "",
            selectorSummary: formatSelector(item.spec?.podSelector?.matchLabels),
            fallback: Boolean(item.spec?.fallback),
            podsSelected: item.status?.stats?.podsSelected ?? 0,
            entriesToSet: item.status?.stats?.entriesToSet ?? 0,
            entryFailures: item.status?.stats?.entryFailures ?? 0,
          }))
          .sort((a, b) => Number(a.fallback) - Number(b.fallback) || a.name.localeCompare(b.name));
      })
      .catch(() => undefined),
  ]);

  const countComponent = (
    name: string,
    role: string,
    matcher: (pod: V1Pod) => boolean,
  ): WorkloadIdentityComponentStatus => {
    const matching = spirePods.filter(matcher);
    const readyCount = matching.filter(isPodReady).length;
    return {
      name,
      role,
      ready: matching.length > 0 && readyCount === matching.length,
      readyCount,
      totalCount: matching.length,
    };
  };

  const embeddedWebhookReady = isSpiffeWebhookServerActive();
  const standaloneWebhook = countComponent(
    "Sandbox Pod Injector",
    "Mutating webhook for OpenShell & opt-in pods",
    (p) => (p.metadata?.name ?? "").startsWith("tali-spiffe-pod-injector"),
  );
  const webhookComponent: WorkloadIdentityComponentStatus = embeddedWebhookReady
    ? {
        name: "Control Plane Webhook",
        role: "Embedded mutating webhook for OpenShell & opt-in pods",
        ready: true,
        readyCount: 1,
        totalCount: 1,
      }
    : standaloneWebhook;

  const components: WorkloadIdentityComponentStatus[] = [
    countComponent("SPIRE Server", "CA & SVID signing authority", (p) =>
      (p.metadata?.name ?? "").startsWith("spire-server"),
    ),
    countComponent("SPIRE Agent", "Node & kernel PID workload attestation", (p) =>
      (p.metadata?.name ?? "").startsWith("spire-agent"),
    ),
    countComponent("SPIFFE CSI Driver", "Workload API Unix socket delivery", (p) =>
      (p.metadata?.name ?? "").includes("spiffe-csi-driver"),
    ),
    webhookComponent,
  ];

  const serverReady = components[0]?.ready ?? false;
  const agentReady = components[1]?.ready ?? false;
  const podInjectorReady = webhookComponent.ready;
  const enabled = serverReady && agentReady;

  const resolvedTrustDomain = discoveredTrustDomain || "relay.local";
  return {
    enabled,
    trustDomain: resolvedTrustDomain,
    jwtIssuer: `https://oidc-discovery.${resolvedTrustDomain}`,
    trustBundlePem,
    csiDriverRegistered,
    podInjectorReady,
    components,
    attestationRules: rules,
  };
}

function findPodForInstance(
  instance: Agent,
  namespace: string,
  pods: V1Pod[],
): { pod?: V1Pod; runtimeKind: "openshell-sandbox" | "managed-a2a" } {
  const sandboxCandidates = new Set(
    [
      instance.sandboxName ? `${namespace}--${instance.sandboxName}` : "",
      instance.sandboxName ?? "",
      `${namespace}--${instance.id}`,
      instance.id,
    ].filter(Boolean),
  );
  const sandboxPod = pods.find(
    (p) =>
      p.metadata?.labels?.["openshell.ai/boundary-role"] === "workload" &&
      sandboxCandidates.has(p.metadata?.name ?? ""),
  );
  if (sandboxPod) {
    return { pod: sandboxPod, runtimeKind: "openshell-sandbox" };
  }
  const managedPod = pods.find(
    (p) =>
      p.metadata?.labels?.["app.kubernetes.io/component"] === "a2a-agent" &&
      p.metadata?.labels?.["app.kubernetes.io/instance"] === instance.id,
  );
  if (managedPod) {
    return { pod: managedPod, runtimeKind: "managed-a2a" };
  }
  return {
    runtimeKind: instance.sandboxName ? "openshell-sandbox" : "managed-a2a",
  };
}

function buildIdentitySnapshot(
  instance: Agent,
  namespace: string,
  cluster: SpireClusterState,
  pod: V1Pod | undefined,
  runtimeKind: "openshell-sandbox" | "managed-a2a",
  collectedAt: string,
  liveSvid: LiveSvidSnapshot | null = null,
): InstanceWorkloadIdentitySnapshot {
  const podName = pod?.metadata?.name;
  const podUid = pod?.metadata?.uid;
  const podPhase = pod?.status?.phase;
  const socketMounted = podHasSpiffeCsiMount(pod);
  const isOpenShell = runtimeKind === "openshell-sandbox";
  const matchingRule = cluster.attestationRules.find((r) =>
    r.name === (isOpenShell ? "relay-openshell-sandbox-agents" : "relay-managed-a2a-agents"),
  );
  const ttl = matchingRule?.ttl || "1h";

  const expectedPodName =
    podName || (instance.sandboxName ? `${namespace}--${instance.sandboxName}` : `${namespace}--${instance.id}`);
  const computedSpiffeId =
    liveSvid?.spiffeId ||
    (isOpenShell
      ? `spiffe://${cluster.trustDomain}/ns/${namespace}/sandbox/${expectedPodName}`
      : `spiffe://${cluster.trustDomain}/ns/${namespace}/agent/${instance.id}`);

  let status: WorkloadIdentityStatus;
  if (!cluster.enabled) {
    status = "UNAVAILABLE";
  } else if (!pod || podPhase !== "Running") {
    status = "PENDING";
  } else if (liveSvid?.available || socketMounted) {
    status = "ISSUED";
  } else {
    status = "REGISTERED";
  }

  return {
    collectedAt,
    enabled: cluster.enabled,
    trustDomain: cluster.trustDomain,
    instanceId: instance.id,
    instanceName: instance.name,
    runtimeKind,
    status,
    spiffeId: cluster.enabled ? computedSpiffeId : null,
    attestationRule: matchingRule?.name ?? (isOpenShell ? "relay-openshell-sandbox-agents" : "relay-managed-a2a-agents"),
    attestationSelector: podUid ? `k8s:pod-uid:${podUid}` : null,
    ttl,
    ...(podName !== undefined ? { podName } : {}),
    ...(podUid !== undefined ? { podUid } : {}),
    ...(podPhase !== undefined ? { podPhase } : {}),
    socketMounted,
    workloadApiSocket: DEFAULT_WORKLOAD_SOCKET,
    svid: liveSvid,
  };
}

async function probeSandboxLiveSvid(
  sandboxName: string,
  target: OpenShellTarget,
): Promise<LiveSvidSnapshot | null> {
  try {
    const exec = await execOpenShellSandboxCommand(
      sandboxName,
      ["/usr/local/bin/tali-fabric", "spiffe-svid"],
      target,
      { timeoutSeconds: 8 },
    );
    const raw = (exec.stdout || "").trim();
    if (!raw) return null;
    const jsonLine = raw.split("\n").reverse().find((line) => line.trim().startsWith("{"));
    if (!jsonLine) return null;
    const parsed = JSON.parse(jsonLine) as Record<string, unknown>;
    return {
      available: Boolean(parsed.available),
      type: "X.509-SVID",
      ...(typeof parsed.spiffeId === "string" ? { spiffeId: parsed.spiffeId } : {}),
      ...(typeof parsed.hint === "string" ? { hint: parsed.hint } : {}),
      ...(typeof parsed.serialNumber === "string" ? { serialNumber: parsed.serialNumber } : {}),
      ...(typeof parsed.fingerprintSha256 === "string" ? { fingerprintSha256: parsed.fingerprintSha256 } : {}),
      ...(typeof parsed.validAfter === "string" ? { validAfter: parsed.validAfter } : {}),
      ...(typeof parsed.validUntil === "string" ? { validUntil: parsed.validUntil } : {}),
      ...(typeof parsed.caValidUntil === "string" ? { caValidUntil: parsed.caValidUntil } : {}),
      jwtSupported: Boolean(parsed.jwtSupported),
      ...(typeof parsed.jwtAudience === "string" ? { jwtAudience: parsed.jwtAudience } : {}),
      ...(typeof parsed.jwtIssuer === "string" ? { jwtIssuer: parsed.jwtIssuer } : {}),
      ...(typeof parsed.jwtValidUntil === "string" ? { jwtValidUntil: parsed.jwtValidUntil } : {}),
      ...(typeof parsed.error === "string" ? { error: parsed.error } : {}),
    };
  } catch (error) {
    return {
      available: false,
      type: "X.509-SVID",
      jwtSupported: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function collectProjectWorkloadIdentity(
  namespace: string,
  instances: Agent[],
): Promise<ProjectWorkloadIdentitySnapshot> {
  const collectedAt = new Date().toISOString();
  const clients = makeKubeClients();
  if (!clients) {
    const trustDomain = process.env.TALI_SPIFFE_TRUST_DOMAIN?.trim() || "relay.local";
    return {
      collectedAt,
      enabled: false,
      trustDomain,
      jwtIssuer: `https://oidc-discovery.${trustDomain}`,
      trustBundlePem: null,
      spireNamespace: SPIRE_NAMESPACE,
      csiDriverRegistered: false,
      podInjectorReady: false,
      components: [],
      attestationRules: [],
      identities: [],
    };
  }

  const [cluster, pods] = await Promise.all([
    inspectSpireCluster(clients),
    clients.core
      .listNamespacedPod({ namespace }, timeoutOptions(4000))
      .then((res) => res.items ?? [])
      .catch(() => [] as V1Pod[]),
  ]);

  const identities = instances.map((instance) => {
    const { pod, runtimeKind } = findPodForInstance(instance, namespace, pods);
    return buildIdentitySnapshot(instance, namespace, cluster, pod, runtimeKind, collectedAt);
  });

  return {
    collectedAt,
    enabled: cluster.enabled,
    trustDomain: cluster.trustDomain,
    jwtIssuer: cluster.jwtIssuer,
    trustBundlePem: cluster.trustBundlePem,
    spireNamespace: SPIRE_NAMESPACE,
    csiDriverRegistered: cluster.csiDriverRegistered,
    podInjectorReady: cluster.podInjectorReady,
    components: cluster.components,
    attestationRules: cluster.attestationRules,
    identities,
  };
}

export async function collectInstanceWorkloadIdentity(
  instance: Agent,
  namespace: string,
  openShellTarget?: OpenShellTarget,
): Promise<InstanceWorkloadIdentitySnapshot> {
  const collectedAt = new Date().toISOString();
  const clients = makeKubeClients();
  if (!clients) {
    return {
      collectedAt,
      enabled: false,
      trustDomain: process.env.TALI_SPIFFE_TRUST_DOMAIN?.trim() || "relay.local",
      instanceId: instance.id,
      instanceName: instance.name,
      runtimeKind: instance.sandboxName ? "openshell-sandbox" : "managed-a2a",
      status: "UNAVAILABLE",
      spiffeId: null,
      attestationRule: null,
      attestationSelector: null,
      ttl: "1h",
      socketMounted: false,
      workloadApiSocket: DEFAULT_WORKLOAD_SOCKET,
      svid: null,
    };
  }

  const [cluster, pods] = await Promise.all([
    inspectSpireCluster(clients),
    clients.core
      .listNamespacedPod({ namespace }, timeoutOptions(4000))
      .then((res) => res.items ?? [])
      .catch(() => [] as V1Pod[]),
  ]);

  const { pod, runtimeKind } = findPodForInstance(instance, namespace, pods);
  let liveSvid: LiveSvidSnapshot | null = null;
  if (
    cluster.enabled &&
    runtimeKind === "openshell-sandbox" &&
    pod?.status?.phase === "Running" &&
    podHasSpiffeCsiMount(pod) &&
    openShellTarget &&
    instance.sandboxName
  ) {
    liveSvid = await probeSandboxLiveSvid(instance.sandboxName, openShellTarget);
  }

  return buildIdentitySnapshot(
    instance,
    namespace,
    cluster,
    pod,
    runtimeKind,
    collectedAt,
    liveSvid,
  );
}
