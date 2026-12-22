import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyPassword } from "better-auth/crypto";
import {
  developmentControlConfig,
  getControlConfig,
  setControlConfigForTests,
} from "../config/control-config";
import { createTestPrisma } from "../test/prisma";
import { PlatformSettingsService } from "../../domains/platform/platform-settings-service";
import {
  applyAuthenticationResponseHeaders,
  handleAuthMe,
  publicAuthConfig,
} from "./auth";
import {
  auth,
  authSessionIdleTimeoutSeconds,
  BUILTIN_LOCAL_USER1_ID,
  DEFAULT_SEEDED_PROJECT_ID,
  ensureInitialPlatformAdministrator,
  resetBetterAuthForTests,
  ssoAuth,
} from "./better-auth";
import { betterAuthSessionCookieName } from "./cookies";
import { corporateSsoProviderId } from "./external-role-bindings";
import { handleSsoSignOut } from "./sso-sign-out";
import type { ValidatePlatformSsoSettingsInput } from "@tali/contracts";

async function saveValidatedSecurity(
  service: PlatformSettingsService,
  input: ValidatePlatformSsoSettingsInput,
) {
  const validation = await service.validateSecurity(input);
  return service.updateSecurity(
    { ...input, validationToken: validation.validationToken },
    "admin",
  );
}

function cookieHeader(response: Response): string {
  return (response.headers.get("set-cookie") ?? "")
    .split(/,(?=\s*[^;,]+=)/)
    .map((cookie) => cookie.split(";", 1)[0]?.trim())
    .filter(Boolean)
    .join("; ");
}

async function signIn(password: string, origin = "http://tali.local"): Promise<Response> {
  return (await auth(new Request(origin))).handler(
    new Request(`${origin}/api/auth/sign-in/username`, {
      body: JSON.stringify({
        password,
        rememberMe: true,
        username: "admin",
      }),
      headers: {
        "content-type": "application/json",
        origin,
      },
      method: "POST",
    }),
  );
}

describe("Better Auth platform authentication", () => {
  const db = createTestPrisma();

  beforeEach(async () => {
    globalThis.taliPrisma = db;
    vi.stubEnv("TALI_CONFIG", "/test/control.toml");
    const config = developmentControlConfig();
    config.server.public_urls = ["http://tali.local"];
    config.auth.local.initial_platform_administrator_password = "correct-horse-battery";
    setControlConfigForTests(config);
    resetBetterAuthForTests();
    await db.authSession.deleteMany();
    await db.authAccount.deleteMany();
    await db.platformSettingsRecord.deleteMany();
    await ensureInitialPlatformAdministrator();
  });

  afterEach(() => {
    resetBetterAuthForTests();
    setControlConfigForTests(undefined);
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("signs in with a username and resolves the cookie-backed application principal", async () => {
    const response = await signIn("correct-horse-battery");
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("SameSite=Lax");
    expect(response.headers.get("set-cookie")).toContain(
      `${betterAuthSessionCookieName}=`,
    );
    expect(response.headers.get("set-cookie")).not.toContain(
      "better-auth.session_token=",
    );
    expect(response.headers.get("set-cookie")).toContain(
      `Max-Age=${authSessionIdleTimeoutSeconds}`,
    );

    const request = new Request("http://tali.local/api/v1/auth/me", {
      headers: { cookie: cookieHeader(response) },
    });
    const me = await handleAuthMe(request);
    applyAuthenticationResponseHeaders(request, me);
    expect(me.status).toBe(200);
    expect(me.headers.get("set-cookie")).toContain(
      `${betterAuthSessionCookieName}=`,
    );
    expect(me.headers.get("set-cookie")).toContain(
      `Max-Age=${authSessionIdleTimeoutSeconds}`,
    );
    await expect(me.json()).resolves.toMatchObject({
      identity: { type: "authenticated", userId: "local-admin" },
      user: {
        hasPassword: true,
        id: "local-admin",
        systemRole: "platform_administrator",
        username: "admin",
      },
    });
    await expect(db.authSession.count()).resolves.toBe(1);

    const defaultCookie = cookieHeader(response).replace(
      `${betterAuthSessionCookieName}=`,
      "better-auth.session_token=",
    );
    const defaultCookieMe = await handleAuthMe(
      new Request("http://tali.local/api/v1/auth/me", {
        headers: { cookie: defaultCookie },
      }),
    );
    expect(defaultCookieMe.status).toBe(401);
  });

  it("bootstraps the canonical admin / password development credentials", async () => {
    const config = developmentControlConfig();
    config.server.public_urls = ["http://tali.local"];
    expect(config.auth.local.initial_platform_administrator_username).toBe("admin");
    expect(config.auth.local.initial_platform_administrator_password).toBe("password");

    setControlConfigForTests(config);
    resetBetterAuthForTests();
    await db.authSession.deleteMany();
    await db.authAccount.deleteMany();
    await ensureInitialPlatformAdministrator();

    const response = await signIn("password");
    expect(response.status).toBe(200);
  });

  it("rejects invalid credentials and does not accept the removed bearer-token protocol", async () => {
    const invalid = await signIn("incorrect-password");
    expect(invalid.status).toBe(401);
    expect(await invalid.json()).toMatchObject({ code: "INVALID_USERNAME_OR_PASSWORD" });

    const bearerOnly = await handleAuthMe(
      new Request("http://tali.local/api/v1/auth/me", {
        headers: { authorization: "Bearer legacy.jwt.token" },
      }),
    );
    expect(bearerOnly.status).toBe(401);
  });

  it("bootstraps one scrypt credential without rewriting it on restart", async () => {
    const first = await db.authAccount.findFirstOrThrow({
      where: { providerId: "credential", userId: "local-admin" },
    });
    expect(first.password).toBeTruthy();
    await expect(
      verifyPassword({
        hash: first.password!,
        password: "correct-horse-battery",
      }),
    ).resolves.toBe(true);

    const config = developmentControlConfig();
    config.server.public_urls = ["http://tali.local"];
    config.auth.local.initial_platform_administrator_password = "different-password-value";
    config.auth.local.initial_platform_administrator_username = "replacement-admin";
    config.auth.local.initial_platform_administrator_email = "replacement@example.test";
    setControlConfigForTests(config);
    await ensureInitialPlatformAdministrator();

    const second = await db.authAccount.findUniqueOrThrow({
      where: { id: first.id },
    });
    expect(second.password).toBe(first.password);
    expect(await db.user.findUniqueOrThrow({ where: { id: "local-admin" } })).toMatchObject({ username: "admin" });
  });

  it("adopts the configured identity for an uninitialized migration placeholder", async () => {
    const original = await db.user.findUniqueOrThrow({ where: { id: "local-admin" } });
    try {
      await db.authAccount.deleteMany({ where: { userId: original.id } });
      await db.user.update({ where: { id: original.id }, data: {
        username: "admin", email: "admin@tasklattice.local", displayName: "Local Administrator", emailVerified: false,
      } });
      const config = developmentControlConfig();
      config.server.public_urls = ["http://tali.local"];
      config.auth.local.initial_platform_administrator_username = "configured-admin";
      config.auth.local.initial_platform_administrator_email = "configured@example.test";
      config.auth.local.initial_platform_administrator_password = "configured-test-secret";
      setControlConfigForTests(config);
      resetBetterAuthForTests();
      await ensureInitialPlatformAdministrator();
      expect(await db.user.findUniqueOrThrow({ where: { id: original.id } })).toMatchObject({
        username: "configured-admin", email: "configured@example.test", emailVerified: true,
      });
      const request = new Request("http://tali.local/api/auth/sign-in/username", {
        method: "POST", headers: { "content-type": "application/json", origin: "http://tali.local" },
        body: JSON.stringify({ username: "configured-admin", password: "configured-test-secret" }),
      });
      expect((await (await auth(request)).handler(request)).status).toBe(200);
    } finally {
      await db.authSession.deleteMany();
      await db.authAccount.deleteMany({ where: { userId: original.id } });
      await db.user.update({ where: { id: original.id }, data: {
        username: original.username, email: original.email, displayName: original.displayName, emailVerified: original.emailVerified,
      } });
    }
  });

  it("issues user1 credential matching admin without resurrecting deleted users or revoked roles on restart", async () => {
    await db.project.create({
      data: {
        id: DEFAULT_SEEDED_PROJECT_ID,
        name: "proj1",
        departmentId: "dep1",
        createdBy: "local-admin",
      },
    });
    // Simulate the one-time Prisma migration (`20261215000000_builtin_users_and_proj1_roles`).
    await db.user.create({
      data: {
        id: BUILTIN_LOCAL_USER1_ID,
        username: "user1",
        email: "user1@tasklattice.local",
        displayName: "Project User",
        emailVerified: true,
        systemRole: "user",
        status: "active",
      },
    });
    await db.projectMember.createMany({
      data: [
        { projectId: DEFAULT_SEEDED_PROJECT_ID, userId: "local-admin", role: "admin" },
        { projectId: DEFAULT_SEEDED_PROJECT_ID, userId: BUILTIN_LOCAL_USER1_ID, role: "user" },
      ],
    });
    await db.projectMemberRoleAssignment.createMany({
      data: [
        ...(["admin", "developer", "user", "reviewer", "auditor"] as const).map((role) => ({
          projectId: DEFAULT_SEEDED_PROJECT_ID,
          userId: "local-admin",
          role,
        })),
        { projectId: DEFAULT_SEEDED_PROJECT_ID, userId: BUILTIN_LOCAL_USER1_ID, role: "user" },
      ],
    });
    try {
      // Concurrent boots (multi-replica) succeed without unique constraint races.
      await Promise.all([
        ensureInitialPlatformAdministrator(),
        ensureInitialPlatformAdministrator(),
      ]);

      const signInRequest = new Request("http://tali.local/api/auth/sign-in/username", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://tali.local" },
        body: JSON.stringify({ username: "user1", password: "correct-horse-battery" }),
      });
      const signInResponse = await (await auth(signInRequest)).handler(signInRequest);
      expect(signInResponse.status).toBe(200);

      // Re-running bootstrap with a different configured password does not reset user1's credential.
      const before = await db.authAccount.findUniqueOrThrow({
        where: { providerId_accountId: { providerId: "credential", accountId: BUILTIN_LOCAL_USER1_ID } },
      });
      const config = developmentControlConfig();
      config.server.public_urls = ["http://tali.local"];
      config.auth.local.initial_platform_administrator_password = "different-password-value";
      setControlConfigForTests(config);
      await ensureInitialPlatformAdministrator();
      const after = await db.authAccount.findUniqueOrThrow({ where: { id: before.id } });
      expect(after.password).toBe(before.password);

      // Manually revoking a role or deleting user1 must stay revoked across restarts.
      await db.projectMemberRoleAssignment.deleteMany({
        where: { projectId: DEFAULT_SEEDED_PROJECT_ID, userId: "local-admin", role: "auditor" },
      });
      await db.authSession.deleteMany({ where: { userId: BUILTIN_LOCAL_USER1_ID } });
      await db.authAccount.deleteMany({ where: { userId: BUILTIN_LOCAL_USER1_ID } });
      await db.projectMemberRoleAssignment.deleteMany({ where: { userId: BUILTIN_LOCAL_USER1_ID } });
      await db.projectMember.deleteMany({ where: { userId: BUILTIN_LOCAL_USER1_ID } });
      await db.user.deleteMany({ where: { id: BUILTIN_LOCAL_USER1_ID } });

      await ensureInitialPlatformAdministrator();

      const adminRolesAfter = await db.projectMemberRoleAssignment.findMany({
        where: { projectId: DEFAULT_SEEDED_PROJECT_ID, userId: "local-admin" },
        select: { role: true },
      });
      expect(adminRolesAfter.map((row) => row.role)).not.toContain("auditor");
      await expect(
        db.user.findUnique({ where: { id: BUILTIN_LOCAL_USER1_ID } }),
      ).resolves.toBeNull();
    } finally {
      await db.authSession.deleteMany({ where: { userId: BUILTIN_LOCAL_USER1_ID } });
      await db.authAccount.deleteMany({ where: { userId: BUILTIN_LOCAL_USER1_ID } });
      await db.projectMemberRoleAssignment.deleteMany({ where: { projectId: DEFAULT_SEEDED_PROJECT_ID } });
      await db.projectMember.deleteMany({ where: { projectId: DEFAULT_SEEDED_PROJECT_ID } });
      await db.departmentMember.deleteMany({ where: { userId: BUILTIN_LOCAL_USER1_ID } });
      await db.project.deleteMany({ where: { id: DEFAULT_SEEDED_PROJECT_ID } });
      await db.user.deleteMany({ where: { id: BUILTIN_LOCAL_USER1_ID } });
    }
  });

  it("publishes enabled login methods without exposing Better Auth secrets", async () => {
    const discoveryFetch = vi.fn(async (input: string | URL | Request) => new Response(JSON.stringify(
      String(input).endsWith("/jwks")
        ? { keys: [{ kid: "signing-key", kty: "RSA" }] }
        : {
            issuer: "https://identity.example/realms/agents",
            authorization_endpoint: "https://identity.example/authorize",
            token_endpoint: "https://identity.example/token",
            jwks_uri: "https://identity.example/jwks",
          },
    ), { status: 200 })) as unknown as typeof fetch;
    await saveValidatedSecurity(new PlatformSettingsService(db, discoveryFetch), {
      localAuthenticationEnabled: true,
      sso: {
        clientId: "tali",
        clientSecret: { action: "replace", value: "provider-secret" },
        displayName: "Example ID",
        enabled: true,
        issuer: "https://identity.example/realms/agents",
      },
    });

    expect(await publicAuthConfig()).toEqual({
      authRequired: true,
      developmentDefaults: false,
      localEnabled: true,
      mode: "local-sso",
      providerName: "Example ID",
      ssoEnabled: true,
    });
    expect(JSON.stringify(await publicAuthConfig())).not.toContain("provider-secret");
    expect(JSON.stringify(await publicAuthConfig())).not.toContain(
      developmentControlConfig().auth.secret,
    );
  });

  it("refreshes the authentication provider after the shared settings revision changes", async () => {
    const discoveryFetch = vi.fn(async (input: string | URL | Request) => new Response(JSON.stringify(
      String(input).endsWith("/jwks")
        ? { keys: [{ kid: "signing-key", kty: "RSA" }] }
        : {
            issuer: "https://identity.example",
            authorization_endpoint: "https://identity.example/authorize",
            token_endpoint: "https://identity.example/token",
            jwks_uri: "https://identity.example/jwks",
          },
    ), { status: 200 })) as unknown as typeof fetch;
    vi.stubGlobal("fetch", discoveryFetch);
    const settings = new PlatformSettingsService(db, discoveryFetch);
    const before = await ssoAuth(new Request("http://tali.local"));

    await saveValidatedSecurity(settings, {
      localAuthenticationEnabled: true,
      sso: {
        clientId: "online-client",
        clientSecret: { action: "replace", value: "online-secret" },
        displayName: "Online SSO",
        enabled: true,
        issuer: "https://identity.example",
      },
    });

    expect(await publicAuthConfig()).toEqual({
      authRequired: true,
      developmentDefaults: false,
      localEnabled: true,
      mode: "local-sso",
      providerName: "Online SSO",
      ssoEnabled: true,
    });
    expect(JSON.stringify(await publicAuthConfig())).not.toContain("online-secret");
    const reconfigured = await ssoAuth(new Request("http://tali.local"));
    expect(reconfigured).not.toBe(before);
    await reconfigured.api.getSession({ headers: new Headers() });
    getControlConfig().server.public_urls.push("https://relay.example");
    for (const origin of ["https://relay.example", "http://tali.local"]) {
      const request = new Request(`${origin}/api/auth/sign-in/social`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ provider: "corporate-sso", callbackURL: `${origin}/proj1`, disableRedirect: true }),
      });
      const response = await (await ssoAuth(request)).handler(request);
      expect(response.status).toBe(200);
      const authorization = new URL((await response.json()).url);
      expect(authorization.searchParams.get("redirect_uri")).toBe(`${origin}/api/auth/callback/corporate-sso`);
    }
  });

  it("clears the Relay session and returns the OIDC Provider logout URL", async () => {
    const issuer = "https://identity.example/realms/tali";
    const discoveryFetchMock = vi.fn(async (
      input: string | URL | Request,
      _init?: RequestInit,
    ) => {
      if (String(input) === `${issuer}/revoke`) {
        return new Response(null, { status: 204 });
      }
      if (String(input) === `${issuer}/jwks`) {
        return new Response(JSON.stringify({
          keys: [{ kid: "signing-key", kty: "RSA" }],
        }), { status: 200 });
      }
      return new Response(JSON.stringify({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        end_session_endpoint: `${issuer}/logout`,
        revocation_endpoint: `${issuer}/revoke`,
        id_token_signing_alg_values_supported: ["RS256"],
      }), { status: 200 });
    });
    const discoveryFetch = discoveryFetchMock as unknown as typeof fetch;
    vi.stubGlobal("fetch", discoveryFetch);
    await saveValidatedSecurity(new PlatformSettingsService(db, discoveryFetch), {
      localAuthenticationEnabled: true,
      sso: {
        clientId: "tali-control-plane",
        clientSecret: { action: "replace", value: "provider-secret" },
        displayName: "Example ID",
        enabled: true,
        issuer,
      },
    });
    const idToken = "header.payload.signature";
    const refreshToken = "refresh-token-value";
    const origin = "http://alternate.tali.local";
    getControlConfig().server.public_urls.push(origin);
    const sso = await ssoAuth(new Request(origin));
    const context = await sso.$context;
    const account = await context.internalAdapter.createAccount({
      id: "local-admin-sso-account",
      accountId: "external-local-admin",
      providerId: corporateSsoProviderId,
      userId: "local-admin",
      idToken,
      refreshToken,
    });
    expect(await db.authAccount.findUnique({ where: { id: account.id } }))
      .toMatchObject({ issuer, providerId: corporateSsoProviderId });
    const signedIn = await signIn("correct-horse-battery", origin);

    const response = await handleSsoSignOut(
      new Request(`${origin}/api/auth/sign-out`, {
        body: JSON.stringify({
          callbackURL: "/login",
          disableRedirect: true,
        }),
        headers: {
          "content-type": "application/json",
          cookie: cookieHeader(signedIn),
          origin,
        },
        method: "POST",
      }),
      sso,
      db,
      discoveryFetch,
    );

    expect(response.status).toBe(200);
    const payload = await response.json() as {
      redirect?: boolean;
      success: boolean;
      url?: string;
    };
    expect(payload).toMatchObject({ success: true, redirect: false });
    const logoutUrl = new URL(payload.url!);
    expect(logoutUrl.origin + logoutUrl.pathname).toBe(`${issuer}/logout`);
    expect(logoutUrl.searchParams.get("id_token_hint")).toBe(idToken);
    expect(logoutUrl.searchParams.get("client_id")).toBe("tali-control-plane");
    expect(logoutUrl.searchParams.get("post_logout_redirect_uri")).toBe(
      `${origin}/login`,
    );
    await expect(db.authSession.count()).resolves.toBe(0);
    expect(response.headers.get("set-cookie")).toContain(
      `${betterAuthSessionCookieName}=`,
    );
    const revokeCall = discoveryFetchMock.mock.calls.find(
      ([input]) => String(input) === `${issuer}/revoke`,
    );
    expect(revokeCall).toBeDefined();
    const revokeBody = revokeCall?.[1]?.body as URLSearchParams;
    expect(revokeBody.get("token")).toBe(refreshToken);
    expect(revokeBody.get("token_type_hint")).toBe("refresh_token");
    expect(revokeBody.get("client_id")).toBe("tali-control-plane");
    const clearedAccount = await db.authAccount.findUnique({
      where: { id: "local-admin-sso-account" },
    });
    expect(clearedAccount).toMatchObject({
      accessToken: null,
      idToken: null,
      refreshToken: null,
    });
  });

  it("keeps Local authentication available when OIDC discovery is offline", async () => {
    const discoveryFetch = vi.fn(async (input: string | URL | Request) => new Response(JSON.stringify(
      String(input).endsWith("/jwks")
        ? { keys: [{ kid: "signing-key", kty: "RSA" }] }
        : {
            issuer: "https://identity.example",
            authorization_endpoint: "https://identity.example/authorize",
            token_endpoint: "https://identity.example/token",
            jwks_uri: "https://identity.example/jwks",
          },
    ), { status: 200 })) as unknown as typeof fetch;
    await saveValidatedSecurity(new PlatformSettingsService(db, discoveryFetch), {
      localAuthenticationEnabled: true,
      sso: {
        clientId: "online-client",
        clientSecret: { action: "replace", value: "online-secret" },
        displayName: "Online SSO",
        enabled: true,
        issuer: "https://identity.example",
      },
    });
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("identity provider offline");
    }));

    const sso = await ssoAuth(new Request("http://tali.local"));
    const unavailable = await sso.handler(new Request(
      "http://tali.local/api/auth/sign-in/social",
      {
        body: JSON.stringify({
          callbackURL: "/proj1",
          provider: "corporate-sso",
        }),
        headers: {
          "content-type": "application/json",
          origin: "http://tali.local",
        },
        method: "POST",
      },
    ));
    expect(unavailable.status).toBe(404);
    await expect(unavailable.json()).resolves.toMatchObject({ code: "PROVIDER_NOT_FOUND" });

    await expect(signIn("correct-horse-battery")).resolves.toMatchObject({
      status: 200,
    });
  });

  it("keeps sessions and callbacks on each requested origin with scheme-appropriate cookies", async () => {
    getControlConfig().server.public_urls = ["http://tali.local", "https://relay.example"];
    for (const origin of ["https://relay.example", "http://tali.local", "https://relay.example"]) {
      const request = new Request(`${origin}/api/auth/sign-in/username`, {
        method: "POST",
        headers: { "content-type": "application/json", origin },
        body: JSON.stringify({ username: "admin", password: "correct-horse-battery", callbackURL: `${origin}/proj1` }),
      });
      const instance = await auth(request);
      const response = await instance.handler(request);
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ url: `${origin}/proj1` });
      const cookie = response.headers.get("set-cookie")!;
      expect(cookie.includes("; Secure")).toBe(origin.startsWith("https:"));
      expect(cookie.includes("__Secure-tali-relay.session_token")).toBe(origin.startsWith("https:"));
      expect(cookie).not.toContain("Domain=");
      const me = await handleAuthMe(new Request(`${origin}/api/v1/auth/me`, { headers: { cookie: cookieHeader(response) } }));
      expect(me.status).toBe(200);
    }
    await expect(auth(new Request("https://attacker.example"))).rejects.toThrow();
  });

  it("rejects authentication without an allowed request origin", async () => {
    const config = developmentControlConfig();
    config.server.public_urls = [];
    setControlConfigForTests(config);
    resetBetterAuthForTests();
    // Control owns this failure now: one resolver, one message, one status.
    await expect(auth(new Request("http://tali.local"))).rejects.toThrow(
      "Request origin is not in server.public_urls",
    );
    await expect(auth(new Request("http://tali.local"))).rejects.toMatchObject({
      status: 403,
      code: "CONTROL_ORIGIN_FORBIDDEN",
    });
  });
});
