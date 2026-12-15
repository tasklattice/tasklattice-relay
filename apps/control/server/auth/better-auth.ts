import { createStructuredLogger } from "../observability/structured-logger";
import { requestOrigin } from "../http/request-origin";
import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { hashPassword } from "better-auth/crypto";
import { genericOAuth, username } from "better-auth/plugins";
import { getControlConfig } from "../config/control-config";
import { ensureBuiltinRoleCatalog } from "../authorization/role-catalog";
import { prisma } from "../db/prisma";
import {
  PlatformSettingsService,
  type PlatformAuthRuntimeSettings,
} from "../platform/platform-settings-service";
import { betterAuthCookiePrefix } from "./cookies";
import {
  corporateSsoProviderId,
  synchronizeExternalRoleBindings,
} from "./external-role-bindings";

const authLogger = createStructuredLogger("control-auth");

export const authSessionIdleTimeoutSeconds = 30 * 60;
export const authSessionUpdateAgeSeconds = 0;

function createBetterAuth(
  runtime: PlatformAuthRuntimeSettings,
  origin: string,
) {
  const config = getControlConfig();

  return betterAuth({
    appName: "TaskLattice Relay",
    logger: {
      log(level, message, ...args) {
        // Debug is library-internal verbosity, not an operational severity.
        if (level === "debug") return;
        authLogger.log(level === "warn" ? "warning" : level,
          "auth.diagnostic", { message, args });
      },
    },
    baseURL: origin,
    basePath: "/api/auth",
    secret: config.auth.secret,
    trustedOrigins: config.server.public_urls,
    advanced: { cookiePrefix: betterAuthCookiePrefix, database: { generateId: () => randomUUID() } },
    database: prismaAdapter(prisma(), {
      provider: "postgresql",
      transaction: true,
    }),
    emailAndPassword: {
      enabled: runtime.localAuthenticationEnabled,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    user: {
      modelName: "User",
      fields: { name: "displayName" },
      additionalFields: {
        language: {
          type: "string",
          defaultValue: "en-US",
          input: false,
          returned: true,
        },
        timezone: {
          type: "string",
          defaultValue: "UTC",
          input: false,
          returned: true,
        },
        theme: {
          type: "string",
          defaultValue: "system",
          input: false,
          returned: true,
        },
        systemRole: {
          type: ["user", "platform_administrator"],
          defaultValue: "user",
          input: false,
          returned: true,
        },
        status: {
          type: ["active", "disabled"],
          defaultValue: "active",
          input: false,
          returned: true,
        },
      },
    },
    session: {
      modelName: "AuthSession",
      expiresIn: authSessionIdleTimeoutSeconds,
      updateAge: authSessionUpdateAgeSeconds,
    },
    account: {
      modelName: "AuthAccount",
      // Retain provider provenance for the profile view. Better Auth now keys
      // account identity by providerId + accountId, independently of this field.
      additionalFields: {
        issuer: { type: "string", required: true, input: false, returned: false },
      },
    },
    verification: { modelName: "AuthVerification" },
    databaseHooks: {
      account: {
        create: {
          before: async (account) => ({ data: {
            ...account,
            issuer: account.providerId === "credential" ? "credential" : runtime.sso.issuer,
          } }),
        },
      },
      session: {
        create: {
          before: async (session) => {
            const user = await prisma().user.findUnique({
              where: { id: session.userId },
              select: { status: true },
            });
            if (user?.status !== "active") return false;
            if (runtime.sso.enabled) {
              const account = await prisma().authAccount.findFirst({
                where: {
                  userId: session.userId,
                  providerId: corporateSsoProviderId,
                },
                select: { idToken: true },
                orderBy: { updatedAt: "desc" },
              });
              if (account?.idToken) {
                await synchronizeExternalRoleBindings(
                  session.userId,
                  account.idToken,
                  runtime.sso.groupClaim,
                );
              }
            }
            return true;
          },
        },
      },
    },
    plugins: [
      username({
        displayUsername: false,
        immutableUsername: true,
        minUsernameLength: 3,
        maxUsernameLength: 64,
        usernameValidator: (value) => /^[a-zA-Z0-9._-]+$/.test(value),
      }),
      genericOAuth({
        config: runtime.sso.enabled
          ? [
              {
                providerId: corporateSsoProviderId,
                name: runtime.sso.displayName,
                discoveryUrl: `${runtime.sso.issuer.replace(/\/$/, "")}/.well-known/openid-configuration`,
                clientId: runtime.sso.clientId,
                clientSecret: runtime.sso.clientSecret,
                scopes: ["openid", "profile", "email", "groups"],
                requireIdTokenVerification: true,
                postLogoutRedirectURI: `${origin}/login`,
                mapProfileToUser: (profile) => ({
                  name:
                    typeof profile.name === "string" && profile.name.trim()
                      ? profile.name
                      : typeof profile.email === "string"
                        ? profile.email
                        : "SSO User",
                  emailVerified: profile.email_verified === true,
                }),
              },
            ]
          : [],
      }),
    ],
  });
}

export type BetterAuthInstance = ReturnType<typeof createBetterAuth>;

interface BetterAuthState {
  instance: BetterAuthInstance;
  revisionKey: string;
}

declare global {
  var taliBetterAuth: BetterAuthInstance | undefined;
  var taliBetterAuthLocalState: Map<string, BetterAuthState> | undefined;
  var taliBetterAuthSsoState: Map<string, BetterAuthState> | undefined;
}

export async function auth(request: Request): Promise<BetterAuthInstance> {
  const origin = requestOrigin(request);
  const cache = (globalThis.taliBetterAuthLocalState ??= new Map());
  const cached = cache.get(origin);
  const runtime = await new PlatformSettingsService().authRuntimeSettings();
  const revisionKey = `${runtime.revision}:${runtime.localAuthenticationEnabled}`;
  if (cached?.revisionKey === revisionKey) {
    return cached.instance;
  }
  const instance = createBetterAuth(
    {
      ...runtime,
      sso: { ...runtime.sso, enabled: false },
    },
    origin,
  );
  cache.set(origin, { instance, revisionKey });
  return instance;
}

export async function ssoAuth(request: Request): Promise<BetterAuthInstance> {
  const origin = requestOrigin(request);
  const cache = (globalThis.taliBetterAuthSsoState ??= new Map());
  const cached = cache.get(origin);
  const settings = new PlatformSettingsService();
  const revisionKey = await settings.authRevisionKey();
  if (cached?.revisionKey === revisionKey) {
    return cached.instance;
  }
  const runtime = await settings.authRuntimeSettings();
  const instance = createBetterAuth(runtime, origin);
  cache.set(origin, {
    instance,
    revisionKey: String(runtime.revision),
  });
  return instance;
}

/** Drop cached Better Auth instances so the next request rebuilds from config. */
export function invalidateAuthInstances(): void {
  globalThis.taliBetterAuth = undefined;
  globalThis.taliBetterAuthLocalState = undefined;
  globalThis.taliBetterAuthSsoState = undefined;
}

export function resetBetterAuthForTests(): void {
  invalidateAuthInstances();
}

export const DEFAULT_SEEDED_PROJECT_ID = "tp-v3i65n4c7jslo";
export const BUILTIN_LOCAL_USER1_ID = "local-user1";
const ALL_PROJECT_ROLES = ["admin", "developer", "user", "reviewer", "auditor"] as const;

async function ensureDefaultProjectBuiltinIdentities(password: string): Promise<void> {
  const db = prisma();
  const defaultProject = await db.project.findFirst({
    where: { id: DEFAULT_SEEDED_PROJECT_ID, deletedAt: null },
    select: { id: true, departmentId: true },
  });
  if (!defaultProject) return;

  // 1. Ensure local-admin holds all five Project roles in proj1 (idempotent).
  await db.projectMember.createMany({
    data: [
      {
        projectId: defaultProject.id,
        userId: "local-admin",
        role: "admin",
        manualAccess: true,
        externalAccessActive: false,
      },
    ],
    skipDuplicates: true,
  });
  await db.projectMemberRoleAssignment.createMany({
    data: ALL_PROJECT_ROLES.map((role) => ({
      projectId: defaultProject.id,
      userId: "local-admin",
      role,
      manualAssignment: true,
      externalAssignmentActive: false,
    })),
    skipDuplicates: true,
  });

  // 2. Ensure built-in local end user `user1` exists with ROLE_USER in proj1
  //    and shares the initial bootstrap password (create-only, never resets).
  let user1 = await db.user.findUnique({ where: { id: BUILTIN_LOCAL_USER1_ID } });
  if (!user1) {
    const conflicting = await db.user.findFirst({
      where: {
        OR: [{ username: "user1" }, { email: "user1@tasklattice.local" }],
      },
      select: { id: true },
    });
    if (conflicting) return;
    user1 = await db.user.create({
      data: {
        id: BUILTIN_LOCAL_USER1_ID,
        username: "user1",
        email: "user1@tasklattice.local",
        emailVerified: true,
        displayName: "Project User",
        systemRole: "user",
        status: "active",
      },
    });
  }

  if (defaultProject.departmentId) {
    await db.departmentMember.createMany({
      data: [
        {
          departmentId: defaultProject.departmentId,
          userId: user1.id,
          role: "member",
          status: "active",
          manualAccess: true,
          externalAccessActive: false,
        },
      ],
      skipDuplicates: true,
    });
  }
  await db.projectMember.createMany({
    data: [
      {
        projectId: defaultProject.id,
        userId: user1.id,
        role: "user",
        manualAccess: true,
        externalAccessActive: false,
      },
    ],
    skipDuplicates: true,
  });
  await db.projectMemberRoleAssignment.createMany({
    data: [
      {
        projectId: defaultProject.id,
        userId: user1.id,
        role: "user",
        manualAssignment: true,
        externalAssignmentActive: false,
      },
    ],
    skipDuplicates: true,
  });

  const existingUser1Credential = await db.authAccount.findUnique({
    where: { providerId_accountId: { providerId: "credential", accountId: user1.id } },
  });
  if (!existingUser1Credential) {
    await db.authAccount.create({
      data: {
        id: randomUUID(),
        userId: user1.id,
        providerId: "credential",
        issuer: "credential",
        accountId: user1.id,
        password: await hashPassword(password),
      },
    });
  }
}

export async function ensureInitialPlatformAdministrator(): Promise<void> {
  await ensureBuiltinRoleCatalog();
  const local = getControlConfig().auth.local;
  const username = local.initial_platform_administrator_username;
  const email = local.initial_platform_administrator_email;
  const password = local.initial_platform_administrator_password;
  if (!username || !email || !password) {
    if (!local.enabled) return;
    throw new Error(
      "Local authentication requires an initial Platform Administrator username, email, and password.",
    );
  }

  const administrator = await prisma().user.upsert({
    where: { id: "local-admin" },
    create: {
      id: "local-admin",
      username,
      email,
      emailVerified: true,
      displayName: "Platform Administrator",
      systemRole: "platform_administrator",
      status: "active",
    },
    // Bootstrap values are create-only. Platform-managed identity changes
    // must not be silently reverted during a later process restart.
    update: {},
  });

  const existingCredential = await prisma().authAccount.findUnique({
    where: { providerId_accountId: { providerId: "credential", accountId: administrator.id } },
  });
  if (!existingCredential) {
    // The initial SQL migration contains an uninitialized local-admin placeholder.
    // Adopt configured identity only for that placeholder, before issuing its first
    // credential. Existing deployments and manually renamed users stay untouched.
    await prisma().user.updateMany({
      where: {
        id: administrator.id,
        username: "admin",
        email: "admin@tasklattice.local",
        displayName: "Local Administrator",
        emailVerified: false,
      },
      data: { username, email, emailVerified: true, displayName: "Platform Administrator" },
    });

    await prisma().authAccount.create({
      data: {
        id: randomUUID(),
        userId: administrator.id,
        providerId: "credential",
        issuer: "credential",
        accountId: administrator.id,
        password: await hashPassword(password),
      },
    });
  }

  await ensureDefaultProjectBuiltinIdentities(password);
}

export const betterAuthOidcProviderId = corporateSsoProviderId;
