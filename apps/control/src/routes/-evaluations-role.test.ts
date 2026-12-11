import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { useAccessContext } from "@/components/auth/access-context-provider";
import type { AccessContextOption } from "@/services/access-context";
import { Route } from "./$projectId/evaluations";

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...await importOriginal<typeof import("@tanstack/react-router")>(),
  Navigate: ({ to, params, replace }: {
    to: string;
    params: { projectId: string };
    replace: boolean;
  }) => createElement("span", {
    "data-redirect": to.replace("$projectId", params.projectId),
    "data-replace": replace,
  }),
}));

vi.mock("@/components/auth/access-context-provider", () => ({
  useAccessContext: vi.fn(),
}));

vi.mock("@/features/evaluations/evaluations-hub", () => ({
  DeveloperEvaluationsHub: ({ projectId }: { projectId: string }) =>
    createElement("div", { "data-evaluations-project": projectId }),
}));

const projectId = "project-1";
const developer: AccessContextOption = {
  id: "developer",
  description: "Develop Agents",
  level: "project",
  resourceId: projectId,
  resourceName: "Project 1",
  roleId: "ROLE_AGENT_DEVELOPER",
  roleLabel: "Agent Developer",
  target: "/project-1",
};
const administrator: AccessContextOption = {
  ...developer,
  id: "admin",
  roleId: "ROLE_PROJECT_ADMIN",
  roleLabel: "Project Administrator",
};

function renderEvaluations(active: AccessContextOption) {
  vi.mocked(useAccessContext).mockReturnValue({
    active,
    options: [administrator, developer],
    error: "",
    errorKind: null,
    loading: false,
    reload: vi.fn(),
    select: vi.fn(),
  });
  const params = vi.spyOn(Route, "useParams").mockReturnValue({ projectId });
  try {
    return renderToStaticMarkup(createElement(Route.options.component!));
  } finally {
    params.mockRestore();
  }
}

describe("Evaluations route role", () => {
  it("opens the hub for the active Agent Developer in this project", () => {
    expect(renderEvaluations(developer)).toContain('data-evaluations-project="project-1"');
  });

  it.each([
    ["a Project Administrator who also has the developer role", administrator],
    ["an Agent Developer active in another project", { ...developer, resourceId: "project-2" }],
  ] as const)("redirects %s to the project home", (_label, active) => {
    const markup = renderEvaluations(active);
    expect(markup).toContain('data-redirect="/project-1" data-replace="true"');
    expect(markup).not.toContain("data-evaluations-project");
  });
});
