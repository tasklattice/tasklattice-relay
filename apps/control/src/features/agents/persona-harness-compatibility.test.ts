import { describe, expect, it } from "vitest";
import {
  evaluateAllHarnessCompatibility,
  resolveCompatibleHarness,
} from "./persona-harness-compatibility";

describe("persona-harness-compatibility", () => {
  it("supports Prompt, Skills, MCP Servers, and Vector Databases across all 4 Harnesses", () => {
    const req = { skillCount: 3, mcpServerCount: 2, vectorDatabaseCount: 1 };
    const result = evaluateAllHarnessCompatibility(req);
    expect(result.hermes.compatible).toBe(true);
    expect(result.openclaw.compatible).toBe(true);
    expect(result.codex.compatible).toBe(true);
    expect(result.claude.compatible).toBe(true);
    expect(resolveCompatibleHarness("codex", req)).toBe("codex");
    expect(resolveCompatibleHarness("claude", req)).toBe("claude");
    expect(resolveCompatibleHarness("openclaw", req)).toBe("openclaw");
  });
});
