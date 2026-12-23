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
} from "../../domains/platform/platform-settings-service";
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
                  prisma(),
                  { groupPrefix: runtime.sso.groupPrefix },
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

async function ensureCredentialAccount(
  userId: string,
  password: string,
): Promise<boolean> {
  const existing = await prisma().authAccount.findUnique({
    where: { providerId_accountId: { providerId: "credential", accountId: userId } },
    select: { id: true },
  });
  if (existing) return false;

  const passwordHash = await hashPassword(password);
  const created = await prisma().authAccount.createMany({
    data: [
      {
        id: randomUUID(),
        userId,
        providerId: "credential",
        issuer: "credential",
        accountId: userId,
        password: passwordHash,
      },
    ],
    skipDuplicates: true,
  });
  return created.count > 0;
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

  // Create-only & multi-replica safe: skipDuplicates prevents P2002 races when
  // multiple Control replicas boot simultaneously.
  await prisma().user.createMany({
    data: [
      {
        id: "local-admin",
        username,
        email,
        emailVerified: true,
        displayName: "Platform Administrator",
        systemRole: "platform_administrator",
        status: "active",
      },
    ],
    skipDuplicates: true,
  });

  const existingAdminCredential = await prisma().authAccount.findUnique({
    where: { providerId_accountId: { providerId: "credential", accountId: "local-admin" } },
    select: { id: true },
  });
  if (!existingAdminCredential) {
    // The initial SQL migration contains an uninitialized local-admin placeholder.
    // Adopt configured identity only for that placeholder, before issuing its first
    // credential. Existing deployments and manually renamed users stay untouched.
    await prisma().user.updateMany({
      where: {
        id: "local-admin",
        username: "admin",
        email: "admin@tasklattice.local",
        displayName: "Local Administrator",
        emailVerified: false,
      },
      data: { username, email, emailVerified: true, displayName: "Platform Administrator" },
    });
    await ensureCredentialAccount("local-admin", password);
  }

  // Built-in local end user (`local-user1`) and default `proj1` role bindings
  // are seeded once by Prisma migration `20261215000000_builtin_users_and_proj1_roles`.
  // Here we only issue its first credential if the migrated user exists — never
  // recreating deleted users or restoring manually revoked roles on restart.
  const builtinUser1 = await prisma().user.findUnique({
    where: { id: BUILTIN_LOCAL_USER1_ID },
    select: { id: true },
  });
  if (builtinUser1) {
    await ensureCredentialAccount(builtinUser1.id, password);
  }
}

export const betterAuthOidcProviderId = corporateSsoProviderId;
