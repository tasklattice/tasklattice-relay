import { describe, expect, it } from "vitest";
import {
  buildSpiffePodPatches,
  handleSpiffeAdmissionReview,
  SPIFFE_CSI_DRIVER,
  SPIFFE_CSI_VOLUME_NAME,
  SPIFFE_ENDPOINT_SOCKET_VALUE,
  SPIFFE_SOCKET_MOUNT_PATH,
} from "./spiffe-admission-webhook";

describe("spiffe-admission-webhook", () => {
  it("injects CSI volume, socket mount, and env into OpenShell workload pods", () => {
    const patches = buildSpiffePodPatches({
      metadata: {
        name: "tp-demo--ti-123",
        namespace: "tp-demo",
        labels: { "openshell.ai/boundary-role": "workload" },
      },
      spec: {
        volumes: [{ name: "workspace" }],
        containers: [
          {
            name: "agent",
            volumeMounts: [{ name: "workspace", mountPath: "/sandbox" }],
            env: [{ name: "TALI_AGENT_INSTANCE_ID", value: "ti-123" }],
          },
        ],
      },
    });

    expect(patches).toEqual([
      {
        op: "add",
        path: "/spec/volumes/-",
        value: {
          name: SPIFFE_CSI_VOLUME_NAME,
          csi: { driver: SPIFFE_CSI_DRIVER, readOnly: true },
        },
      },
      {
        op: "add",
        path: "/spec/containers/0/volumeMounts/-",
        value: {
          name: SPIFFE_CSI_VOLUME_NAME,
          mountPath: SPIFFE_SOCKET_MOUNT_PATH,
          readOnly: true,
        },
      },
      {
        op: "add",
        path: "/spec/containers/0/env/-",
        value: {
          name: "SPIFFE_ENDPOINT_SOCKET",
          value: SPIFFE_ENDPOINT_SOCKET_VALUE,
        },
      },
    ]);
  });

  it("supports generic tali.io/spiffe-inject opt-in pods across all containers", () => {
    const patches = buildSpiffePodPatches({
      metadata: {
        name: "custom-worker",
        labels: { "tali.io/spiffe-inject": "true" },
      },
      spec: {
        containers: [{ name: "app" }, { name: "sidecar" }],
      },
    });

    expect(patches.map((p) => p.path)).toEqual([
      "/spec/volumes",
      "/spec/containers/0/volumeMounts",
      "/spec/containers/0/env",
      "/spec/containers/1/volumeMounts",
      "/spec/containers/1/env",
    ]);
  });

  it("is idempotent and skips pods without matching labels or already mounted", () => {
    expect(
      buildSpiffePodPatches({
        metadata: { name: "plain-pod", labels: { app: "nginx" } },
        spec: { containers: [{ name: "nginx" }] },
      }),
    ).toEqual([]);

    expect(
      buildSpiffePodPatches({
        metadata: {
          name: "already-patched",
          labels: { "openshell.ai/boundary-role": "workload" },
        },
        spec: {
          volumes: [{ name: SPIFFE_CSI_VOLUME_NAME, csi: { driver: SPIFFE_CSI_DRIVER, readOnly: true } }],
          containers: [
            {
              name: "agent",
              volumeMounts: [{ name: SPIFFE_CSI_VOLUME_NAME, mountPath: SPIFFE_SOCKET_MOUNT_PATH }],
              env: [{ name: "SPIFFE_ENDPOINT_SOCKET", value: SPIFFE_ENDPOINT_SOCKET_VALUE }],
            },
          ],
        },
      }),
    ).toEqual([]);
  });

  it("wraps patches in a valid v1 AdmissionReview JSONPatch response", () => {
    const res = handleSpiffeAdmissionReview({
      request: {
        uid: "req-123",
        object: {
          metadata: { labels: { "tali.io/spiffe-inject": "true" } },
          spec: { containers: [{ name: "worker" }] },
        },
      },
    });
    expect(res.apiVersion).toBe("admission.k8s.io/v1");
    expect(res.kind).toBe("AdmissionReview");
    expect(res.response.uid).toBe("req-123");
    expect(res.response.allowed).toBe(true);
    expect(res.response.patchType).toBe("JSONPatch");
    const decoded = JSON.parse(Buffer.from(res.response.patch!, "base64").toString("utf-8"));
    expect(decoded).toHaveLength(3);
  });
});
