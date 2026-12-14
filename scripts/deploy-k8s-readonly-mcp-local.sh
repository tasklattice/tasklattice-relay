#!/usr/bin/env bash
# Deploy a strictly read-only Kubernetes & Disk Diagnostics Streamable-HTTP MCP
# server in the `tali` namespace for local OrbStack SRE Codex Agent triage.
#
# Security guarantees:
# - Dedicated ServiceAccount `sre-readonly-inspector` bound to a ClusterRole
#   with ONLY `get` and `list` verbs (NO delete/create/update/patch/exec,
#   NO secrets access).
# - Every MCP tool is strictly read-only (`readOnlyHint: true`,
#   `destructiveHint: false`) and only issues HTTP GET calls to the K8s API.
set -euo pipefail

KUBECTL_CONTEXT="${KUBECTL_CONTEXT:-orbstack}"
NAMESPACE="${TALI_NAMESPACE:-tali}"
if [[ "$NAMESPACE" != tali ]]; then
  echo "The local inspector is scoped to the tali namespace." >&2
  exit 1
fi

# Only the MCP Pod and the Relay gateway need this token. Never put it in
# the ConfigMap, CLI arguments, or the Agent's prompt.
kube=(kubectl --context "$KUBECTL_CONTEXT" -n "$NAMESPACE")
auth_secret="$("${kube[@]}" get secret k8s-readonly-mcp-auth --ignore-not-found -o name)"
if [[ -z "$auth_secret" ]]; then
  openssl rand -hex 32 | tr -d '\n' | "${kube[@]}" create secret generic k8s-readonly-mcp-auth \
    --from-file=token=/dev/stdin --dry-run=client -o json |
    kubectl label --local -f - app.kubernetes.io/instance=tali-relay -o json |
    "${kube[@]}" create -f -
fi

kubectl --context "$KUBECTL_CONTEXT" apply -f - <<'EOF'
apiVersion: v1
kind: ServiceAccount
metadata:
  name: sre-readonly-inspector
  namespace: tali
  labels:
    app.kubernetes.io/instance: tali-relay
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata:
  name: tali-sre-readonly-inspector
  annotations:
    meta.helm.sh/release-namespace: tali
    meta.helm.sh/release-name: tali-relay
  labels:
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
rules:
  - apiGroups: [""]
    resources:
      - nodes
      - pods
      - events
      - persistentvolumes
      - persistentvolumeclaims
      - namespaces
    verbs: ["list"]
  - apiGroups: [""]
    resources: ["pods", "pods/log"]
    verbs: ["get"]
  - apiGroups: ["apps"]
    resources:
      - deployments
      - statefulsets
      - daemonsets
    verbs: ["list"]
  - apiGroups: ["batch"]
    resources:
      - jobs
    verbs: ["list"]
  - apiGroups: ["storage.k8s.io"]
    resources:
      - storageclasses
      - volumeattachments
    verbs: ["list"]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata:
  name: tali-sre-readonly-inspector
  annotations:
    meta.helm.sh/release-namespace: tali
    meta.helm.sh/release-name: tali-relay
  labels:
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
subjects:
  - kind: ServiceAccount
    name: sre-readonly-inspector
    namespace: tali
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: tali-sre-readonly-inspector
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: k8s-readonly-mcp-script
  namespace: tali
  labels:
    app.kubernetes.io/instance: tali-relay
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
data:
  server.mjs: |
    import http from "node:http";
    import https from "node:https";
    import fs from "node:fs";
    import crypto from "node:crypto";

    const PORT = Number(process.env.PORT || 8080);
    if (!process.env.MCP_TOKEN) throw new Error("Missing MCP credential");
    const bearer = Buffer.from("Bearer " + process.env.MCP_TOKEN);
    const SA_TOKEN_PATH = "/var/run/secrets/kubernetes.io/serviceaccount/token";
    const SA_CA_PATH = "/var/run/secrets/kubernetes.io/serviceaccount/ca.crt";
    const K8S_HOST = process.env.KUBERNETES_SERVICE_HOST || "kubernetes.default.svc";
    const K8S_PORT = Number(process.env.KUBERNETES_SERVICE_PORT_HTTPS || 443);
    const PROTOCOL_VERSION = "2025-03-26";

    function k8sGet(apiPath) {
      return new Promise((resolve, reject) => {
        const token = fs.readFileSync(SA_TOKEN_PATH, "utf8").trim();
        const ca = fs.readFileSync(SA_CA_PATH);
        const req = https.request(
          {
            host: K8S_HOST,
            port: K8S_PORT,
            path: apiPath,
            method: "GET", // Strictly read-only: only HTTP GET is ever issued.
            ca,
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/json",
            },
            timeout: 15_000,
          },
          (res) => {
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () => {
              const body = Buffer.concat(chunks).toString("utf8");
              if (res.statusCode && res.statusCode >= 400) {
                reject(new Error(`Kubernetes API GET ${apiPath} failed (${res.statusCode}): ${body.slice(0, 400)}`));
                return;
              }
              const ct = res.headers["content-type"] || "";
              if (ct.includes("application/json")) {
                try {
                  resolve(JSON.parse(body));
                } catch {
                  resolve(body);
                }
              } else {
                resolve(body);
              }
            });
          },
        );
        req.on("timeout", () => req.destroy(new Error(`Kubernetes API timeout on ${apiPath}`)));
        req.on("error", reject);
        req.end();
      });
    }

    function safeSegment(value, field) {
      if (typeof value !== "string" || !/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/.test(value)) {
        throw new Error(`Invalid ${field}: must be a valid Kubernetes RFC 1123 name.`);
      }
      return encodeURIComponent(value);
    }

    function podHealthSummary(pod) {
      const statuses = [
        ...(pod.status?.initContainerStatuses || []),
        ...(pod.status?.containerStatuses || []),
      ];
      const restarts = statuses.reduce((acc, s) => acc + (s.restartCount || 0), 0);
      const readyCount = (pod.status?.containerStatuses || []).filter((s) => s.ready).length;
      const totalCount = (pod.spec?.containers || []).length;
      const reasons = [];
      for (const s of statuses) {
        if (s.state?.waiting?.reason) reasons.push(`${s.name}:${s.state.waiting.reason}`);
        if (s.state?.terminated?.reason && s.state.terminated.exitCode !== 0) {
          reasons.push(`${s.name}:${s.state.terminated.reason}(exit=${s.state.terminated.exitCode})`);
        }
        if (s.lastState?.terminated?.reason && s.restartCount > 0) {
          reasons.push(`${s.name}:last=${s.lastState.terminated.reason}(exit=${s.lastState.terminated.exitCode})`);
        }
      }
      if (pod.status?.reason) reasons.push(pod.status.reason);
      const pvcs = (pod.spec?.volumes || [])
        .filter((v) => v.persistentVolumeClaim?.claimName)
        .map((v) => v.persistentVolumeClaim.claimName);
      const phase = pod.status?.phase || "Unknown";
      const unhealthy =
        (phase !== "Running" && phase !== "Succeeded") ||
        (phase === "Running" && readyCount < totalCount) ||
        restarts > 0 ||
        reasons.length > 0;
      return {
        namespace: pod.metadata?.namespace,
        name: pod.metadata?.name,
        phase,
        ready: `${readyCount}/${totalCount}`,
        restarts,
        node: pod.spec?.nodeName || null,
        reasons,
        pvcs,
        createdAt: pod.metadata?.creationTimestamp,
        unhealthy,
      };
    }

    const TOOLS = [
      {
        name: "k8s_cluster_overview",
        description:
          "Read-only cluster health overview: node readiness, DiskPressure/MemoryPressure/PIDPressure conditions, ephemeral-storage capacity/allocatable, namespaces, and unhealthy pods.",
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      {
        name: "k8s_inspect_storage",
        description:
          "Read-only disk and storage diagnostics: node DiskPressure & ephemeral-storage capacity, StorageClasses, PersistentVolumes, PersistentVolumeClaims (Bound/Pending/Lost), VolumeAttachments, and storage/disk Warning events.",
        inputSchema: {
          type: "object",
          properties: {
            namespace: { type: "string", description: "Optional namespace to filter PVCs and storage events." },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      {
        name: "k8s_list_pods",
        description:
          "Read-only pod listing with phase, readiness, restarts, waiting/terminated reasons (CrashLoopBackOff, OOMKilled, ImagePullBackOff, Pending, Evicted), node placement, and mounted PVCs.",
        inputSchema: {
          type: "object",
          properties: {
            namespace: { type: "string", description: "Optional namespace filter. Omit for all namespaces." },
            unhealthyOnly: { type: "boolean", description: "When true, return only non-healthy or restarting pods." },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      {
        name: "k8s_describe_pod",
        description:
          "Read-only deep inspection of a single pod: conditions, container states, last termination exit codes, resource requests/limits, mounted volumes/PVCs, and recent Kubernetes events for that pod.",
        inputSchema: {
          type: "object",
          properties: {
            namespace: { type: "string", description: "Pod namespace." },
            name: { type: "string", description: "Pod name." },
          },
          required: ["namespace", "name"],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      {
        name: "k8s_get_pod_logs",
        description:
          "Read-only bounded container log retrieval (max 200 lines). Supports fetching previous crashed container logs.",
        inputSchema: {
          type: "object",
          properties: {
            namespace: { type: "string", description: "Pod namespace." },
            name: { type: "string", description: "Pod name." },
            container: { type: "string", description: "Optional container name (required for multi-container pods)." },
            tailLines: { type: "integer", minimum: 1, maximum: 200, description: "Lines from end (default 80, max 200)." },
            previous: { type: "boolean", description: "When true, read previous terminated container logs." },
          },
          required: ["namespace", "name"],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      {
        name: "k8s_list_events",
        description:
          "Read-only Kubernetes events sorted newest-first, useful for spotting FailedMount, DiskPressure, Evicted, FailedScheduling, OOMKilling, and ImagePullBackOff.",
        inputSchema: {
          type: "object",
          properties: {
            namespace: { type: "string", description: "Optional namespace filter." },
            type: { type: "string", enum: ["Warning", "Normal"], description: "Optional event type filter." },
            involvedName: { type: "string", description: "Optional substring match on involvedObject.name." },
            limit: { type: "integer", minimum: 1, maximum: 100, description: "Max events to return (default 40)." },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
      {
        name: "k8s_list_workloads",
        description:
          "Read-only inventory of Deployments, StatefulSets, DaemonSets, and Jobs with desired vs ready replica counts.",
        inputSchema: {
          type: "object",
          properties: {
            namespace: { type: "string", description: "Optional namespace filter." },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
      },
    ];

    async function callTool(name, args = {}) {
      switch (name) {
        case "k8s_cluster_overview": {
          const [nodesRes, podsRes, nsRes] = await Promise.all([
            k8sGet("/api/v1/nodes"),
            k8sGet("/api/v1/pods"),
            k8sGet("/api/v1/namespaces"),
          ]);
          const nodes = (nodesRes.items || []).map((n) => {
            const conds = {};
            for (const c of n.status?.conditions || []) {
              conds[c.type] = { status: c.status, reason: c.reason, message: c.message };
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
              conditions: conds,
            };
          });
          const pods = (podsRes.items || []).map(podHealthSummary);
          const unhealthyPods = pods.filter((p) => p.unhealthy);
          return {
            readOnlyEnforced: true,
            namespaceCount: (nsRes.items || []).length,
            namespaces: (nsRes.items || []).map((ns) => ns.metadata?.name),
            nodes,
            podSummary: {
              total: pods.length,
              unhealthyCount: unhealthyPods.length,
              unhealthyPods: unhealthyPods.slice(0, 30),
            },
          };
        }

        case "k8s_inspect_storage": {
          const nsPath = args.namespace
            ? `/api/v1/namespaces/${safeSegment(args.namespace, "namespace")}/persistentvolumeclaims`
            : "/api/v1/persistentvolumeclaims";
          const evPath = args.namespace
            ? `/api/v1/namespaces/${safeSegment(args.namespace, "namespace")}/events`
            : "/api/v1/events";
          const [nodesRes, scRes, pvRes, pvcRes, vaRes, evRes] = await Promise.all([
            k8sGet("/api/v1/nodes"),
            k8sGet("/apis/storage.k8s.io/v1/storageclasses").catch(() => ({ items: [] })),
            k8sGet("/api/v1/persistentvolumes").catch(() => ({ items: [] })),
            k8sGet(nsPath).catch(() => ({ items: [] })),
            k8sGet("/apis/storage.k8s.io/v1/volumeattachments").catch(() => ({ items: [] })),
            k8sGet(evPath).catch(() => ({ items: [] })),
          ]);
          const nodeDiskStatus = (nodesRes.items || []).map((n) => {
            const diskPressure = (n.status?.conditions || []).find((c) => c.type === "DiskPressure");
            const pidPressure = (n.status?.conditions || []).find((c) => c.type === "PIDPressure");
            const memPressure = (n.status?.conditions || []).find((c) => c.type === "MemoryPressure");
            return {
              node: n.metadata?.name,
              diskPressure: diskPressure?.status || "Unknown",
              diskPressureMessage: diskPressure?.message || "",
              memoryPressure: memPressure?.status || "Unknown",
              pidPressure: pidPressure?.status || "Unknown",
              ephemeralStorageCapacity: n.status?.capacity?.["ephemeral-storage"],
              ephemeralStorageAllocatable: n.status?.allocatable?.["ephemeral-storage"],
            };
          });
          const storageKeywords = /disk|storage|volume|pvc|mount|attach|evict|ephemeral|inode|space|provision/i;
          const storageEvents = (evRes.items || [])
            .filter((e) => e.type === "Warning" || storageKeywords.test(`${e.reason || ""} ${e.message || ""}`))
            .sort((a, b) => String(b.lastTimestamp || b.eventTime || "").localeCompare(String(a.lastTimestamp || a.eventTime || "")))
            .slice(0, 30)
            .map((e) => ({
              namespace: e.metadata?.namespace,
              type: e.type,
              reason: e.reason,
              involved: `${e.involvedObject?.kind}/${e.involvedObject?.name}`,
              message: e.message,
              count: e.count || 1,
              lastSeen: e.lastTimestamp || e.eventTime || e.metadata?.creationTimestamp,
            }));
          return {
            readOnlyEnforced: true,
            nodeDiskStatus,
            storageClasses: (scRes.items || []).map((sc) => ({
              name: sc.metadata?.name,
              provisioner: sc.provisioner,
              reclaimPolicy: sc.reclaimPolicy,
              volumeBindingMode: sc.volumeBindingMode,
              isDefault: sc.metadata?.annotations?.["storageclass.kubernetes.io/is-default-class"] === "true",
            })),
            persistentVolumeClaims: (pvcRes.items || []).map((pvc) => ({
              namespace: pvc.metadata?.namespace,
              name: pvc.metadata?.name,
              phase: pvc.status?.phase,
              storageClass: pvc.spec?.storageClassName || null,
              requested: pvc.spec?.resources?.requests?.storage || null,
              capacity: pvc.status?.capacity?.storage || null,
              accessModes: pvc.status?.accessModes || pvc.spec?.accessModes || [],
              volumeName: pvc.spec?.volumeName || null,
            })),
            persistentVolumes: (pvRes.items || []).map((pv) => ({
              name: pv.metadata?.name,
              phase: pv.status?.phase,
              capacity: pv.spec?.capacity?.storage || null,
              storageClass: pv.spec?.storageClassName || null,
              reclaimPolicy: pv.spec?.persistentVolumeReclaimPolicy || null,
              claimRef: pv.spec?.claimRef ? `${pv.spec.claimRef.namespace}/${pv.spec.claimRef.name}` : null,
            })),
            volumeAttachmentsCount: (vaRes.items || []).length,
            storageEvents,
          };
        }

        case "k8s_list_pods": {
          const path = args.namespace
            ? `/api/v1/namespaces/${safeSegment(args.namespace, "namespace")}/pods`
            : "/api/v1/pods";
          const res = await k8sGet(path);
          let pods = (res.items || []).map(podHealthSummary);
          if (args.unhealthyOnly) pods = pods.filter((p) => p.unhealthy);
          return { count: pods.length, pods: pods.slice(0, 100) };
        }

        case "k8s_describe_pod": {
          const ns = safeSegment(args.namespace, "namespace");
          const podName = safeSegment(args.name, "name");
          const [pod, evRes] = await Promise.all([
            k8sGet(`/api/v1/namespaces/${ns}/pods/${podName}`),
            k8sGet(`/api/v1/namespaces/${ns}/events`),
          ]);
          const relatedEvents = (evRes.items || [])
            .filter((e) => e.involvedObject?.name === args.name)
            .sort((a, b) => String(b.lastTimestamp || b.eventTime || "").localeCompare(String(a.lastTimestamp || a.eventTime || "")))
            .slice(0, 25)
            .map((e) => ({
              type: e.type,
              reason: e.reason,
              message: e.message,
              count: e.count || 1,
              lastSeen: e.lastTimestamp || e.eventTime || e.metadata?.creationTimestamp,
            }));
          return {
            name: pod.metadata?.name,
            namespace: pod.metadata?.namespace,
            node: pod.spec?.nodeName || null,
            qosClass: pod.status?.qosClass || null,
            phase: pod.status?.phase,
            reason: pod.status?.reason || null,
            message: pod.status?.message || null,
            conditions: pod.status?.conditions || [],
            containers: (pod.spec?.containers || []).map((c) => {
              const st = (pod.status?.containerStatuses || []).find((s) => s.name === c.name);
              return {
                name: c.name,
                image: c.image,
                resources: c.resources || {},
                ready: st?.ready ?? false,
                restartCount: st?.restartCount ?? 0,
                state: st?.state || {},
                lastState: st?.lastState || {},
                volumeMounts: (c.volumeMounts || []).map((m) => ({ name: m.name, mountPath: m.mountPath, readOnly: Boolean(m.readOnly) })),
              };
            }),
            volumes: (pod.spec?.volumes || []).map((v) => ({
              name: v.name,
              pvc: v.persistentVolumeClaim?.claimName || null,
              emptyDir: v.emptyDir ? { sizeLimit: v.emptyDir.sizeLimit || null, medium: v.emptyDir.medium || null } : null,
              hostPath: v.hostPath?.path || null,
              configMap: v.configMap?.name || null,
            })),
            events: relatedEvents,
          };
        }

        case "k8s_get_pod_logs": {
          const ns = safeSegment(args.namespace, "namespace");
          const podName = safeSegment(args.name, "name");
          const tail = Math.min(Math.max(Number(args.tailLines || 80), 1), 200);
          const qs = new URLSearchParams({ tailLines: String(tail), limitBytes: "24000" });
          if (args.container) qs.set("container", String(args.container));
          if (args.previous) qs.set("previous", "true");
          const logs = await k8sGet(`/api/v1/namespaces/${ns}/pods/${podName}/log?${qs.toString()}`);
          return {
            namespace: args.namespace,
            name: args.name,
            container: args.container || null,
            previous: Boolean(args.previous),
            tailLines: tail,
            logs: String(logs).slice(-24_000),
          };
        }

        case "k8s_list_events": {
          const path = args.namespace
            ? `/api/v1/namespaces/${safeSegment(args.namespace, "namespace")}/events`
            : "/api/v1/events";
          const res = await k8sGet(path);
          const limit = Math.min(Math.max(Number(args.limit || 40), 1), 100);
          let items = res.items || [];
          if (args.type) items = items.filter((e) => e.type === args.type);
          if (args.involvedName) {
            const q = String(args.involvedName).toLowerCase();
            items = items.filter((e) => String(e.involvedObject?.name || "").toLowerCase().includes(q));
          }
          items.sort((a, b) => String(b.lastTimestamp || b.eventTime || "").localeCompare(String(a.lastTimestamp || a.eventTime || "")));
          return {
            count: items.length,
            events: items.slice(0, limit).map((e) => ({
              namespace: e.metadata?.namespace,
              type: e.type,
              reason: e.reason,
              involved: `${e.involvedObject?.kind}/${e.involvedObject?.name}`,
              message: e.message,
              count: e.count || 1,
              lastSeen: e.lastTimestamp || e.eventTime || e.metadata?.creationTimestamp,
            })),
          };
        }

        case "k8s_list_workloads": {
          const ns = args.namespace ? `/namespaces/${safeSegment(args.namespace, "namespace")}` : "";
          const [deps, stss, dss, jobs] = await Promise.all([
            k8sGet(`/apis/apps/v1${ns}/deployments`).catch(() => ({ items: [] })),
            k8sGet(`/apis/apps/v1${ns}/statefulsets`).catch(() => ({ items: [] })),
            k8sGet(`/apis/apps/v1${ns}/daemonsets`).catch(() => ({ items: [] })),
            k8sGet(`/apis/batch/v1${ns}/jobs`).catch(() => ({ items: [] })),
          ]);
          return {
            deployments: (deps.items || []).map((d) => ({
              namespace: d.metadata?.namespace,
              name: d.metadata?.name,
              desired: d.spec?.replicas ?? 1,
              ready: d.status?.readyReplicas ?? 0,
              available: d.status?.availableReplicas ?? 0,
            })),
            statefulSets: (stss.items || []).map((s) => ({
              namespace: s.metadata?.namespace,
              name: s.metadata?.name,
              desired: s.spec?.replicas ?? 1,
              ready: s.status?.readyReplicas ?? 0,
            })),
            daemonSets: (dss.items || []).map((d) => ({
              namespace: d.metadata?.namespace,
              name: d.metadata?.name,
              desired: d.status?.desiredNumberScheduled ?? 0,
              ready: d.status?.numberReady ?? 0,
            })),
            jobs: (jobs.items || []).slice(0, 30).map((j) => ({
              namespace: j.metadata?.namespace,
              name: j.metadata?.name,
              succeeded: j.status?.succeeded ?? 0,
              failed: j.status?.failed ?? 0,
              active: j.status?.active ?? 0,
            })),
          };
        }

        default:
          throw new Error(`Unknown or disallowed tool: ${name}. This server is strictly read-only.`);
      }
    }

    function sendJson(res, status, payload, extraHeaders = {}) {
      const body = JSON.stringify(payload);
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
        ...extraHeaders,
      });
      res.end(body);
    }

    const server = http.createServer(async (req, res) => {
      if (req.url === "/healthz" && req.method === "GET") {
        sendJson(res, 200, { ok: true, mode: "read-only" });
        return;
      }
      if (req.url !== "/mcp") {
        sendJson(res, 404, { error: "Not found" });
        return;
      }
      const auth = Buffer.from(req.headers.authorization || "");
      if (auth.length !== bearer.length || !crypto.timingSafeEqual(auth, bearer)) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }
      if (req.method === "DELETE") {
        res.writeHead(204);
        res.end();
        return;
      }
      if (req.method !== "POST") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }

      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      let rpc;
      try {
        rpc = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        sendJson(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON" } });
        return;
      }

      const { id, method, params } = rpc || {};
      if (method === "notifications/initialized" || method === "notifications/cancelled") {
        res.writeHead(202);
        res.end();
        return;
      }
      if (method === "initialize") {
        const sessionId = crypto.randomUUID();
        sendJson(
          res,
          200,
          {
            jsonrpc: "2.0",
            id: id ?? null,
            result: {
              protocolVersion: PROTOCOL_VERSION,
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: "k8s-readonly-mcp", version: "1.0.0" },
            },
          },
          { "mcp-session-id": sessionId },
        );
        return;
      }
      if (method === "tools/list") {
        sendJson(res, 200, { jsonrpc: "2.0", id: id ?? null, result: { tools: TOOLS } });
        return;
      }
      if (method === "tools/call") {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};
        try {
          const output = await callTool(toolName, toolArgs);
          sendJson(res, 200, {
            jsonrpc: "2.0",
            id: id ?? null,
            result: {
              content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
              isError: false,
            },
          });
        } catch (error) {
          sendJson(res, 200, {
            jsonrpc: "2.0",
            id: id ?? null,
            result: {
              content: [{ type: "text", text: `Error: ${error instanceof Error ? error.message : String(error)}` }],
              isError: true,
            },
          });
        }
        return;
      }
      sendJson(res, 200, {
        jsonrpc: "2.0",
        id: id ?? null,
        error: { code: -32601, message: `Unsupported MCP method: ${method}` },
      });
    });

    server.listen(PORT, "0.0.0.0", () => {
      console.log(`k8s-readonly-mcp listening on :${PORT}/mcp (strictly read-only RBAC)`);
    });
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: k8s-readonly-mcp
  namespace: tali
  labels:
    app.kubernetes.io/instance: tali-relay
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
spec:
  replicas: 1
  selector:
    matchLabels:
      app.kubernetes.io/name: k8s-readonly-mcp
  template:
    metadata:
      labels:
        app.kubernetes.io/name: k8s-readonly-mcp
        app.kubernetes.io/part-of: tali-relay
    spec:
      serviceAccountName: sre-readonly-inspector
      automountServiceAccountToken: true
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        runAsGroup: 1000
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: mcp
          image: node:22-bookworm-slim
          imagePullPolicy: IfNotPresent
          command: ["node", "/app/server.mjs"]
          env:
            - name: MCP_TOKEN
              valueFrom:
                secretKeyRef:
                  name: k8s-readonly-mcp-auth
                  key: token
          ports:
            - name: http
              containerPort: 8080
          readinessProbe:
            httpGet:
              path: /healthz
              port: http
            initialDelaySeconds: 2
            periodSeconds: 5
          livenessProbe:
            httpGet:
              path: /healthz
              port: http
            initialDelaySeconds: 5
            periodSeconds: 15
          resources:
            requests:
              cpu: 25m
              memory: 64Mi
            limits:
              cpu: 200m
              memory: 192Mi
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: script
              mountPath: /app
              readOnly: true
      volumes:
        - name: script
          configMap:
            name: k8s-readonly-mcp-script
---
apiVersion: v1
kind: Service
metadata:
  name: k8s-readonly-mcp
  namespace: tali
  labels:
    app.kubernetes.io/instance: tali-relay
    app.kubernetes.io/name: k8s-readonly-mcp
    app.kubernetes.io/part-of: tali-relay
spec:
  selector:
    app.kubernetes.io/name: k8s-readonly-mcp
  ports:
    - name: http
      port: 8080
      targetPort: http
EOF

"${kube[@]}" rollout status deploy/k8s-readonly-mcp --timeout=90s
echo "=== RBAC Read-Only Verification ==="
verify_inspector_permission() {
  local expected="$1" actual
  shift
  actual="$(kubectl --context "$KUBECTL_CONTEXT" auth can-i "$@" \
    --as="system:serviceaccount:${NAMESPACE}:sre-readonly-inspector" -A || true)"
  printf "  can-i %-35s => %s\n" "$*" "$actual"
  [[ "$actual" == "$expected" ]] || { echo "Unexpected inspector access: $*" >&2; exit 1; }
}
verify_inspector_permission yes get pods
verify_inspector_permission yes list nodes
verify_inspector_permission yes list persistentvolumeclaims
verify_inspector_permission yes get pods --subresource=log
verify_inspector_permission no delete pods
verify_inspector_permission no delete persistentvolumeclaims
verify_inspector_permission no delete nodes
verify_inspector_permission no patch deployments
verify_inspector_permission no create pods --subresource=exec
verify_inspector_permission no get secrets
verify_inspector_permission no list secrets
verify_inspector_permission no get configmaps
