import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "smol-toml";
import { z } from "zod";
import {
  DEFAULT_SSO_GROUP_PREFIX,
  normalizeSsoGroupPrefix,
  resolveExternalRoleId,
  ssoGroupPrefixSchema,
} from "@tali/contracts";

const defaultRuntimeNamespacesConfig = {
  enabled: false,
  cluster_id: "in-cluster",
};

const runtimeNamespacesConfigSchema = z.object({
  enabled: z.boolean(),
  cluster_id: z.string().trim().min(1).max(120),
});

const staticSsoRoleBindingConfigSchema = z
  .object({
    group: z.string().trim().min(1).max(1_024).refine(
      (value) => !/[\u0000-\u001F\u007F]/.test(value),
      "Static SSO Group name cannot contain control characters.",
    ),
    scope: z.enum(["PLATFORM", "DEPARTMENT", "PROJECT"]),
    department: z.string().trim().max(80).optional(),
    project: z.string().trim().max(80).optional(),
    role: z.string().trim().min(1).max(80),
    enabled: z.boolean().default(true),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.scope === "PLATFORM" && (value.department || value.project)) {
      context.addIssue({
        code: "custom",
        path: ["scope"],
        message: "Platform static SSO bindings cannot specify department or project.",
      });
    }
    if (value.scope === "DEPARTMENT" && !value.department) {
      context.addIssue({
        code: "custom",
        path: ["department"],
        message: "Department static SSO bindings require a department name.",
      });
    }
    if (value.scope === "PROJECT" && !value.project) {
      context.addIssue({
        code: "custom",
        path: ["project"],
        message: "Project static SSO bindings require a project name.",
      });
    }
    if (!resolveExternalRoleId(value.scope, value.role)) {
      context.addIssue({
        code: "custom",
        path: ["role"],
        message: `Unsupported role "${value.role}" for ${value.scope} static SSO binding.`,
      });
    }
  })
  .transform((value) => ({
    ...value,
    roleId: resolveExternalRoleId(value.scope, value.role)!,
  }));

export type StaticSsoRoleBindingConfig = z.infer<typeof staticSsoRoleBindingConfigSchema>;

const ssoAuthConfigSchema = z
  .object({
    group_prefix: ssoGroupPrefixSchema.default(DEFAULT_SSO_GROUP_PREFIX),
    static_role_bindings: z.array(staticSsoRoleBindingConfigSchema).max(500).default([]),
  })
  .strict()
  .transform((value) => ({
    ...value,
    group_prefix: normalizeSsoGroupPrefix(value.group_prefix),
  }));

const localAuthConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    initial_platform_administrator_username: z.string().trim().min(1),
    initial_platform_administrator_email: z.string().email(),
    initial_platform_administrator_password: z.string().min(1).max(128),
  })
  .strict();

const memoryConfig = z
  .object({
    enabled: z.boolean().default(true),
    projectAllowlist: z.array(z.string().min(1)).default([]),
    baseUrl: z.string().url().default("http://localhost:8888"),
    apiKey: z.string().default(""),
    routerToken: z.string().default(""),
    embeddingDimensions: z.number().int().positive().default(1536),
    recallTimeoutMs: z.number().int().min(100).max(8000).default(1500),
  })
  .strict();

const publicOriginSchema = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      !url.host.includes("*") &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    );
  }, "Public URLs must be HTTP(S) origins without credentials, paths, queries or fragments.")
  .transform((value) => new URL(value).origin);

const controlConfigSchema = z
  .object({
    schema_version: z.literal(1),
    server: z
      .object({
        public_urls: z.array(publicOriginSchema).min(1),
        trust_proxy_headers: z.boolean().default(false),
        internal_url: z.string().url().optional(),
        internal_url_managed: z.boolean().default(false),
      })
      .strict(),
    database: z.object({
      url: z.string().trim().min(1),
    }),
    auth: z
      .object({
        secret: z.string().min(32),
        local: localAuthConfigSchema,
        sso: ssoAuthConfigSchema.prefault({}),
      })
      .superRefine((value, context) => {
        if (
          value.local.enabled &&
          (!value.local.initial_platform_administrator_username ||
            !value.local.initial_platform_administrator_email ||
            !value.local.initial_platform_administrator_password)
        ) {
          context.addIssue({
            code: "custom",
            path: ["local"],
            message:
              "Local authentication requires the initial Platform Administrator username, email, and password.",
          });
        }
      }),
    // Bootstrap only: persisted Platform Settings remain authoritative.
    runner: z
      .object({
        url: z.string().url(),
        token: z.string().min(1),
      })
      .optional(),
    litellm: z
      .object({
        url: z.string().url(),
        master_key: z.string(),
      })
      .optional(),
    memory: memoryConfig.prefault({}),
    metrics: z
      .object({ token: z.string().default("") })
      .strict()
      .prefault({}),
    runtime_namespaces: runtimeNamespacesConfigSchema.default(
      defaultRuntimeNamespacesConfig,
    ),
    demo_agents: z.object({
      image: z.string().trim().min(1).default("ghcr.io/tasklattice/tali-builtin-agent:dev"),
      imagePullPolicy: z.enum(["Always", "IfNotPresent", "Never"]).default("IfNotPresent"),
      imagePullSecrets: z.array(z.object({ name: z.string().min(1) }).strict()).default([]),
    }).strict().prefault({}),
    service_api: z.object({
      control_plane_mcp_token: z.string().trim().default(""),
    }).strict().prefault({}),
    builtin_mcp_servers: z.array(
      z.object({
        id: z.string().trim().min(1),
        name: z.string().trim().min(1),
        alias: z.string().trim().min(1),
        description: z.string().trim().default(""),
        category: z.string().trim().default("Operations"),
        endpoint: z.string().trim().url(),
        auth_type: z.enum(["none", "bearer_token", "api_key", "basic", "authorization"]).default("none"),
        auth_reference: z.string().trim().default(""),
        internal_network_only: z.boolean().default(true),
      }).strict(),
    ).default([]),
  })
  .strict();

export type ControlConfig = z.infer<typeof controlConfigSchema>;

declare global {
  var taliControlConfig: ControlConfig | undefined;
}

const developmentConfig: ControlConfig = controlConfigSchema.parse({
  schema_version: 1,
  server: {
    public_urls: ["http://localhost:5173"],
    internal_url: "http://localhost:5173",
  },
  database: {
    url: "postgresql://tali:development@127.0.0.1:5432/tali",
  },
  auth: {
    secret: "tali-local-development-secret-32-chars",
    local: {
      enabled: true,
      initial_platform_administrator_username: "admin",
      initial_platform_administrator_email: "admin@tasklattice.local",
      initial_platform_administrator_password: "password",
    },
  },
  runner: {
    url: "http://127.0.0.1:9090",
    token: "local-dev-token",
  },
  litellm: {
    url: "http://127.0.0.1:4000",
    master_key: "",
  },
  runtime_namespaces: defaultRuntimeNamespacesConfig,
});

export function getControlConfig(): ControlConfig {
  if (globalThis.taliControlConfig) {
    return globalThis.taliControlConfig;
  }
  const path = controlConfigPath();
  if (!path) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "TALI_CONFIG must point to the Control Plane TOML file in production.",
      );
    }
    globalThis.taliControlConfig = structuredClone(developmentConfig);
    return globalThis.taliControlConfig;
  }
  const config = readControlConfigFile(path);
  globalThis.taliControlConfig = config;
  return config;
}

function readControlConfigFile(path: string): ControlConfig {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(
      `Unable to read TaskLattice Relay configuration at ${path}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }
  const result = controlConfigSchema.safeParse(parse(raw));
  if (!result.success) {
    throw new Error(
      `Invalid TaskLattice Relay configuration at ${path}: ${z.prettifyError(result.error)}`,
    );
  }
  return result.data;
}

/** Sections Control can adopt without restarting; everything else needs a rollout. */
const reloadableSections = new Set<keyof ControlConfig>(["server"]);

declare global {
  var taliControlConfigRevision: number | undefined;
}

export interface ControlConfigReloadResult {
  /** Top-level sections whose value differs from the applied configuration. */
  changed: string[];
  error?: string;
  /** Changed sections that can only take effect in a new Pod. */
  requiresRestart: string[];
  revision: number;
  state: "applied" | "deferred" | "invalid" | "unchanged";
}

export function controlConfigPath(): string | null {
  const configured = process.env.TALI_CONFIG;
  return configured ? resolve(configured) : null;
}

function changedSections(current: ControlConfig, next: ControlConfig): string[] {
  const keys = new Set<string>([
    ...Object.keys(current),
    ...Object.keys(next),
  ]);
  return [...keys].filter((key) =>
    JSON.stringify((current as Record<string, unknown>)[key])
    !== JSON.stringify((next as Record<string, unknown>)[key]));
}

/**
 * Re-read the mounted configuration file and adopt it when that is safe.
 *
 * The mounted Secret updates in place without restarting anything, so a process
 * that only reads it at boot keeps serving a stale origin contract. The `server`
 * section is reloaded live; a file that also changes anything else is left
 * unapplied as a whole, because half-applying a database URL or auth secret
 * would be worse than waiting for the rollout.
 */
export function reloadControlConfig(): ControlConfigReloadResult {
  const revision = globalThis.taliControlConfigRevision ?? 0;
  const path = controlConfigPath();
  if (!path) return { changed: [], requiresRestart: [], revision, state: "unchanged" };

  let next: ControlConfig;
  try {
    next = readControlConfigFile(path);
  } catch (error) {
    return {
      changed: [],
      error: error instanceof Error ? error.message : "unknown error",
      requiresRestart: [],
      revision,
      state: "invalid",
    };
  }

  let current: ControlConfig;
  try {
    current = getControlConfig();
  } catch {
    // Boot never had a usable file; adopt this one.
    current = next;
  }
  const changed = changedSections(current, next);
  if (!changed.length) {
    return { changed, requiresRestart: [], revision, state: "unchanged" };
  }
  const requiresRestart = changed.filter(
    (section) => !reloadableSections.has(section as keyof ControlConfig),
  );
  if (requiresRestart.length) {
    return { changed, requiresRestart, revision, state: "deferred" };
  }
  globalThis.taliControlConfig = next;
  globalThis.taliControlConfigRevision = revision + 1;
  return { changed, requiresRestart: [], revision: revision + 1, state: "applied" };
}

export function controlConfigStatus(): { revision: number; source: "development" | "file" } {
  return {
    revision: globalThis.taliControlConfigRevision ?? 0,
    source: controlConfigPath() ? "file" : "development",
  };
}

export function setControlConfigForTests(
  config: ControlConfig | undefined,
): void {
  globalThis.taliControlConfig = config;
  // Tests install a configuration as the baseline for reload assertions.
  globalThis.taliControlConfigRevision = undefined;
}

export function developmentControlConfig(): ControlConfig {
  return structuredClone(developmentConfig);
}
