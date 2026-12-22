import { existsSync, readFileSync } from "node:fs";
import https, { type Server } from "node:https";
import { createStructuredLogger, serializeError } from "../../infra/observability/structured-logger";

const logger = createStructuredLogger("control");

export const SPIFFE_CSI_VOLUME_NAME = "spiffe-workload-api";
export const SPIFFE_CSI_DRIVER = "csi.spiffe.io";
export const SPIFFE_SOCKET_MOUNT_PATH = "/run/spire/sockets";
export const SPIFFE_ENDPOINT_SOCKET_VALUE = "unix:///run/spire/sockets/spire-agent.sock";

export interface JsonPatchOperation {
  op: "add" | "replace" | "remove";
  path: string;
  value?: unknown;
}

interface K8sVolume {
  name?: string;
  csi?: { driver?: string; readOnly?: boolean };
}

interface K8sVolumeMount {
  name?: string;
  mountPath?: string;
  readOnly?: boolean;
}

interface K8sEnvVar {
  name?: string;
  value?: string;
}

interface K8sContainer {
  name?: string;
  volumeMounts?: K8sVolumeMount[];
  env?: K8sEnvVar[];
}

export interface K8sPodAdmissionObject {
  metadata?: {
    name?: string;
    generateName?: string;
    namespace?: string;
    labels?: Record<string, string>;
  };
  spec?: {
    volumes?: K8sVolume[];
    containers?: K8sContainer[];
  };
}

export interface K8sAdmissionReviewRequest {
  apiVersion?: string;
  kind?: string;
  request?: {
    uid?: string;
    namespace?: string;
    object?: K8sPodAdmissionObject;
  };
}

export interface K8sAdmissionReviewResponse {
  apiVersion: "admission.k8s.io/v1";
  kind: "AdmissionReview";
  response: {
    uid: string;
    allowed: true;
    patchType?: "JSONPatch";
    patch?: string;
  };
}

export function shouldInjectSpiffeIntoPod(pod?: K8sPodAdmissionObject): boolean {
  const labels = pod?.metadata?.labels ?? {};
  return (
    labels["openshell.ai/boundary-role"] === "workload" ||
    labels["tali.io/spiffe-inject"] === "true"
  );
}

export function buildSpiffePodPatches(pod?: K8sPodAdmissionObject): JsonPatchOperation[] {
  if (!pod || !shouldInjectSpiffeIntoPod(pod)) {
    return [];
  }

  const patches: JsonPatchOperation[] = [];
  const spec = pod.spec ?? {};
  const volumes = Array.isArray(spec.volumes) ? spec.volumes : [];
  const hasCsiVolume = volumes.some(
    (vol) => vol?.name === SPIFFE_CSI_VOLUME_NAME || vol?.csi?.driver === SPIFFE_CSI_DRIVER,
  );

  if (!hasCsiVolume) {
    const volumeValue = {
      name: SPIFFE_CSI_VOLUME_NAME,
      csi: {
        driver: SPIFFE_CSI_DRIVER,
        readOnly: true,
      },
    };
    patches.push(
      Array.isArray(spec.volumes)
        ? { op: "add", path: "/spec/volumes/-", value: volumeValue }
        : { op: "add", path: "/spec/volumes", value: [volumeValue] },
    );
  }

  const containers = Array.isArray(spec.containers) ? spec.containers : [];
  if (containers.length === 0) return patches;

  const isOpenShell = pod.metadata?.labels?.["openshell.ai/boundary-role"] === "workload";
  const targetIndices = isOpenShell
    ? [Math.max(0, containers.findIndex((c) => c?.name === "agent"))]
    : containers.map((_, index) => index);

  for (const idx of targetIndices) {
    const container = containers[idx];
    if (!container) continue;

    const mounts = Array.isArray(container.volumeMounts) ? container.volumeMounts : [];
    const hasMount = mounts.some(
      (mount) =>
        mount?.name === SPIFFE_CSI_VOLUME_NAME ||
        mount?.mountPath === SPIFFE_SOCKET_MOUNT_PATH,
    );
    if (!hasMount) {
      const mountValue = {
        name: SPIFFE_CSI_VOLUME_NAME,
        mountPath: SPIFFE_SOCKET_MOUNT_PATH,
        readOnly: true,
      };
      patches.push(
        Array.isArray(container.volumeMounts)
          ? { op: "add", path: `/spec/containers/${idx}/volumeMounts/-`, value: mountValue }
          : { op: "add", path: `/spec/containers/${idx}/volumeMounts`, value: [mountValue] },
      );
    }

    const env = Array.isArray(container.env) ? container.env : [];
    const hasEnv = env.some((entry) => entry?.name === "SPIFFE_ENDPOINT_SOCKET");
    if (!hasEnv) {
      const envValue = {
        name: "SPIFFE_ENDPOINT_SOCKET",
        value: SPIFFE_ENDPOINT_SOCKET_VALUE,
      };
      patches.push(
        Array.isArray(container.env)
          ? { op: "add", path: `/spec/containers/${idx}/env/-`, value: envValue }
          : { op: "add", path: `/spec/containers/${idx}/env`, value: [envValue] },
      );
    }
  }

  return patches;
}

export function handleSpiffeAdmissionReview(
  review: K8sAdmissionReviewRequest,
): K8sAdmissionReviewResponse {
  const uid = review?.request?.uid ?? "";
  try {
    const pod = review?.request?.object;
    const patches = buildSpiffePodPatches(pod);
    const response: K8sAdmissionReviewResponse["response"] = {
      uid,
      allowed: true,
    };
    if (patches.length > 0) {
      response.patchType = "JSONPatch";
      response.patch = Buffer.from(JSON.stringify(patches)).toString("base64");
    }
    return {
      apiVersion: "admission.k8s.io/v1",
      kind: "AdmissionReview",
      response,
    };
  } catch (error) {
    logger.log("error", "spiffe.webhook.mutate_failed", serializeError(error));
    return {
      apiVersion: "admission.k8s.io/v1",
      kind: "AdmissionReview",
      response: { uid, allowed: true },
    };
  }
}

let activeWebhookServer: Server | null = null;

export function isSpiffeWebhookServerActive(): boolean {
  return activeWebhookServer !== null && activeWebhookServer.listening;
}

export function startSpiffeAdmissionWebhookServer(): Server | null {
  if (activeWebhookServer) return activeWebhookServer;

  const certPath =
    process.env.TALI_SPIFFE_WEBHOOK_TLS_CERT?.trim() ||
    "/var/run/tali-spiffe-webhook-tls/tls.crt";
  const keyPath =
    process.env.TALI_SPIFFE_WEBHOOK_TLS_KEY?.trim() ||
    "/var/run/tali-spiffe-webhook-tls/tls.key";
  const port = Number(process.env.TALI_SPIFFE_WEBHOOK_PORT || "9443");

  if (!existsSync(certPath) || !existsSync(keyPath)) {
    return null;
  }

  try {
    const server = https.createServer(
      {
        cert: readFileSync(certPath),
        key: readFileSync(keyPath),
      },
      (req, res) => {
        const pathname = new URL(req.url || "/", "https://localhost").pathname;
        if (pathname === "/healthz" && req.method === "GET") {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end("ok");
          return;
        }
        if (pathname !== "/mutate" || req.method !== "POST") {
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("not found");
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        const maxBytes = 1024 * 1024;
        req.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes <= maxBytes) chunks.push(chunk);
        });
        req.on("end", () => {
          let review: K8sAdmissionReviewRequest = {};
          try {
            if (bytes > maxBytes) {
              throw new Error("AdmissionReview payload exceeds 1 MiB limit.");
            }
            review = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as K8sAdmissionReviewRequest;
          } catch (error) {
            logger.log("error", "spiffe.webhook.parse_failed", serializeError(error));
          }
          const pod = review?.request?.object;
          const result = handleSpiffeAdmissionReview(review);
          logger.log("info", "spiffe.webhook.mutated", {
            namespace: review?.request?.namespace ?? pod?.metadata?.namespace ?? "",
            pod: pod?.metadata?.name ?? pod?.metadata?.generateName ?? "",
            patched: Boolean(result.response.patch),
          });
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result));
        });
      },
    );

    server.listen(port, "0.0.0.0", () => {
      logger.log("info", "spiffe.webhook.listening", { port, certPath });
    });
    server.on("error", (error) => {
      logger.log("error", "spiffe.webhook.server_error", serializeError(error));
    });
    activeWebhookServer = server;
    return server;
  } catch (error) {
    logger.log("error", "spiffe.webhook.start_failed", serializeError(error));
    return null;
  }
}

export function stopSpiffeAdmissionWebhookServer(): void {
  if (!activeWebhookServer) return;
  const server = activeWebhookServer;
  activeWebhookServer = null;
  server.close();
}
