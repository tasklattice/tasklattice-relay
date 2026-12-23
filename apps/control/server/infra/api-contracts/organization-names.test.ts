import {
  departmentIdSchema,
  departmentNameSchema,
  projectIdSchema,
  projectNameSchema,
  scopedEntityIdFromName,
} from "@tali/contracts";
import { describe, expect, it } from "vitest";
import { createProjectInputSchema } from "./schemas";

describe("Department and Project naming rules", () => {
  it("normalizes names to unambiguous lowercase hyphenated slugs for flat SSO group parsing", () => {
    expect(departmentNameSchema.parse("  Research-Dev  ")).toBe("research-dev");
    expect(projectNameSchema.parse("Isolation-1")).toBe("isolation-1");
    expect(projectNameSchema.parse("proj1")).toBe("proj1");
  });

  it("rejects underscores, spaces, slashes, special characters, and non-ASCII names", () => {
    for (const name of [
      "proj_1",
      "Research AI",
      "Research/AI",
      "Research\\AI",
      "Research\nAI",
      "客户支持",
      "-leading",
      "trailing-",
      "---",
      "a",
    ]) {
      expect(projectNameSchema.safeParse(name).success).toBe(false);
      expect(departmentNameSchema.safeParse(name).success).toBe(false);
    }
  });

  it("uses stable lowercase path-safe IDs", () => {
    expect(scopedEntityIdFromName("Research & Development")).toBe(
      "research-development",
    );
    expect(departmentIdSchema.parse("engineering-01")).toBe("engineering-01");
    expect(projectIdSchema.parse("agent-platform")).toBe("agent-platform");
    for (const id of ["Agent_Platform", "-agent", "agent-", "a"]) {
      expect(projectIdSchema.safeParse(id).success).toBe(false);
    }
  });

  it("accepts Project creation without a client-supplied ID", () => {
    expect(createProjectInputSchema.parse({
      departmentId: "dep1",
      invitations: [],
      name: "ai-platform",
    })).toEqual({
      departmentId: "dep1",
      invitations: [],
      name: "ai-platform",
    });
  });

  it("rejects client-supplied Project IDs, including canonical-looking IDs", () => {
    for (const id of ["agent-platform", "tp-v3i65n4c7jslorbf"]) {
      expect(createProjectInputSchema.safeParse({
        departmentId: "dep1", invitations: [], name: "ai-platform", id,
      }).success).toBe(false);
    }
  });
});
