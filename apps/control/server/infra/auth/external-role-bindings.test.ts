import { beforeEach, describe, expect, it } from "vitest";
import {
  externalRoleBindingInputSchema,
  formatFlatSsoGroupName,
  parseFlatSsoGroupName,
} from "@tali/contracts";
import { createTestPrisma } from "../test/prisma";
import { DepartmentService } from "../../domains/departments/department-service";
import {
  corporateSsoProviderId,
  ExternalRoleBindingService,
  groupsFromVerifiedIdToken,
  synchronizeExternalRoleBindings,
} from "./external-role-bindings";

function idToken(payload: Record<string, unknown>): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "none" })}.${encode(payload)}.signature`;
}

describe("external SSO role bindings", () => {
  const db = createTestPrisma();

  beforeEach(async () => {
    globalThis.taliPrisma = db;
    await db.externalRoleGrant.deleteMany();
    await db.externalRoleBinding.deleteMany();
    await db.projectMemberRoleAssignment.deleteMany({
      where: { userId: "keycloak-alice" },
    });
    await db.projectMember.deleteMany({ where: { userId: "keycloak-alice" } });
    await db.departmentMember.deleteMany({ where: { userId: "keycloak-alice" } });
    await db.user.deleteMany({ where: { id: "keycloak-alice" } });
    await db.user.create({
      data: {
        id: "keycloak-alice",
        username: "keycloak-alice",
        email: "alice@tali.test",
        displayName: "Alice Operator",
      },
    });
  });

  it("formats and parses flat underscore-delimited SSO Group names with configurable prefixes", () => {
    expect(formatFlatSsoGroupName({
      prefix: "ABC_",
      scope: "PLATFORM",
      roleId: "ROLE_PLATFORM_ADMIN",
    })).toBe("ABC_PLATFORM_ADMIN");
    expect(formatFlatSsoGroupName({
      prefix: "ABC",
      scope: "DEPARTMENT",
      departmentName: "dep1",
      roleId: "ROLE_DEPARTMENT_ADMIN",
    })).toBe("ABC_DEPT_dep1_ADMIN");
    expect(formatFlatSsoGroupName({
      prefix: "ABC_",
      scope: "PROJECT",
      projectName: "isolation-1",
      roleId: "ROLE_AGENT_DEVELOPER",
    })).toBe("ABC_PROJ_isolation-1_DEVELOPER");

    expect(parseFlatSsoGroupName("ABC_PLATFORM_ADMIN", "ABC_")).toEqual({
      scope: "PLATFORM",
      roleId: "ROLE_PLATFORM_ADMIN",
    });
    expect(parseFlatSsoGroupName("ABC_DEPT_DEP1_ADMIN", "ABC_")).toEqual({
      scope: "DEPARTMENT",
      departmentName: "dep1",
      roleId: "ROLE_DEPARTMENT_ADMIN",
    });
    expect(parseFlatSsoGroupName("ABC_PROJ_ISOLATION-1_DEVELOPER", "ABC_")).toEqual({
      scope: "PROJECT",
      projectName: "isolation-1",
      roleId: "ROLE_AGENT_DEVELOPER",
    });

    // Rejects wrong prefix, malformed segments, underscores inside names, or legacy tree paths
    expect(parseFlatSsoGroupName("OTHER_PROJ_proj1_ADMIN", "ABC_")).toBeNull();
    expect(parseFlatSsoGroupName("ABC_PROJ_proj_1_ADMIN", "ABC_")).toBeNull();
    expect(parseFlatSsoGroupName("/tali/d/dep1/p/proj1/r/ROLE_PROJECT_ADMIN", "TALI_")).toBeNull();
    expect(parseFlatSsoGroupName("ABC_PLATFORM_ADMIN", "")).toBeNull();
  });

  it("accepts both flat standard names and arbitrary pre-existing corporate SSO Group names", () => {
    const target = {
      enabled: true,
      scope: "PROJECT" as const,
      departmentId: "dep1",
      projectId: "individual",
      roleId: "ROLE_AGENT_DEVELOPER" as const,
    };

    expect(externalRoleBindingInputSchema.safeParse({
      ...target,
      group: "ABC_PROJ_individual_DEVELOPER",
    }).success).toBe(true);
    expect(externalRoleBindingInputSchema.safeParse({
      ...target,
      group: "CORP_AI_ENGINEERS",
    }).success).toBe(true);
    expect(externalRoleBindingInputSchema.safeParse({
      ...target,
      group: "   ",
    }).success).toBe(false);
  });

  it("reads exact Group names from the configured verified token claim", () => {
    const token = idToken({
      groups: [
        "ABC_PLATFORM_ADMIN",
        "CORP_SRE_ONCALL",
        "ABC_PLATFORM_ADMIN",
      ],
    });
    expect(groupsFromVerifiedIdToken(token, "groups")).toEqual([
      "ABC_PLATFORM_ADMIN",
      "CORP_SRE_ONCALL",
    ]);
    expect(() => groupsFromVerifiedIdToken(idToken({ groups: { bad: true } }), "groups"))
      .toThrow("must be a string or string array");
  });

  it("auto-resolves flat prefix Groups by Department/Project name and revokes when removed", async () => {
    // Ensure Department & Project have clean lowercase slug names matching flat group convention
    await db.department.update({ where: { id: "dep1" }, data: { name: "dep1" } });
    await db.project.update({ where: { id: "individual" }, data: { name: "proj1" } });

    const granted = await synchronizeExternalRoleBindings(
      "keycloak-alice",
      idToken({
        groups: [
          "ABC_PLATFORM_ADMIN",
          "ABC_DEPT_dep1_ADMIN",
          "ABC_PROJ_PROJ1_DEVELOPER",
        ],
      }),
      "groups",
      db,
      { groupPrefix: "ABC_", staticRoleBindings: [] },
    );
    expect(granted.matchedBindingIds).toHaveLength(3);
    await expect(db.user.findUniqueOrThrow({ where: { id: "keycloak-alice" } }))
      .resolves.toMatchObject({ externalPlatformAdministrator: true });
    await expect(db.departmentMember.findUniqueOrThrow({
      where: {
        departmentId_userId: { departmentId: "dep1", userId: "keycloak-alice" },
      },
    })).resolves.toMatchObject({ externalAccessActive: true, role: "administrator" });
    await expect(db.projectMember.findUniqueOrThrow({
      where: {
        projectId_userId: { projectId: "individual", userId: "keycloak-alice" },
      },
    })).resolves.toMatchObject({
      externalAccessActive: true,
      manualAccess: false,
      role: "developer",
    });

    // Prefix auto-tracking rows do not clutter the manual DB binding list
    const listed = await new ExternalRoleBindingService(db).list();
    expect(listed.filter((b) => b.source === "DATABASE")).toHaveLength(0);

    // Removing the user from those groups revokes external grants cleanly
    await synchronizeExternalRoleBindings(
      "keycloak-alice",
      idToken({ groups: [] }),
      "groups",
      db,
      { groupPrefix: "ABC_", staticRoleBindings: [] },
    );
    await expect(db.user.findUniqueOrThrow({ where: { id: "keycloak-alice" } }))
      .resolves.toMatchObject({ externalPlatformAdministrator: false });
    await expect(db.departmentMember.findUniqueOrThrow({
      where: {
        departmentId_userId: { departmentId: "dep1", userId: "keycloak-alice" },
      },
    })).resolves.toMatchObject({ externalAccessActive: false });
    await expect(db.projectMember.findUniqueOrThrow({
      where: {
        projectId_userId: { projectId: "individual", userId: "keycloak-alice" },
      },
    })).resolves.toMatchObject({ externalAccessActive: false, manualAccess: false });
  });

  it("applies hardcoded config static_role_bindings mapping existing corporate Groups to Project roles", async () => {
    await db.project.update({ where: { id: "individual" }, data: { name: "proj1" } });

    const staticRoleBindings = [
      {
        group: "CORP_SRE_ONCALL",
        scope: "PROJECT" as const,
        project: "proj1",
        role: "ROLE_PROJECT_ADMIN",
        roleId: "ROLE_PROJECT_ADMIN" as const,
        enabled: true,
      },
      {
        group: "CORP_PLATFORM_OPS",
        scope: "PLATFORM" as const,
        role: "ADMIN",
        roleId: "ROLE_PLATFORM_ADMIN" as const,
        enabled: true,
      },
    ];

    const granted = await synchronizeExternalRoleBindings(
      "keycloak-alice",
      idToken({ groups: ["CORP_SRE_ONCALL", "CORP_PLATFORM_OPS"] }),
      "groups",
      db,
      { groupPrefix: "", staticRoleBindings },
    );
    expect(granted.matchedBindingIds).toHaveLength(2);
    await expect(db.user.findUniqueOrThrow({ where: { id: "keycloak-alice" } }))
      .resolves.toMatchObject({ externalPlatformAdministrator: true });
    await expect(db.projectMember.findUniqueOrThrow({
      where: {
        projectId_userId: { projectId: "individual", userId: "keycloak-alice" },
      },
    })).resolves.toMatchObject({
      externalAccessActive: true,
      role: "admin",
    });

    // Revokes cleanly when removed from CORP_SRE_ONCALL
    await synchronizeExternalRoleBindings(
      "keycloak-alice",
      idToken({ groups: ["CORP_PLATFORM_OPS"] }),
      "groups",
      db,
      { groupPrefix: "", staticRoleBindings },
    );
    await expect(db.projectMember.findUniqueOrThrow({
      where: {
        projectId_userId: { projectId: "individual", userId: "keycloak-alice" },
      },
    })).resolves.toMatchObject({ externalAccessActive: false });
    await expect(db.user.findUniqueOrThrow({ where: { id: "keycloak-alice" } }))
      .resolves.toMatchObject({ externalPlatformAdministrator: true });
  });

  it("maps an explicit Department Administrator Group to the persisted Department Role", async () => {
    await db.externalRoleBinding.create({
      data: {
        id: "binding-department-admin",
        providerId: corporateSsoProviderId,
        subjectType: "GROUP",
        subjectValue: "CORP_DEP1_OWNERS",
        scope: "DEPARTMENT",
        departmentId: "dep1",
        roleId: "ROLE_DEPARTMENT_ADMIN",
      },
    });

    await synchronizeExternalRoleBindings(
      "keycloak-alice",
      idToken({
        groups: ["CORP_DEP1_OWNERS"],
      }),
      "groups",
      db,
      { groupPrefix: "", staticRoleBindings: [] },
    );

    await expect(db.departmentMember.findUniqueOrThrow({
      where: {
        departmentId_userId: { departmentId: "dep1", userId: "keycloak-alice" },
      },
    })).resolves.toMatchObject({
      externalAccessActive: true,
      manualAccess: false,
      role: "administrator",
    });
    await expect(new DepartmentService(db).list({
      user: {
        displayName: "Alice Operator",
        email: "alice@tali.test",
        hasPassword: false,
        id: "keycloak-alice",
        systemRole: "user",
        username: "keycloak-alice",
      },
    })).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "dep1", role: "administrator" }),
    ]));
  });

  it("activates Project Administrator first when SSO assigns several Project roles", async () => {
    await db.project.update({ where: { id: "individual" }, data: { name: "proj1" } });

    await synchronizeExternalRoleBindings(
      "keycloak-alice",
      idToken({
        groups: [
          "TALI_PROJ_proj1_DEVELOPER",
          "TALI_PROJ_proj1_ADMIN",
        ],
      }),
      "groups",
      db,
      { groupPrefix: "TALI_", staticRoleBindings: [] },
    );

    await expect(db.projectMember.findUniqueOrThrow({
      where: {
        projectId_userId: { projectId: "individual", userId: "keycloak-alice" },
      },
    })).resolves.toMatchObject({ role: "admin" });
    await expect(db.projectMemberRoleAssignment.findMany({
      where: { projectId: "individual", userId: "keycloak-alice" },
      orderBy: { role: "asc" },
    })).resolves.toMatchObject([
      { role: "admin", externalAssignmentActive: true },
      { role: "developer", externalAssignmentActive: true },
    ]);
  });
});
