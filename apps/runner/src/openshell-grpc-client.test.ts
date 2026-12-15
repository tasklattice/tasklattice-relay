import net from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeOpenShellGrpcSessions,
  DELETION_OUTCOME,
  encodeBytesField,
  encodeStringField,
  encodeVarintField,
  GRPC_STATUS,
  grpcDeleteProvider,
  grpcDeleteSandbox,
  grpcDeleteService,
  grpcGetSandbox,
  grpcHealth,
  grpcListSandboxes,
  grpcListServices,
  OpenShellGrpcError,
  setOpenShellGrpcTransportForTests,
} from "./openshell-grpc-client.js";

function buildSandboxBytes(name: string, phaseCode: number, id = "sb-1"): Buffer {
  const meta = Buffer.concat([encodeStringField(1, id), encodeStringField(2, name)]);
  const condition = Buffer.concat([
    encodeStringField(1, "Ready"),
    encodeStringField(2, "True"),
    encodeStringField(3, "DependenciesReady"),
    encodeStringField(4, "Supervisor connected"),
  ]);
  const status = Buffer.concat([
    encodeBytesField(5, condition),
    encodeVarintField(6, phaseCode),
  ]);
  return Buffer.concat([encodeBytesField(1, meta), encodeBytesField(3, status)]);
}

afterEach(() => {
  setOpenShellGrpcTransportForTests();
  closeOpenShellGrpcSessions();
});

describe("OpenShell HTTP/2 gRPC client", () => {
  it("decodes Health, GetSandbox, and paginated ListSandboxes responses", async () => {
    const calls: string[] = [];
    setOpenShellGrpcTransportForTests(async (_endpoint, methodPath) => {
      calls.push(methodPath);
      if (methodPath.endsWith("/Health")) {
        return {
          status: GRPC_STATUS.OK,
          message: "",
          payload: Buffer.concat([encodeVarintField(1, 1), encodeStringField(2, "0.1.11")]),
        };
      }
      if (methodPath.endsWith("/GetSandbox")) {
        return {
          status: GRPC_STATUS.OK,
          message: "",
          payload: encodeBytesField(1, buildSandboxBytes("ti-alpha", 2)),
        };
      }
      if (methodPath.endsWith("/ListSandboxes")) {
        return {
          status: GRPC_STATUS.OK,
          message: "",
          payload: Buffer.concat([
            encodeBytesField(1, buildSandboxBytes("ti-alpha", 2, "id-1")),
            encodeBytesField(1, buildSandboxBytes("ti-beta", 7, "id-2")),
          ]),
        };
      }
      throw new Error(`Unexpected RPC ${methodPath}`);
    });

    await expect(grpcHealth("http://openshell.local:8080")).resolves.toEqual({
      status: 1,
      version: "0.1.11",
    });
    await expect(
      grpcGetSandbox("http://openshell.local:8080", "tp-test", "ti-alpha"),
    ).resolves.toEqual({
      id: "sb-1",
      name: "ti-alpha",
      phase: "Ready",
      conditions: [
        {
          type: "Ready",
          status: "True",
          reason: "DependenciesReady",
          message: "Supervisor connected",
        },
      ],
    });
    await expect(
      grpcListSandboxes("http://openshell.local:8080", "tp-test"),
    ).resolves.toMatchObject([
      { id: "id-1", name: "ti-alpha", phase: "Ready" },
      { id: "id-2", name: "ti-beta", phase: "Stopped" },
    ]);
    expect(calls).toEqual([
      "/openshell.v1.OpenShell/Health",
      "/openshell.v1.OpenShell/GetSandbox",
      "/openshell.v1.OpenShell/ListSandboxes",
    ]);
  });

  it("maps gRPC NOT_FOUND to undefined on get and ALREADY_ABSENT on idempotent deletes", async () => {
    setOpenShellGrpcTransportForTests(async () => ({
      status: GRPC_STATUS.NOT_FOUND,
      message: "sandbox not found",
      payload: Buffer.alloc(0),
    }));

    await expect(
      grpcGetSandbox("http://openshell.local:8080", "tp-test", "missing"),
    ).resolves.toBeUndefined();
    await expect(
      grpcListSandboxes("http://openshell.local:8080", "tp-test"),
    ).resolves.toEqual([]);
    await expect(
      grpcDeleteSandbox("http://openshell.local:8080", "tp-test", "missing", true),
    ).resolves.toBe(DELETION_OUTCOME.ALREADY_ABSENT);
    await expect(
      grpcDeleteProvider("http://openshell.local:8080", "tp-test", "missing-prov", true),
    ).resolves.toBe(DELETION_OUTCOME.ALREADY_ABSENT);
    await expect(
      grpcDeleteService("http://openshell.local:8080", "tp-test", "missing", "webui", true),
    ).resolves.toBe(DELETION_OUTCOME.ALREADY_ABSENT);
  });

  it("propagates non-NOT_FOUND gRPC errors with typed status codes", async () => {
    const transport = vi.fn(async () => ({
      status: GRPC_STATUS.FAILED_PRECONDITION,
      message: "provider is still attached to sandbox",
      payload: Buffer.alloc(0),
    }));
    setOpenShellGrpcTransportForTests(transport);

    await expect(
      grpcDeleteProvider("http://openshell.local:8080", "tp-test", "prov-1", true),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof OpenShellGrpcError
        && err.code === GRPC_STATUS.FAILED_PRECONDITION,
    );
  });

  it("decodes ListServices endpoints", async () => {
    const endpointMsg = Buffer.concat([
      encodeStringField(3, "ti-alpha"),
      encodeStringField(4, "webui"),
      encodeVarintField(5, 18789),
    ]);
    const item = Buffer.concat([
      encodeBytesField(1, endpointMsg),
      encodeStringField(2, "http://tp-test--ti-alpha--webui.openshell.localhost:8080/"),
    ]);
    setOpenShellGrpcTransportForTests(async () => ({
      status: GRPC_STATUS.OK,
      message: "",
      payload: encodeBytesField(1, item),
    }));

    await expect(
      grpcListServices("http://openshell.local:8080", "tp-test", "ti-alpha"),
    ).resolves.toEqual([
      {
        sandbox: "ti-alpha",
        name: "webui",
        targetPort: 18789,
        url: "http://tp-test--ti-alpha--webui.openshell.localhost:8080/",
      },
    ]);
  });

  it("rejects immediately with UNAVAILABLE on connection refusal instead of waiting for timeout", async () => {
    const server = net.createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as net.AddressInfo).port;
    await new Promise<void>((resolve) => server.close(() => resolve()));

    const startedAt = Date.now();
    await expect(
      grpcHealth(`http://127.0.0.1:${port}`, 10_000),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof OpenShellGrpcError && err.code === GRPC_STATUS.UNAVAILABLE,
    );
    expect(Date.now() - startedAt).toBeLessThan(3_000);
  });
});
