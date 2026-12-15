import * as pty from "node-pty";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalOpenShellRunner } from "./local-runner.js";
import { runCommand } from "./nemoclaw.js";
import {
  DELETION_OUTCOME,
  GRPC_STATUS,
  openShellProto,
  setOpenShellGrpcTransportForTests,
} from "./openshell-grpc-client.js";
import { setRunnerConfigForTests } from "./runner-config.js";

vi.mock("node-pty", () => ({ spawn: vi.fn() }));
vi.mock("./nemoclaw.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./nemoclaw.js")>(),
  runCommand: vi.fn(),
}));

afterEach(() => {
  setOpenShellGrpcTransportForTests();
  setRunnerConfigForTests();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

function fakeOpenShell() {
  vi.stubEnv("TALI_RUNNER_CONFIG", "");
  const health = { ready: false, phaseCode: 2 };
  setOpenShellGrpcTransportForTests(async (_endpoint, methodPath) => {
    if (methodPath.endsWith("/GetSandbox")) {
      return {
        status: GRPC_STATUS.OK,
        message: "",
        payload: Buffer.from(
          openShellProto.GetSandboxResponse.encode({
            sandbox: { metadata: { name: "codex-agent" }, status: { phase: health.phaseCode } },
          }).finish(),
        ),
      };
    }
    throw new Error(`Unexpected gRPC call: ${methodPath}`);
  });
  vi.mocked(runCommand).mockImplementation(async (_command, args) => {
    if (args.includes("exec") && args.at(-1) === "/usr/local/bin/tali-fabric check") {
      return { exitCode: health.ready ? 0 : 1, stdout: "", stderr: "" };
    }
    throw new Error(`Unexpected command: ${args.join(" ")}`);
  });
  return health;
}

describe("Codex Fabric readiness", () => {
  it("keeps an OpenShell-ready sandbox in RUNTIME until Fabric passes its check", async () => {
    const health = fakeOpenShell();
    // The Control process observes the sandbox without the Worker's local provisioning state.
    const control = new LocalOpenShellRunner();
    await expect(control.getSandbox("codex-agent", "codex")).resolves.toMatchObject({
      phase: "PROVISIONING", provisioningStage: "RUNTIME",
    });
    await expect(control.spawnTerminal("codex-agent", "codex")).rejects.toThrow("not ready");
    expect(pty.spawn).not.toHaveBeenCalled();

    health.ready = true;
    await expect(control.getSandbox("codex-agent", "codex")).resolves.toMatchObject({
      phase: "READY", provisioningStage: "READY",
    });
    await control.spawnTerminal("codex-agent", "codex");
    expect(pty.spawn).toHaveBeenCalledOnce();
  });

  it("rechecks Fabric even after the Control process observed READY earlier", async () => {
    const health = fakeOpenShell();
    const control = new LocalOpenShellRunner();
    health.ready = true;
    await expect(control.getSandbox("codex-agent", "codex")).resolves.toMatchObject({ phase: "READY" });

    // A restarted sandbox can be OpenShell-ready while its new Fabric process is starting.
    health.ready = false;
    await expect(control.spawnTerminal("codex-agent", "codex")).rejects.toThrow("not ready");
    await expect(control.getSandbox("codex-agent", "codex")).resolves.toMatchObject({
      phase: "PROVISIONING", provisioningStage: "RUNTIME",
    });
    expect(pty.spawn).not.toHaveBeenCalled();
  });
});

describe("Idempotent Sandbox deletion and correlated logging", () => {
  it("uses native gRPC allow_missing deletes and logs skipped_not_found for absent OpenShell resources", async () => {
    vi.stubEnv("TALI_RUNNER_CONFIG", "");
    const rpcCalls: string[] = [];
    setOpenShellGrpcTransportForTests(async (_endpoint, methodPath) => {
      rpcCalls.push(methodPath);
      return {
        status: GRPC_STATUS.OK,
        message: "",
        payload: Buffer.from(
          openShellProto.DeleteResponse.encode({ outcome: DELETION_OUTCOME.ALREADY_ABSENT }).finish(),
        ),
      };
    });

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const runner = new LocalOpenShellRunner();
    const operationId = "11111111-1111-4111-8111-111111111111";

    const result = await runner.destroySandbox(
      "ti-missing000001",
      "codex",
      undefined,
      { instanceId: "ti-missing000001", operationId },
    );

    expect(result.phase).toBe("NOT_FOUND");
    expect(runCommand).not.toHaveBeenCalled();
    expect(rpcCalls).toEqual([
      "/openshell.v1.OpenShell/DeleteService",
      "/openshell.v1.OpenShell/DeleteSandbox",
      "/openshell.v1.OpenShell/DeleteProvider",
      "/openshell.v1.OpenShell/DeleteProvider",
    ]);

    const events = infoSpy.mock.calls.map(([line]) => JSON.parse(String(line)));
    expect(events.map((item) => item.event)).toEqual([
      "sandbox.delete.started",
      "sandbox.delete.step",
      "sandbox.delete.step",
      "sandbox.delete.step",
      "sandbox.delete.step",
      "sandbox.delete.completed",
    ]);
    for (const entry of events) {
      expect(entry.instanceId).toBe("ti-missing000001");
      expect(entry.operationId).toBe(operationId);
    }
    expect(
      events
        .filter((item) => item.event === "sandbox.delete.step")
        .every((item) => item.status === "skipped_not_found"),
    ).toBe(true);
    infoSpy.mockRestore();
  });
});

describe("Batch sandbox list singleflight and TTL cache", () => {
  it("coalesces concurrent ListSandboxes RPCs, serves warm cache, and invalidates on destroy", async () => {
    vi.stubEnv("TALI_RUNNER_CONFIG", "");
    let listCalls = 0;
    setOpenShellGrpcTransportForTests(async (_endpoint, methodPath) => {
      if (methodPath.endsWith("/ListSandboxes")) {
        listCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
        return {
          status: GRPC_STATUS.OK,
          message: "",
          payload: Buffer.from(
            openShellProto.ListSandboxesResponse.encode({
              sandboxes: [{ metadata: { name: "ti-cached001" }, status: { phase: 2 } }],
            }).finish(),
          ),
        };
      }
      return {
        status: GRPC_STATUS.OK,
        message: "",
        payload: Buffer.from(
          openShellProto.DeleteResponse.encode({ outcome: DELETION_OUTCOME.COMPLETED }).finish(),
        ),
      };
    });

    const runner = new LocalOpenShellRunner();
    // Concurrent burst coalesces into a single gRPC ListSandboxes RPC.
    const [a, b, c] = await Promise.all([
      runner.listObservedSandboxes(),
      runner.listObservedSandboxes(),
      runner.listObservedSandboxes(),
    ]);
    expect(listCalls).toBe(1);
    expect(a.get("ti-cached001")?.phase).toBe("Ready");
    expect(b.get("ti-cached001")?.phase).toBe("Ready");
    expect(c.get("ti-cached001")?.phase).toBe("Ready");

    // Warm TTL hit avoids another RPC.
    await runner.listObservedSandboxes();
    expect(listCalls).toBe(1);

    // Mutation immediately invalidates cached list.
    await runner.destroySandbox("ti-cached001", "codex");
    await runner.listObservedSandboxes();
    expect(listCalls).toBe(2);
  });
});
