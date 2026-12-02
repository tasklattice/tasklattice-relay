import { describe, expect, it } from "vitest";
import {
  formatCompactRelativeAge,
  formatConsoleTimestamp,
} from "./resource-table";

describe("shared ResourceTable timestamp formatting", () => {
  it("formats ISO timestamps in deterministic YYYY-MM-DD HH:mm:ss format", () => {
    expect(formatConsoleTimestamp("2026-12-01T07:38:28.310Z")).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
    );
    expect(formatConsoleTimestamp(null)).toBe("—");
    expect(formatConsoleTimestamp("not-a-date")).toBe("—");
  });

  it("formats compact relative ages accurately", () => {
    const now = Date.parse("2026-12-01T10:00:00.000Z");
    expect(formatCompactRelativeAge("2026-12-01T09:59:30.000Z", now)).toBe("<1m ago");
    expect(formatCompactRelativeAge("2026-12-01T09:42:00.000Z", now)).toBe("18m ago");
    expect(formatCompactRelativeAge("2026-12-01T06:45:00.000Z", now)).toBe("3h 15m ago");
    expect(formatCompactRelativeAge("2026-11-29T07:00:00.000Z", now)).toBe("2d 3h ago");
    expect(formatCompactRelativeAge(null, now)).toBe("");
  });
});
