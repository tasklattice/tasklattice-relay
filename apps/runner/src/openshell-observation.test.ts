import { afterEach, describe, expect, it, vi } from "vitest";
import { runCommand } from "./nemoclaw.js";
import { observeOpenShellSandbox } from "./openshell.js";

vi.mock("./nemoclaw.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("./nemoclaw.js")>(),
  runCommand: vi.fn(),
}));
afterEach(() => vi.resetAllMocks());

describe("OpenShell 0.1.10 sandbox observation", () => {
  it("reads a sandbox directly without depending on paginated list output", async () => {
    vi.mocked(runCommand).mockResolvedValue({ exitCode: 0, stderr: "",
      stdout: JSON.stringify({ name: "agent", phase: "Ready" }) });
    await expect(observeOpenShellSandbox("agent")).resolves.toEqual({ name: "agent", phase: "Ready" });
    expect(vi.mocked(runCommand).mock.calls[0]![1]).toEqual(
      expect.arrayContaining(["sandbox", "get", "agent", "-o", "json"]),
    );
  });
  it("treats a missing sandbox as absent and preserves other failures", async () => {
    vi.mocked(runCommand).mockResolvedValue({ exitCode: 1, stdout: "", stderr: "sandbox not found: agent" });
    await expect(observeOpenShellSandbox("agent")).resolves.toBeUndefined();
    vi.mocked(runCommand).mockResolvedValue({ exitCode: 1, stdout: "", stderr: "permission denied" });
    await expect(observeOpenShellSandbox("agent")).rejects.toThrow("permission denied");
  });
  it("rejects malformed or mismatched status responses", async () => {
    for (const value of [{ sandboxes: [] }, { name: "other", phase: "Ready" }, { name: "agent" }]) {
      vi.mocked(runCommand).mockResolvedValue({ exitCode: 0, stderr: "", stdout: JSON.stringify(value) });
      await expect(observeOpenShellSandbox("agent")).rejects.toThrow("invalid sandbox status");
    }
  });
});
