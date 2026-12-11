import { describe, expect, it } from "vitest";
import { createPlatformI18n } from "@/i18n/create-i18n";
import {
  developerNavGroups,
  itemIsActive,
  navGroups,
  navigationGroupsForRole,
  navigationItemAvailable,
  routeIsGlobal,
  routeUsesFullBleedLayout,
  routeUsesStandaloneContextSidebar,
  routeUsesWorkspaceLayout,
} from "./app-shell";

describe("Project control-plane navigation", () => {
  it("uses four consistent enterprise groups across the Project shell", () => {
    expect(navGroups.map((group) => group.labelKey)).toEqual([
      "agents",
      "resources",
      "governance",
      "observability",
    ]);
    expect(navGroups.map((group) => group.items.map((item) => item.labelKey))).toEqual([
      ["instances", "personas", "agentGarden"],
      ["mcpConnections", "skills", "vectorDatabases", "memory"],
      ["accessPolicies", "runtimePolicies", "workloadIdentity"],
      ["traces", "cost"],
    ]);
    expect(navGroups.flatMap((group) => group.items.map((item) => item.labelKey))).not.toContain("home");
    expect(navGroups.flatMap((group) => group.items.map((item) => item.labelKey))).not.toContain("overview");
  });

  it("gives the active Auditor a dedicated evidence navigation", () => {
    const groups = navigationGroupsForRole("ROLE_AUDITOR");
    expect(groups.map(({ labelKey }) => labelKey)).toEqual(["evidence"]);
    expect(groups[0]?.items.map(({ labelKey }) => labelKey)).toEqual(["auditLogs", "traces"]);
    for (const role of ["ROLE_PROJECT_ADMIN", "ROLE_AGENT_DEVELOPER", "ROLE_REVIEWER", "ROLE_USER"] as const) {
      expect(navigationGroupsForRole(role).flatMap(({ items }) => items.map(({ labelKey }) => labelKey)))
        .not.toContain("auditLogs");
    }
  });

  it("keeps Memory and Resources in the exact same group for both administrators and developers", () => {
    expect(navGroups.find((group) => group.labelKey === "resources")
      ?.items.map((item) => item.labelKey)).toEqual([
        "mcpConnections",
        "skills",
        "vectorDatabases",
        "memory",
      ]);
    expect(developerNavGroups.find((group) => group.labelKey === "resources")
      ?.items.map((item) => item.labelKey)).toEqual([
        "mcpConnections",
        "skills",
        "vectorDatabases",
        "memory",
      ]);
  });

  it("keeps Developer navigation focused on SDLC without Governance while reusing shared group names", () => {
    expect(developerNavGroups.map((group) => group.labelKey)).toEqual([
      "agents",
      "resources",
      "observability",
    ]);
    expect(developerNavGroups.map((group) => group.items.map((item) => item.labelKey)))
      .toEqual([
        ["agents", "personas", "agentGarden", "instances"],
        ["mcpConnections", "skills", "vectorDatabases", "memory"],
        ["traces", "evaluations"],
      ]);
  });

  it("localizes every navigation group and item for Simplified Chinese", () => {
    const t = createPlatformI18n("zh-CN").getFixedT("zh-CN", "sidebar");
    expect(navGroups.map((group) => t(`navigation.groups.${group.labelKey}`))).toEqual([
      "智能体",
      "能力",
      "治理",
      "观测与成本",
    ]);
    expect(navGroups.map((group) => group.items.map((item) =>
      t(`navigation.items.${item.labelKey}`),
    ))).toEqual([
      ["智能体", "角色设定", "智能体目录"],
      ["MCP 服务", "技能", "向量数据库", "记忆"],
      ["访问策略", "运行时策略", "工作负载身份"],
      ["追踪记录", "成本"],
    ]);
    expect(developerNavGroups.find((group) => group.labelKey === "observability")
      ?.items.map((item) => t(`navigation.items.${item.labelKey}`)))
      .toEqual(["追踪记录", "评测中心"]);
  });

  it("gives Instances and Memory their own active states", () => {
    const instances = navGroups[0]!.items[0]!;
    const memory = navGroups[1]!.items[3]!;
    expect(itemIsActive(instances, "/p-hr/instances", "p-hr")).toBe(true);
    expect(itemIsActive(instances, "/p-hr/instances/runtime-1", "p-hr")).toBe(true);
    expect(itemIsActive(instances, "/p-hr/memory", "p-hr")).toBe(false);
    expect(itemIsActive(memory, "/p-hr/memory", "p-hr")).toBe(true);
    expect(itemIsActive(memory, "/p-hr/instances", "p-hr")).toBe(false);
  });

  it("hides Memory when the Project rollout flag is disabled", () => {
    const memory = navGroups[1]!.items[3]!;
    const instances = navGroups[0]!.items[0]!;
    expect(navigationItemAvailable(memory, {
      canViewAuditLogs: true,
      durableMemoryEnabled: false,
    })).toBe(false);
    expect(navigationItemAvailable(memory, {
      canViewAuditLogs: true,
      durableMemoryEnabled: true,
    })).toBe(true);
    expect(navigationItemAvailable(instances, {
      canViewAuditLogs: false,
      durableMemoryEnabled: false,
    })).toBe(true);
  });

  it("keeps nested resource pages active within their visible navigation item", () => {
    const specialistAgents = navGroups[0]!.items[2]!;
    const accessPolicies = navGroups[2]!.items[0]!;
    expect(
      itemIsActive(specialistAgents, "/p-hr/agent-garden/catalog-agent", "p-hr"),
    ).toBe(true);
    expect(
      itemIsActive(accessPolicies, "/p-hr/access-policies/policy-1", "p-hr"),
    ).toBe(true);
  });

  it("keeps Agent details under Agents while Garden stays independent", () => {
    const agents = developerNavGroups[0]!.items[0]!;
    expect(itemIsActive(agents, "/p-hr/agents/agent-1", "p-hr")).toBe(true);
    expect(itemIsActive(agents, "/p-hr/agent-garden", "p-hr")).toBe(false);
    expect(itemIsActive(agents, "/p-hr/instances", "p-hr")).toBe(false);
  });

  it("gives routes with secondary navigation a full-bleed layout", () => {
    expect(routeUsesFullBleedLayout("/platform/settings")).toBe(true);
    expect(routeUsesFullBleedLayout("/platform/settings/")).toBe(true);
    expect(routeUsesFullBleedLayout("/departments/dep1")).toBe(true);
    expect(routeUsesFullBleedLayout("/departments/dep1/")).toBe(true);
    expect(routeUsesFullBleedLayout("/proj1/setting")).toBe(true);
    expect(routeUsesFullBleedLayout("/proj1/setting/")).toBe(true);
    expect(routeUsesFullBleedLayout("/proj1/instances")).toBe(false);
    expect(routeUsesFullBleedLayout("/proj1/setting/model-routings/routing-1")).toBe(false);
  });

  it("gives Vector Database details an edge-to-edge workspace without replacing global navigation", () => {
    expect(routeUsesWorkspaceLayout("/proj1/vector-databases/db-1")).toBe(true);
    expect(routeUsesWorkspaceLayout("/proj1/vector-databases/db-1/")).toBe(true);
    expect(routeUsesWorkspaceLayout("/proj1/vector-databases")).toBe(false);
    expect(routeUsesWorkspaceLayout("/proj1/vector-databases/db-1/activity")).toBe(false);
    expect(routeUsesFullBleedLayout("/proj1/vector-databases/db-1")).toBe(false);
  });

  it("promotes Platform and Department settings to standalone sidebars", () => {
    expect(routeUsesStandaloneContextSidebar("/platform/settings")).toBe(true);
    expect(routeUsesStandaloneContextSidebar("/platform/settings/")).toBe(true);
    expect(routeUsesStandaloneContextSidebar("/departments/dep1")).toBe(true);
    expect(routeUsesStandaloneContextSidebar("/departments/dep1/")).toBe(true);
    expect(routeUsesStandaloneContextSidebar("/proj1/setting")).toBe(false);
    expect(routeUsesStandaloneContextSidebar("/proj1/instances")).toBe(false);
  });

  it("keeps Account available outside Project context", () => {
    expect(routeIsGlobal("/account")).toBe(true);
    expect(routeIsGlobal("/account/")).toBe(true);
    expect(routeIsGlobal("/proj1/account")).toBe(false);
  });
});
