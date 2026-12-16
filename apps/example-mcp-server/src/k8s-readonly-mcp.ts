import crypto from "node:crypto";
import {
  AppsV1Api,
  BatchV1Api,
  CoreV1Api,
  KubeConfig,
  StorageV1Api,
  type CoreV1Event,
  type V1Pod,
} from "@kubernetes/client-node";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import express, { type Request, type Response } from "express";
import { z } from "zod";

export interface K8sReadonlyClients {
  core: CoreV1Api;
  apps: AppsV1Api;
  batch: BatchV1Api;
  storage: StorageV1Api;
}

const READONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
} as const;

const rfc1123NameSchema = z
  .string()
  .regex(/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/, "Must be a valid Kubernetes RFC 1123 name.");

function makeK8sClients(): K8sReadonlyClients {
  const config = new KubeConfig();
  config.loadFromDefault();
  return {
    core: config.makeApiClient(CoreV1Api),
    apps: config.makeApiClient(AppsV1Api),
    batch: config.makeApiClient(BatchV1Api),
    storage: config.makeApiClient(StorageV1Api),
  };
}

function isoTime(value: Date | string | undefined): string | undefined {
  if (!value) return undefined;
  return value instanceof Date ? value.toISOString() : String(value);
}

function eventTimestamp(event: CoreV1Event): string {
  return isoTime(event.lastTimestamp)
    ?? isoTime(event.eventTime)
    ?? isoTime(event.metadata?.creationTimestamp)
    ?? "";
}

function podHealthSummary(pod: V1Pod) {
  const statuses = [
    ...(pod.status?.initContainerStatuses ?? []),
    ...(pod.status?.containerStatuses ?? []),
  ];
  const restarts = statuses.reduce((acc, s) => acc + (s.restartCount ?? 0), 0);
  const readyCount = (pod.status?.containerStatuses ?? []).filter((s) => s.ready).length;
  const totalCount = (pod.spec?.containers ?? []).length;
  const reasons: string[] = [];
  for (const s of statuses) {
    if (s.state?.waiting?.reason) reasons.push(`${s.name}:${s.state.waiting.reason}`);
    if (s.state?.terminated?.reason && s.state.terminated.exitCode !== 0) {
      reasons.push(`${s.name}:${s.state.terminated.reason}(exit=${s.state.terminated.exitCode})`);
    }
    if (s.lastState?.terminated?.reason && (s.restartCount ?? 0) > 0) {
      reasons.push(`${s.name}:last=${s.lastState.terminated.reason}(exit=${s.lastState.terminated.exitCode})`);
    }
  }
  if (pod.status?.reason) reasons.push(pod.status.reason);
  const pvcs = (pod.spec?.volumes ?? [])
    .filter((v) => v.persistentVolumeClaim?.claimName)
    .map((v) => v.persistentVolumeClaim!.claimName);
  const phase = pod.status?.phase ?? "Unknown";
  const unhealthy =
    (phase !== "Running" && phase !== "Succeeded")
    || (phase === "Running" && readyCount < totalCount)
    || restarts > 0
    || reasons.length > 0;
  return {
    namespace: pod.metadata?.namespace,
    name: pod.metadata?.name,
    phase,
    ready: `${readyCount}/${totalCount}`,
    restarts,
    node: pod.spec?.nodeName ?? null,
    reasons,
    pvcs,
    createdAt: isoTime(pod.metadata?.creationTimestamp),
    unhealthy,
  };
}

function jsonToolResult(output: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(output, null, 2) }],
  };
}

export function createK8sReadonlyMcpServer(clients: K8sReadonlyClients): McpServer {
  const server = new McpServer({
    name: "k8s-readonly-mcp",
    version: "1.0.0",
  });

  server.registerTool(
    "k8s_cluster_overview",
    {
      description:
        "Read-only cluster health overview: node readiness, DiskPressure/MemoryPressure/PIDPressure conditions, ephemeral-storage capacity/allocatable, namespaces, and unhealthy pods.",
      inputSchema: {},
      annotations: READONLY_ANNOTATIONS,
    },
    async () => {
      const [nodesRes, podsRes, nsRes] = await Promise.all([
        clients.core.listNode(),
        clients.core.listPodForAllNamespaces(),
        clients.core.listNamespace(),
      ]);
      const nodes = (nodesRes.items ?? []).map((n) => {
        const conditions: Record<string, { status?: string; reason?: string; message?: string }> = {};
        for (const c of n.status?.conditions ?? []) {
          if (c.type) {
            conditions[c.type] = {
              status: c.status,
              ...(c.reason ? { reason: c.reason } : {}),
              ...(c.message ? { message: c.message } : {}),
            };
          }
        }
        return {
          name: n.metadata?.name,
          kubeletVersion: n.status?.nodeInfo?.kubeletVersion,
          osImage: n.status?.nodeInfo?.osImage,
          capacity: {
            cpu: n.status?.capacity?.cpu,
            memory: n.status?.capacity?.memory,
            ephemeralStorage: n.status?.capacity?.["ephemeral-storage"],
            pods: n.status?.capacity?.pods,
          },
          allocatable: {
            cpu: n.status?.allocatable?.cpu,
            memory: n.status?.allocatable?.memory,
            ephemeralStorage: n.status?.allocatable?.["ephemeral-storage"],
            pods: n.status?.allocatable?.pods,
          },
          conditions,
        };
      });
      const pods = (podsRes.items ?? []).map(podHealthSummary);
      const unhealthyPods = pods.filter((p) => p.unhealthy);
      return jsonToolResult({
        readOnlyEnforced: true,
        namespaceCount: (nsRes.items ?? []).length,
        namespaces: (nsRes.items ?? []).map((ns) => ns.metadata?.name),
        nodes,
        podSummary: {
          total: pods.length,
          unhealthyCount: unhealthyPods.length,
          unhealthyPods: unhealthyPods.slice(0, 30),
        },
      });
    },
  );

  server.registerTool(
    "k8s_inspect_storage",
    {
      description:
        "Read-only disk and storage diagnostics: node DiskPressure & ephemeral-storage capacity, StorageClasses, PersistentVolumes, PersistentVolumeClaims (Bound/Pending/Lost), VolumeAttachments, and storage/disk Warning events.",
      inputSchema: {
        namespace: rfc1123NameSchema
          .optional()
          .describe("Optional namespace to filter PVCs and storage events."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ namespace }) => {
      const [nodesRes, scRes, pvRes, pvcRes, vaRes, evRes] = await Promise.all([
        clients.core.listNode(),
        clients.storage.listStorageClass().catch(() => ({ items: [] })),
        clients.core.listPersistentVolume().catch(() => ({ items: [] })),
        (namespace
          ? clients.core.listNamespacedPersistentVolumeClaim({ namespace })
          : clients.core.listPersistentVolumeClaimForAllNamespaces()
        ).catch(() => ({ items: [] })),
        clients.storage.listVolumeAttachment().catch(() => ({ items: [] })),
        (namespace
          ? clients.core.listNamespacedEvent({ namespace })
          : clients.core.listEventForAllNamespaces()
        ).catch(() => ({ items: [] })),
      ]);

      const nodeDiskStatus = (nodesRes.items ?? []).map((n) => {
        const conds = n.status?.conditions ?? [];
        const diskPressure = conds.find((c) => c.type === "DiskPressure");
        const pidPressure = conds.find((c) => c.type === "PIDPressure");
        const memPressure = conds.find((c) => c.type === "MemoryPressure");
        return {
          node: n.metadata?.name,
          diskPressure: diskPressure?.status ?? "Unknown",
          diskPressureMessage: diskPressure?.message ?? "",
          memoryPressure: memPressure?.status ?? "Unknown",
          pidPressure: pidPressure?.status ?? "Unknown",
          ephemeralStorageCapacity: n.status?.capacity?.["ephemeral-storage"],
          ephemeralStorageAllocatable: n.status?.allocatable?.["ephemeral-storage"],
        };
      });

      const storageKeywords =
        /disk|storage|volume|pvc|mount|attach|evict|ephemeral|inode|space|provision/i;
      const storageEvents = (evRes.items ?? [])
        .filter(
          (e) =>
            e.type === "Warning"
            || storageKeywords.test(`${e.reason ?? ""} ${e.message ?? ""}`),
        )
        .sort((a, b) => eventTimestamp(b).localeCompare(eventTimestamp(a)))
        .slice(0, 30)
        .map((e) => ({
          namespace: e.metadata?.namespace,
          type: e.type,
          reason: e.reason,
          involved: `${e.involvedObject?.kind}/${e.involvedObject?.name}`,
          message: e.message,
          count: e.count ?? 1,
          lastSeen: eventTimestamp(e) || undefined,
        }));

      return jsonToolResult({
        readOnlyEnforced: true,
        nodeDiskStatus,
        storageClasses: (scRes.items ?? []).map((sc) => ({
          name: sc.metadata?.name,
          provisioner: sc.provisioner,
          reclaimPolicy: sc.reclaimPolicy,
          volumeBindingMode: sc.volumeBindingMode,
          isDefault:
            sc.metadata?.annotations?.["storageclass.kubernetes.io/is-default-class"] === "true",
        })),
        persistentVolumeClaims: (pvcRes.items ?? []).map((pvc) => ({
          namespace: pvc.metadata?.namespace,
          name: pvc.metadata?.name,
          phase: pvc.status?.phase,
          storageClass: pvc.spec?.storageClassName ?? null,
          requested: pvc.spec?.resources?.requests?.storage ?? null,
          capacity: pvc.status?.capacity?.storage ?? null,
          accessModes: pvc.status?.accessModes ?? pvc.spec?.accessModes ?? [],
          volumeName: pvc.spec?.volumeName ?? null,
        })),
        persistentVolumes: (pvRes.items ?? []).map((pv) => ({
          name: pv.metadata?.name,
          phase: pv.status?.phase,
          capacity: pv.spec?.capacity?.storage ?? null,
          storageClass: pv.spec?.storageClassName ?? null,
          reclaimPolicy: pv.spec?.persistentVolumeReclaimPolicy ?? null,
          claimRef: pv.spec?.claimRef
            ? `${pv.spec.claimRef.namespace}/${pv.spec.claimRef.name}`
            : null,
        })),
        volumeAttachmentsCount: (vaRes.items ?? []).length,
        storageEvents,
      });
    },
  );

  server.registerTool(
    "k8s_list_pods",
    {
      description:
        "Read-only pod listing with phase, readiness, restarts, waiting/terminated reasons (CrashLoopBackOff, OOMKilled, ImagePullBackOff, Pending, Evicted), node placement, and mounted PVCs.",
      inputSchema: {
        namespace: rfc1123NameSchema
          .optional()
          .describe("Optional namespace filter. Omit for all namespaces."),
        unhealthyOnly: z
          .boolean()
          .optional()
          .describe("When true, return only non-healthy or restarting pods."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ namespace, unhealthyOnly }) => {
      const res = namespace
        ? await clients.core.listNamespacedPod({ namespace })
        : await clients.core.listPodForAllNamespaces();
      let pods = (res.items ?? []).map(podHealthSummary);
      if (unhealthyOnly) pods = pods.filter((p) => p.unhealthy);
      return jsonToolResult({ count: pods.length, pods: pods.slice(0, 100) });
    },
  );

  server.registerTool(
    "k8s_describe_pod",
    {
      description:
        "Read-only deep inspection of a single pod: conditions, container states, last termination exit codes, resource requests/limits, mounted volumes/PVCs, and recent Kubernetes events for that pod.",
      inputSchema: {
        namespace: rfc1123NameSchema.describe("Pod namespace."),
        name: rfc1123NameSchema.describe("Pod name."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ namespace, name }) => {
      const [pod, evRes] = await Promise.all([
        clients.core.readNamespacedPod({ namespace, name }),
        clients.core.listNamespacedEvent({ namespace }),
      ]);
      const relatedEvents = (evRes.items ?? [])
        .filter((e) => e.involvedObject?.name === name)
        .sort((a, b) => eventTimestamp(b).localeCompare(eventTimestamp(a)))
        .slice(0, 25)
        .map((e) => ({
          type: e.type,
          reason: e.reason,
          message: e.message,
          count: e.count ?? 1,
          lastSeen: eventTimestamp(e) || undefined,
        }));
      return jsonToolResult({
        name: pod.metadata?.name,
        namespace: pod.metadata?.namespace,
        node: pod.spec?.nodeName ?? null,
        qosClass: pod.status?.qosClass ?? null,
        phase: pod.status?.phase,
        reason: pod.status?.reason ?? null,
        message: pod.status?.message ?? null,
        conditions: pod.status?.conditions ?? [],
        containers: (pod.spec?.containers ?? []).map((c) => {
          const st = (pod.status?.containerStatuses ?? []).find((s) => s.name === c.name);
          return {
            name: c.name,
            image: c.image,
            resources: c.resources ?? {},
            ready: st?.ready ?? false,
            restartCount: st?.restartCount ?? 0,
            state: st?.state ?? {},
            lastState: st?.lastState ?? {},
            volumeMounts: (c.volumeMounts ?? []).map((m) => ({
              name: m.name,
              mountPath: m.mountPath,
              readOnly: Boolean(m.readOnly),
            })),
          };
        }),
        volumes: (pod.spec?.volumes ?? []).map((v) => ({
          name: v.name,
          pvc: v.persistentVolumeClaim?.claimName ?? null,
          emptyDir: v.emptyDir
            ? { sizeLimit: v.emptyDir.sizeLimit ?? null, medium: v.emptyDir.medium ?? null }
            : null,
          hostPath: v.hostPath?.path ?? null,
          configMap: v.configMap?.name ?? null,
        })),
        events: relatedEvents,
      });
    },
  );

  server.registerTool(
    "k8s_get_pod_logs",
    {
      description:
        "Read-only bounded container log retrieval (max 200 lines). Supports fetching previous crashed container logs.",
      inputSchema: {
        namespace: rfc1123NameSchema.describe("Pod namespace."),
        name: rfc1123NameSchema.describe("Pod name."),
        container: z
          .string()
          .min(1)
          .optional()
          .describe("Optional container name (required for multi-container pods)."),
        tailLines: z
          .number()
          .int()
          .min(1)
          .max(200)
          .default(80)
          .describe("Lines from end (default 80, max 200)."),
        previous: z
          .boolean()
          .optional()
          .describe("When true, read previous terminated container logs."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ namespace, name, container, tailLines, previous }) => {
      const logs = await clients.core.readNamespacedPodLog({
        namespace,
        name,
        ...(container ? { container } : {}),
        tailLines,
        limitBytes: 24_000,
        ...(previous ? { previous: true } : {}),
      });
      return jsonToolResult({
        namespace,
        name,
        container: container ?? null,
        previous: Boolean(previous),
        tailLines,
        logs: String(logs).slice(-24_000),
      });
    },
  );

  server.registerTool(
    "k8s_list_events",
    {
      description:
        "Read-only Kubernetes events sorted newest-first, useful for spotting FailedMount, DiskPressure, Evicted, FailedScheduling, OOMKilling, and ImagePullBackOff.",
      inputSchema: {
        namespace: rfc1123NameSchema.optional().describe("Optional namespace filter."),
        type: z.enum(["Warning", "Normal"]).optional().describe("Optional event type filter."),
        involvedName: z
          .string()
          .optional()
          .describe("Optional substring match on involvedObject.name."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(40)
          .describe("Max events to return (default 40)."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ namespace, type, involvedName, limit }) => {
      const res = namespace
        ? await clients.core.listNamespacedEvent({ namespace })
        : await clients.core.listEventForAllNamespaces();
      let items = res.items ?? [];
      if (type) items = items.filter((e) => e.type === type);
      if (involvedName) {
        const q = involvedName.toLowerCase();
        items = items.filter((e) => (e.involvedObject?.name ?? "").toLowerCase().includes(q));
      }
      items.sort((a, b) => eventTimestamp(b).localeCompare(eventTimestamp(a)));
      return jsonToolResult({
        count: items.length,
        events: items.slice(0, limit).map((e) => ({
          namespace: e.metadata?.namespace,
          type: e.type,
          reason: e.reason,
          involved: `${e.involvedObject?.kind}/${e.involvedObject?.name}`,
          message: e.message,
          count: e.count ?? 1,
          lastSeen: eventTimestamp(e) || undefined,
        })),
      });
    },
  );

  server.registerTool(
    "k8s_list_workloads",
    {
      description:
        "Read-only inventory of Deployments, StatefulSets, DaemonSets, and Jobs with desired vs ready replica counts.",
      inputSchema: {
        namespace: rfc1123NameSchema.optional().describe("Optional namespace filter."),
      },
      annotations: READONLY_ANNOTATIONS,
    },
    async ({ namespace }) => {
      const [deps, stss, dss, jobs] = await Promise.all([
        (namespace
          ? clients.apps.listNamespacedDeployment({ namespace })
          : clients.apps.listDeploymentForAllNamespaces()
        ).catch(() => ({ items: [] })),
        (namespace
          ? clients.apps.listNamespacedStatefulSet({ namespace })
          : clients.apps.listStatefulSetForAllNamespaces()
        ).catch(() => ({ items: [] })),
        (namespace
          ? clients.apps.listNamespacedDaemonSet({ namespace })
          : clients.apps.listDaemonSetForAllNamespaces()
        ).catch(() => ({ items: [] })),
        (namespace
          ? clients.batch.listNamespacedJob({ namespace })
          : clients.batch.listJobForAllNamespaces()
        ).catch(() => ({ items: [] })),
      ]);

      return jsonToolResult({
        deployments: (deps.items ?? []).map((d) => ({
          namespace: d.metadata?.namespace,
          name: d.metadata?.name,
          desired: d.spec?.replicas ?? 1,
          ready: d.status?.readyReplicas ?? 0,
          available: d.status?.availableReplicas ?? 0,
        })),
        statefulSets: (stss.items ?? []).map((s) => ({
          namespace: s.metadata?.namespace,
          name: s.metadata?.name,
          desired: s.spec?.replicas ?? 1,
          ready: s.status?.readyReplicas ?? 0,
        })),
        daemonSets: (dss.items ?? []).map((d) => ({
          namespace: d.metadata?.namespace,
          name: d.metadata?.name,
          desired: d.status?.desiredNumberScheduled ?? 0,
          ready: d.status?.numberReady ?? 0,
        })),
        jobs: (jobs.items ?? []).slice(0, 30).map((j) => ({
          namespace: j.metadata?.namespace,
          name: j.metadata?.name,
          succeeded: j.status?.succeeded ?? 0,
          failed: j.status?.failed ?? 0,
          active: j.status?.active ?? 0,
        })),
      });
    },
  );

  return server;
}

export function startK8sReadonlyMcpServer(): void {
  const host = process.env.HOST?.trim() || "0.0.0.0";
  const port = Number(process.env.PORT || 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`Invalid PORT: ${process.env.PORT ?? ""}`);
  }
  const token = process.env.MCP_TOKEN;
  if (!token) {
    throw new Error("Missing MCP_TOKEN credential for k8s-readonly-mcp.");
  }
  const bearer = Buffer.from(`Bearer ${token}`);
  const clients = makeK8sClients();

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "256kb" }));

  app.get("/healthz", (_req: Request, res: Response) => {
    res.status(200).json({ ok: true, mode: "read-only" });
  });

  app.use("/mcp", (req, res, next) => {
    const auth = Buffer.from(req.headers.authorization ?? "");
    if (auth.length !== bearer.length || !crypto.timingSafeEqual(auth, bearer)) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    next();
  });

  app.post("/mcp", async (req: Request, res: Response) => {
    const server = createK8sReadonlyMcpServer(clients);
    const transport = new StreamableHTTPServerTransport();
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("Failed to handle k8s-readonly-mcp request.", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    } finally {
      await transport.close();
      await server.close();
    }
  });

  app.delete("/mcp", (_req: Request, res: Response) => {
    res.status(204).end();
  });

  app.all("/mcp", (_req: Request, res: Response) => {
    res.status(405).json({ error: "Method not allowed" });
  });

  const httpServer = app.listen(port, host, () => {
    console.log(`k8s-readonly-mcp listening on http://${host}:${port}/mcp (strictly read-only RBAC)`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; shutting down k8s-readonly-mcp.`);
    httpServer.close();
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}
