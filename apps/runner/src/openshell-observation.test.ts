import { afterEach, describe, expect, it } from "vitest";
import {
  encodeBytesField,
  encodeStringField,
  encodeVarintField,
  GRPC_STATUS,
  setOpenShellGrpcTransportForTests,
} from "./openshell-grpc-client.js";
import { listOpenShellSandboxes, observeOpenShellSandbox } from "./openshell.js";

function sandboxPayload(name: string, phaseCode: number): Buffer {
  const meta = encodeStringField(2, name);
  const status = encodeVarintField(6, phaseCode);
  return Buffer.concat([encodeBytesField(1, meta), encodeBytesField(3, status)]);
}

afterEach(() => {
  setOpenShellGrpcTransportForTests();
});

describe("OpenShell 0.1.11 gRPC sandbox observation", () => {
  it("reads a sandbox directly via HTTP/2 gRPC GetSandbox", async () => {
    const paths: string[] = [];
    setOpenShellGrpcTransportForTests(async (_endpoint, methodPath) => {
      paths.push(methodPath);
      return {
        status: GRPC_STATUS.OK,
        message: "",
        payload: encodeBytesField(1, sandboxPayload("agent", 2)),
      };
    });
    await expect(observeOpenShellSandbox("agent")).resolves.toEqual({
      name: "agent",
      phase: "Ready",
    });
    expect(paths).toEqual(["/openshell.v1.OpenShell/GetSandbox"]);
  });

  it("lists all sandboxes in one batch ListSandboxes RPC", async () => {
    setOpenShellGrpcTransportForTests(async () => ({
      status: GRPC_STATUS.OK,
      message: "",
      payload: Buffer.concat([
        encodeBytesField(1, sandboxPayload("agent-a", 2)),
        encodeBytesField(1, sandboxPayload("agent-b", 7)),
      ]),
    }));
    await expect(listOpenShellSandboxes()).resolves.toEqual([
      { name: "agent-a", phase: "Ready" },
      { name: "agent-b", phase: "Stopped" },
    ]);
  });

  it("treats gRPC NOT_FOUND as absent and preserves other failures", async () => {
    setOpenShellGrpcTransportForTests(async () => ({
      status: GRPC_STATUS.NOT_FOUND,
      message: "sandbox not found: agent",
      payload: Buffer.alloc(0),
    }));
    await expect(observeOpenShellSandbox("agent")).resolves.toBeUndefined();

    setOpenShellGrpcTransportForTests(async () => ({
      status: GRPC_STATUS.PERMISSION_DENIED,
      message: "permission denied",
      payload: Buffer.alloc(0),
    }));
    await expect(observeOpenShellSandbox("agent")).rejects.toThrow("permission denied");
  });

  it("rejects mismatched or empty gRPC sandbox responses", async () => {
    setOpenShellGrpcTransportForTests(async () => ({
      status: GRPC_STATUS.OK,
      message: "",
      payload: encodeBytesField(1, sandboxPayload("other", 2)),
    }));
    await expect(observeOpenShellSandbox("agent")).rejects.toThrow("invalid sandbox status");

    setOpenShellGrpcTransportForTests(async () => ({
      status: GRPC_STATUS.OK,
      message: "",
      payload: Buffer.alloc(0),
    }));
    await expect(observeOpenShellSandbox("agent")).rejects.toThrow("empty GetSandbox response");
  });
});
