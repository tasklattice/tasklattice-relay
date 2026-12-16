import {
  CoreV1Api,
  CustomObjectsApi,
  KubeConfig,
  StorageV1Api,
  type V1ConfigMap,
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

const componentPatterns = {
  server: /(?:^|-)spi(?:re|ffe)-server(?:-|$)/,
  agent: /(?:^|-)spi(?:re|ffe)-agent(?:-|$)/,
  csi: /(?:^|-)spiffe-csi-driver(?:-|$)/,
  injector: /(?:^|-)spiffe-pod-injector(?:-|$)/,
};

function matchesSpireComponent(pod: V1Pod, component: keyof typeof componentPatterns): boolean {
  const labels = pod.metadata?.labels ?? {};
  // Helm hooks share the server's labels and prefix, but are not replicas.
  if (pod.metadata?.annotations?.["helm.sh/hook"] || labels["batch.kubernetes.io/job-name"] || labels["job-name"]
    || pod.metadata?.ownerReferences?.some((owner) => owner.kind === "Job")) return false;

  const pattern = componentPatterns[component];
  const identifiers = [
    labels["app.kubernetes.io/name"], labels["app.kubernetes.io/component"], labels.app,
    ...(pod.spec?.containers ?? []).flatMap((container) => [
      container.name, container.image?.split("/").pop()?.split(/[:@]/)[0],
    ]),
  ];
  if (identifiers.some((value) => value && pattern.test(value))) return true;
  if ((component === "server" || component === "agent")
    && labels["app.kubernetes.io/name"] === component
    && /(?:^|-)spi(?:re|ffe)(?:-|$)/.test(labels["app.kubernetes.io/part-of"] ?? "")) return true;
  return pattern.test(pod.metadata?.name ?? "");
}

function mountedConfigMaps(pods: V1Pod[], maps: V1ConfigMap[]): V1ConfigMap[] {
  const names = new Set<string>();
  for (const pod of pods) {
    for (const volume of pod.spec?.volumes ?? []) {
      if (volume.configMap?.name) names.add(volume.configMap.name);
      for (const source of volume.projected?.sources ?? []) {
        if (source.configMap?.name) names.add(source.configMap.name);
      }
    }
  }
  return maps.filter((map) => map.metadata?.name && names.has(map.metadata.name));
}

function parseTrustDomainFromConfig(rawConfig?: string): string | null {
  // SPIRE accepts both HCL and the JSON emitted by the hardened Helm chart.
  const match = rawConfig?.match(/(?:"trust_domain"\s*:|\btrust_domain\s*=)\s*"([^"]+)"/);
  return match?.[1]?.trim() || null;
}

function parseTrustBundle(data: V1ConfigMap["data"]): string | null {
  const pem = data?.["bundle.crt"]?.trim();
  if (pem) return pem;
  const raw = data?.["bundle.spiffe"]?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { keys?: Array<{ use?: string; x5c?: string[] }> };
    const certs = (parsed.keys ?? [])
      .filter((key) => key.use === "x509-svid" && Array.isArray(key.x5c))
      .flatMap((key) => key.x5c ?? [])
      .map((der) => {
        const wrapped = der.match(/.{1,64}/g)?.join("\n") ?? der;
        return `-----BEGIN CERTIFICATE-----\n${wrapped}\n-----END CERTIFICATE-----`;
      });
    return certs.join("\n") || null;
  } catch {
    return null;
  }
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

export async function inspectSpireCluster(
  clients: NonNullable<ReturnType<typeof makeKubeClients>>,
): Promise<SpireClusterState> {
  const opts = timeoutOptions(4000);
  let spirePods: V1Pod[] = [];
  let csiDriverRegistered = false;
  let rules: AttestationRuleSnapshot[] = [];
  let configMaps: V1ConfigMap[] = [];

  await Promise.all([
    clients.core
      .listNamespacedPod({ namespace: SPIRE_NAMESPACE }, opts)
      .then((res) => {
        spirePods = res.items ?? [];
      })
      .catch(() => undefined),
    clients.core
      .listNamespacedConfigMap({ namespace: SPIRE_NAMESPACE }, opts)
      .then((res) => {
        configMaps = res.items ?? [];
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

  const componentPods = (component: keyof typeof componentPatterns) =>
    spirePods.filter((pod) => matchesSpireComponent(pod, component));
  const servers = componentPods("server");
  const agents = componentPods("agent");
  const countComponent = (
    name: string,
    role: string,
    matching: V1Pod[],
  ): WorkloadIdentityComponentStatus => {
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
    componentPods("injector"),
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
    countComponent("SPIRE Server", "CA & SVID signing authority", servers),
    countComponent("SPIRE Agent", "Node & kernel PID workload attestation", agents),
    countComponent("SPIFFE CSI Driver", "Workload API Unix socket delivery", componentPods("csi")),
    webhookComponent,
  ];

  const serverReady = components[0]?.ready ?? false;
  const agentReady = components[1]?.ready ?? false;
  const podInjectorReady = webhookComponent.ready;
  const enabled = serverReady && agentReady;

  const serverConfig = mountedConfigMaps(servers, configMaps)
    .find((map) => map.data?.["server.conf"]);
  const resolvedTrustDomain = process.env.TALI_SPIFFE_TRUST_DOMAIN?.trim()
    || parseTrustDomainFromConfig(serverConfig?.data?.["server.conf"]) || "relay.local";
  const bundle = mountedConfigMaps(agents, configMaps)
    .find((map) => map.data?.["bundle.crt"] || map.data?.["bundle.spiffe"]);
  const trustBundlePem = parseTrustBundle(bundle?.data);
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
