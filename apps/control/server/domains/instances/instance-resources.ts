import { CoreV1Api, KubeConfig, type V1Pod } from "@kubernetes/client-node";
import { PromiseMiddlewareWrapper } from "@kubernetes/client-node/dist/gen/middleware.js";
import type { Instance as Agent } from "@tali/contracts";
import { execOpenShellSandboxCommand, type OpenShellTarget } from "@tali/runner";

export interface InstanceResourcesSnapshot {
  collectedAt: string;
  runtime: {
    type: string;
    sandboxName: string;
    namespace: string;
    podPhase?: string;
    podIP?: string;
    nodeName?: string;
    restartCount?: number;
    startedAt?: string;
  };
  cpu: {
    usedMillicores: number | null;
    requestMillicores: number | null;
    limitMillicores: number | null;
    usagePercent: number | null;
  };
  memory: {
    usedBytes: number | null;
    requestBytes: number | null;
    limitBytes: number | null;
    usagePercent: number | null;
  };
  storage: {
    attached: boolean;
    isCodingAgent: boolean;
    claimName?: string;
    mountPath?: string;
    storageClass?: string;
    accessMode?: string;
    phase?: string;
    usedBytes: number | null;
    capacityBytes: number | null;
    usagePercent: number | null;
  };
}

const CODING_PLATFORMS = new Set(["codex", "claude"]);
const DEFAULT_WORKSPACE_PVC_BYTES = 1024 * 1024 * 1024; // 1 GiB

export function parseCpuToMillicores(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith("m")) {
    const value = Number(trimmed.slice(0, -1));
    return Number.isFinite(value) ? Math.round(value) : null;
  }
  if (trimmed.endsWith("n")) {
    const value = Number(trimmed.slice(0, -1));
    return Number.isFinite(value) ? Math.round(value / 1_000_000) : null;
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? Math.round(value * 1000) : null;
}

export function parseQuantityToBytes(raw?: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]*)$/);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const unit = match[2] ?? "";
  const multipliers: Record<string, number> = {
    "": 1,
    Ki: 1024,
    Mi: 1024 ** 2,
    Gi: 1024 ** 3,
    Ti: 1024 ** 4,
    K: 1000,
    M: 1000 ** 2,
    G: 1000 ** 3,
    T: 1000 ** 4,
  };
  const factor = multipliers[unit];
  return factor ? Math.round(value * factor) : null;
}

function percent(used: number | null, total: number | null): number | null {
  if (used === null || total === null || total <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((used / total) * 1000) / 10));
}

async function readPodAndPvc(namespace: string, podNames: string[]): Promise<{
  pod?: V1Pod;
  pvcCapacityBytes?: number | null;
  pvcStorageClass?: string;
  pvcAccessMode?: string;
  pvcPhase?: string;
}> {
  try {
    const config = new KubeConfig();
    config.loadFromDefault();
    const core = config.makeApiClient(CoreV1Api);
    const options = {
      middleware: [
        new PromiseMiddlewareWrapper({
          pre: async (context) => {
            context.setSignal(AbortSignal.timeout(4000));
            return context;
          },
          post: async (context) => context,
        }),
      ],
    };
    let pod: V1Pod | undefined;
    for (const candidate of [...new Set(podNames.filter(Boolean))]) {
      try {
        pod = await core.readNamespacedPod({ name: candidate, namespace }, options);
        break;
      } catch {
        // Try next candidate name
      }
    }
    if (!pod) return {};
    const pvcVol = pod.spec?.volumes?.find((v) => v.persistentVolumeClaim?.claimName);
    const claimName = pvcVol?.persistentVolumeClaim?.claimName;
    let pvcCapacityBytes: number | null | undefined;
    let pvcStorageClass: string | undefined;
    let pvcAccessMode: string | undefined;
    let pvcPhase: string | undefined;
    if (claimName) {
      try {
        const pvc = await core.readNamespacedPersistentVolumeClaim(
          { name: claimName, namespace },
          options,
        );
        pvcCapacityBytes = parseQuantityToBytes(
          pvc.status?.capacity?.storage ?? pvc.spec?.resources?.requests?.storage,
        );
        pvcStorageClass = pvc.spec?.storageClassName;
        pvcAccessMode = pvc.spec?.accessModes?.[0];
        pvcPhase = pvc.status?.phase;
      } catch {
        // Control ClusterRole may not include PVC read; fall back gracefully.
      }
    }
    return {
      pod,
      ...(pvcCapacityBytes !== undefined ? { pvcCapacityBytes } : {}),
      ...(pvcStorageClass !== undefined ? { pvcStorageClass } : {}),
      ...(pvcAccessMode !== undefined ? { pvcAccessMode } : {}),
      ...(pvcPhase !== undefined ? { pvcPhase } : {}),
    };
  } catch {
    return {};
  }
}

interface SandboxUsageSample {
  cpuUsedMillicores: number | null;
  memoryUsedBytes: number | null;
  workspaceUsedBytes: number | null;
}

async function sampleSandboxUsage(
  sandboxName: string,
  target: OpenShellTarget,
  mountPath: string,
): Promise<SandboxUsageSample | null> {
  // Use /proc + du so it works inside OpenShell's Landlock sandbox without cgroupfs read access.
  const probeScript = [
    'rss_kb=$(awk \'/^VmRSS:/{s+=$2} END{print s+0}\' /proc/[0-9]*/status 2>/dev/null || echo -1)',
    'c1=$(awk \'{s+=$14+$15} END{print s+0}\' /proc/[0-9]*/stat 2>/dev/null || echo -1)',
    'sleep 0.2',
    'c2=$(awk \'{s+=$14+$15} END{print s+0}\' /proc/[0-9]*/stat 2>/dev/null || echo -1)',
    'hz=$(getconf CLK_TCK 2>/dev/null || echo 100)',
    `du_bytes=$(du -sb "${mountPath}" 2>/dev/null | awk '{print $1}' || echo -1)`,
    'printf "%s|%s|%s|%s|%s\\n" "$rss_kb" "$c1" "$c2" "$hz" "$du_bytes"',
  ].join("; ");

  try {
    const result = await execOpenShellSandboxCommand(
      sandboxName,
      ["sh", "-c", probeScript],
      target,
    );
    if (result.exitCode !== 0) return null;
    const line = result.stdout.trim().split("\n").at(-1) ?? "";
    const parts = line.split("|");
    if (parts.length < 5) return null;

    const rssKb = Number(parts[0]);
    const memoryUsedBytes = Number.isFinite(rssKb) && rssKb >= 0 ? rssKb * 1024 : null;

    const c1 = Number(parts[1]);
    const c2 = Number(parts[2]);
    const hz = Number(parts[3]) || 100;
    let cpuUsedMillicores: number | null = null;
    if (Number.isFinite(c1) && Number.isFinite(c2) && c1 >= 0 && c2 >= c1 && hz > 0) {
      // Delta ticks over 0.2s -> 1 core = 1000m
      const cpuSeconds = (c2 - c1) / hz;
      cpuUsedMillicores = Math.round((cpuSeconds / 0.2) * 1000);
    }

    const duRaw = Number(parts[4]);
    const workspaceUsedBytes = Number.isFinite(duRaw) && duRaw >= 0 ? duRaw : null;

    return {
      cpuUsedMillicores,
      memoryUsedBytes,
      workspaceUsedBytes,
    };
  } catch {
    return null;
  }
}

export async function collectInstanceResources(
  agent: Agent,
  namespace: string,
  runtimeTarget?: OpenShellTarget,
): Promise<InstanceResourcesSnapshot> {
  const isCodingAgent = CODING_PLATFORMS.has(agent.agentPlatform);

  const k8s = await readPodAndPvc(namespace, [
    ...("podName" in agent && typeof agent.podName === "string" ? [agent.podName] : []),
    `${namespace}--${agent.sandboxName}`,
    agent.sandboxName,
  ]);
  const pod = k8s.pod;
  const container =
    pod?.spec?.containers?.find((c) => c.name === "agent") ?? pod?.spec?.containers?.[0];
  const containerStatus =
    pod?.status?.containerStatuses?.find((c) => c.name === container?.name) ??
    pod?.status?.containerStatuses?.[0];

  const pvcVolume = pod?.spec?.volumes?.find((v) => v.persistentVolumeClaim?.claimName);
  const claimName = pvcVolume?.persistentVolumeClaim?.claimName;
  const mountPath =
    (pvcVolume
      ? container?.volumeMounts?.find((m) => m.name === pvcVolume.name)?.mountPath
      : undefined) ?? "/sandbox";

  const usage =
    agent.status === "READY" && runtimeTarget
      ? await sampleSandboxUsage(agent.sandboxName, runtimeTarget, mountPath)
      : null;

  const cpuRequestMillicores = parseCpuToMillicores(container?.resources?.requests?.cpu);
  const cpuLimitMillicores = parseCpuToMillicores(container?.resources?.limits?.cpu);
  const cpuUsedMillicores = usage?.cpuUsedMillicores ?? null;

  const memoryRequestBytes = parseQuantityToBytes(container?.resources?.requests?.memory);
  const memoryLimitBytes = parseQuantityToBytes(container?.resources?.limits?.memory);
  const memoryUsedBytes = usage?.memoryUsedBytes ?? null;

  const attached = Boolean(claimName);
  const capacityBytes = attached
    ? (k8s.pvcCapacityBytes ?? DEFAULT_WORKSPACE_PVC_BYTES)
    : null;
  const usedBytes = attached ? (usage?.workspaceUsedBytes ?? null) : null;

  return {
    collectedAt: new Date().toISOString(),
    runtime: {
      type: "OpenShell",
      sandboxName: agent.sandboxName,
      namespace,
      ...(pod?.status?.phase ? { podPhase: pod.status.phase } : {}),
      ...(pod?.status?.podIP ? { podIP: pod.status.podIP } : {}),
      ...(pod?.spec?.nodeName ? { nodeName: pod.spec.nodeName } : {}),
      ...(typeof containerStatus?.restartCount === "number"
        ? { restartCount: containerStatus.restartCount }
        : {}),
      ...(pod?.status?.startTime
        ? { startedAt: new Date(pod.status.startTime).toISOString() }
        : {}),
    },
    cpu: {
      usedMillicores: cpuUsedMillicores,
      requestMillicores: cpuRequestMillicores,
      limitMillicores: cpuLimitMillicores,
      usagePercent: percent(cpuUsedMillicores, cpuLimitMillicores),
    },
    memory: {
      usedBytes: memoryUsedBytes,
      requestBytes: memoryRequestBytes,
      limitBytes: memoryLimitBytes,
      usagePercent: percent(memoryUsedBytes, memoryLimitBytes),
    },
    storage: {
      attached,
      isCodingAgent,
      ...(claimName ? { claimName } : {}),
      ...(attached ? { mountPath } : {}),
      ...(k8s.pvcStorageClass ? { storageClass: k8s.pvcStorageClass } : {}),
      ...(k8s.pvcAccessMode ? { accessMode: k8s.pvcAccessMode } : {}),
      ...(k8s.pvcPhase ? { phase: k8s.pvcPhase } : attached ? { phase: "Bound" } : {}),
      usedBytes,
      capacityBytes,
      usagePercent: percent(usedBytes, capacityBytes),
    },
  };
}
