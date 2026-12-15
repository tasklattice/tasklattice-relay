import * as pty from "node-pty";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalOpenShellRunner } from "./local-runner.js";
import { runCommand } from "./nemoclaw.js";
import { setRunnerConfigForTests } from "./runner-config.js";

vi.mock("node-pty", () => ({ spawn: vi.fn() }));
vi.mock("./nemoclaw.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./nemoclaw.js")>(),
  runCommand: vi.fn(),
}));

afterEach(() => {
  setRunnerConfigForTests();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

function fakeOpenShell() {
  vi.stubEnv("TALI_RUNNER_CONFIG", "");
  const health = { ready: false, phase: "Ready" };
  vi.mocked(runCommand).mockImplementation(async (_command, args) => {
    if (args.includes("get")) {
      return { exitCode: 0, stdout: JSON.stringify({ name: "codex-agent", phase: health.phase }), stderr: "" };
    }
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
  it("checks existence before deleting and skips absent OpenShell resources without invoking delete", async () => {
    vi.stubEnv("TALI_RUNNER_CONFIG", "");
    const commands: string[][] = [];
    vi.mocked(runCommand).mockImplementation(async (_command, args) => {
      commands.push(args);
      if (args.includes("service") && args.includes("get")) {
        return { exitCode: 1, stdout: "", stderr: "service endpoint not found" };
      }
      if (args.includes("sandbox") && args.includes("get")) {
        return { exitCode: 1, stdout: "", stderr: "sandbox 'ti-missing000001' not found" };
      }
      if (args.includes("provider") && args.includes("get")) {
        return { exitCode: 1, stdout: "", stderr: "provider does not exist" };
      }
      throw new Error(`Unexpected delete command invoked for missing resource: ${args.join(" ")}`);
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
    expect(commands.some((args) => args.includes("delete"))).toBe(false);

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
