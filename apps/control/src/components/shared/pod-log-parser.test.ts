import { describe, expect, it } from "vitest";
import { splitPodLogLine, stripAnsi } from "./pod-log-parser";

describe("pod-log-parser", () => {
  it("strips ANSI escape sequences", () => {
    expect(stripAnsi("\u001b[33mWARN\u001b[0m hello")).toBe("WARN hello");
  });

  it("splits only the leading Kubernetes timestamp and preserves container output verbatim", () => {
    const line = splitPodLogLine(
      "2026-12-08T06:09:49.555377576Z 2026-12-08T06:09:49.555Z WARN openshell_sandbox::network_broker: denied",
      0,
    );
    expect(line.timestamp).toBe("2026-12-08T06:09:49.555377576Z");
    expect(line.text).toBe(
      "2026-12-08T06:09:49.555Z WARN openshell_sandbox::network_broker: denied",
    );
  });

  it("preserves lines without a leading Kubernetes timestamp verbatim", () => {
    const line = splitPodLogLine(
      "[control] Following tp-v3i65n4c7jslo/tp-v3i65n4c7jslo--ti-abc (agent, read-only)",
      1,
    );
    expect(line.timestamp).toBeNull();
    expect(line.text).toBe(
      "[control] Following tp-v3i65n4c7jslo/tp-v3i65n4c7jslo--ti-abc (agent, read-only)",
    );
  });
});
