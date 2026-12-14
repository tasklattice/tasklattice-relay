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
