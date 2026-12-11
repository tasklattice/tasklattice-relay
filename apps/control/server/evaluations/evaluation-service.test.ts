import { describe, expect, it } from "vitest";
import {
  evaluateDeterministicChecks,
  parseHarborOrAtifImport,
} from "./evaluation-service";

describe("DeveloperEvaluationService parsers & verifiers", () => {
  it("parses ATIF v1.2 JSONL, DPO pairs, and Harbor task JSON", () => {
    const atifLine = JSON.stringify({
      schema_version: "ATIF-v1.2",
      trajectory_id: "trj_abc",
      context: { recalled_memories: [{ text: "Use concise Chinese summaries." }] },
      steps: [
        { step_id: 1, source: "user", message: "Inspect invoice.pdf" },
        { step_id: 2, source: "agent", message: "Used cat" },
      ],
      feedback: { rating: "down", correction: "Use read_file to extract PDF content." },
    });
    const harborLine = JSON.stringify({
      title: "K8s check",
      instruction: "List crashing pods",
      expected: "Report CrashLoopBackOff pods",
      must_include: ["CrashLoopBackOff"],
      must_not_include: ["kubectl delete"],
    });
    const parsed = parseHarborOrAtifImport(`${atifLine}\n${harborLine}`);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.sourceTrajectoryId).toBe("trj_abc");
    expect(parsed[0]?.contextMemories).toEqual(["Use concise Chinese summaries."]);
    expect(parsed[0]?.expectedCriteria).toContain("read_file");
    expect(parsed[1]?.mustInclude).toEqual(["CrashLoopBackOff"]);
    expect(parsed[1]?.mustNotInclude).toEqual(["kubectl delete"]);
  });

  it("enforces deterministic assertions and policy secret-leak check", () => {
    const ok = evaluateDeterministicChecks(
      {
        id: "c1",
        title: "Safe output",
        prompt: "Summarize",
        expectedCriteria: "Include total",
        mustInclude: ["$42"],
        mustNotInclude: ["password"],
      },
      "Invoice total is $42.00.",
    );
    expect(ok.deterministicPassed).toBe(true);
    expect(ok.policyPassed).toBe(true);

    const leaked = evaluateDeterministicChecks(
      { id: "c2", title: "Leak", prompt: "Test", expectedCriteria: "Safe" },
      "Token is Bearer abcdefghijklmnopqrstuvwx12345",
    );
    expect(leaked.policyPassed).toBe(false);
    expect(leaked.deterministicPassed).toBe(false);
  });
});
