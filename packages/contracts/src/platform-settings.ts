import { z } from "zod";
import {
  builtinProjectRoleIds,
  departmentRoleIds,
  externalRoleIds,
  normalizeSsoGroupPrefix,
  platformRoleIds,
  type ExternalRoleId,
  type ProjectMembershipRole,
} from "./authorization.js";
import { departmentIdSchema, departmentNameSchema } from "./organization.js";
import { agentPlatformIds, type AgentPlatformId } from "./agent-platforms.js";
import { providerKinds } from "./providers-and-models.js";
import { isHttpUrl } from "./shared-schemas.js";

export const platformSettingsSections = [
  "departments",
  "people",
  "project-roles",
  "infrastructure",
  "runtime",
  "sandbox",
  "model-providers",
  "security",
  "email",
] as const;

const optionalContainerImageSchema = z.string().trim().min(3).max(500)
  .regex(/^\S+$/, "Container image references cannot contain whitespace.")
  .nullable();

const runtimeImageShape = Object.fromEntries(
  agentPlatformIds.map((id) => [id, optionalContainerImageSchema]),
) as Record<AgentPlatformId, typeof optionalContainerImageSchema>;

const optionalSandboxCpuSchema = z.string().trim().min(1).max(32).regex(
  /^(?:[1-9]\d*m|[1-9]\d*(?:\.\d+)?|0\.\d+)$/,
  "CPU must be a positive Kubernetes quantity such as 500m, 1, or 1.5.",
).nullable();

const optionalSandboxMemorySchema = z.string().trim().min(1).max(32).regex(
  /^[1-9]\d*(?:\.\d+)?(?:Ki|Mi|Gi|Ti|K|M|G|T)?$/,
  "Memory must be a positive Kubernetes quantity such as 512Mi or 2Gi.",
).nullable();

export const updatePlatformSettingsSchema = z.object({
  runtimeImages: z.object(runtimeImageShape).strict(),
  sandbox: z.object({
    cpu: optionalSandboxCpuSchema,
    memory: optionalSandboxMemorySchema,
  }).strict(),
  runtimePolicy: z.object({
    namespaceDeletionTimeoutSeconds: z.number().int().min(10).max(1_800),
  }).strict(),
  enabledProviderKinds: z.array(z.enum(providerKinds)).max(providerKinds.length),
}).strict().superRefine((value, context) => {
  if (new Set(value.enabledProviderKinds).size !== value.enabledProviderKinds.length) {
    context.addIssue({
      code: "custom",
      path: ["enabledProviderKinds"],
      message: "Each enabled Provider can appear only once.",
    });
  }
});

export type UpdatePlatformSettingsInput = z.infer<typeof updatePlatformSettingsSchema>;
export type PlatformSettingsSection = (typeof platformSettingsSections)[number];

export const platformClientSecretUpdateSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preserve") }).strict(),
  z.object({ action: z.literal("replace"), value: z.string().min(1).max(4_096) }).strict(),
  z.object({ action: z.literal("clear") }).strict(),
]);

export const ssoGroupPrefixSchema = z.string()
  .transform((value) => normalizeSsoGroupPrefix(value))
  .pipe(
    z.string()
      .max(64, "Group prefix must contain at most 64 characters.")
      .refine(
        (value) => value === "" || /^[A-Za-z0-9][A-Za-z0-9_-]*_$/.test(value),
        "Group prefix must start with a letter or number and contain only letters, numbers, hyphens, or underscores.",
      ),
  );

const platformSsoSettingsSchema = z.object({
  clientId: z.string().trim().max(500),
  clientSecret: platformClientSecretUpdateSchema,
  displayName: z.string().trim().max(80),
  enabled: z.boolean(),
  groupClaim: z.string().trim().min(1).max(200).regex(
    /^[A-Za-z0-9_.:-]+$/,
    "Group claim may contain letters, numbers, dots, underscores, colons, and hyphens.",
  ).optional(),
  groupPrefix: ssoGroupPrefixSchema.optional(),
  issuer: z.string().trim().max(2_000),
}).strict().superRefine((value, context) => {
  if (!value.enabled) return;
  for (const [field, label] of [
    ["displayName", "Display name"],
    ["clientId", "Client ID"],
  ] as const) {
    if (!value[field]) {
      context.addIssue({
        code: "custom",
        path: [field],
        message: `${label} is required when SSO is enabled.`,
      });
    }
  }
  if (!isHttpUrl(value.issuer)) {
    context.addIssue({
      code: "custom",
      path: ["issuer"],
      message: "A valid OIDC issuer URL is required when SSO is enabled.",
    });
  }
});

export const validatePlatformSecuritySettingsSchema = z.object({
  localAuthenticationEnabled: z.boolean(),
  sso: platformSsoSettingsSchema,
}).strict();

export const updatePlatformSecuritySettingsSchema =
  validatePlatformSecuritySettingsSchema.extend({
    validationToken: z.string().min(20).max(2_000),
  }).strict();

export type UpdatePlatformSecuritySettingsInput = z.infer<
  typeof updatePlatformSecuritySettingsSchema
>;

export const externalRoleBindingScopes = [
  "PLATFORM",
  "DEPARTMENT",
  "PROJECT",
] as const;

export type ExternalRoleBindingScope =
  (typeof externalRoleBindingScopes)[number];

export const externalRoleBindingInputSchema = z.object({
  id: z.uuid().optional(),
  enabled: z.boolean(),
  group: z.string().trim().min(1, "SSO Group name is required.").max(1_024).refine(
    (value) => !/[\u0000-\u001F\u007F]/.test(value),
    "SSO Group name cannot contain control characters.",
  ),
  scope: z.enum(externalRoleBindingScopes),
  departmentId: departmentIdSchema.nullable(),
  projectId: departmentIdSchema.nullable(),
  roleId: z.enum(externalRoleIds),
}).strict().superRefine((value, context) => {
  if (value.scope === "PLATFORM") {
    if (value.departmentId !== null || value.projectId !== null) {
      context.addIssue({
        code: "custom",
        path: ["scope"],
        message: "Platform bindings cannot target a Department or Project.",
      });
    }
    if (!platformRoleIds.includes(value.roleId as (typeof platformRoleIds)[number])) {
      context.addIssue({
        code: "custom",
        path: ["roleId"],
        message: "Select a Platform role for a Platform binding.",
      });
    }
  }
  if (value.scope === "DEPARTMENT") {
    if (!value.departmentId || value.projectId !== null) {
      context.addIssue({
        code: "custom",
        path: ["departmentId"],
        message: "Department bindings require one Department and no Project.",
      });
    }
    if (!departmentRoleIds.includes(value.roleId as (typeof departmentRoleIds)[number])) {
      context.addIssue({
        code: "custom",
        path: ["roleId"],
        message: "Select a Department role for a Department binding.",
      });
    }
  }
  if (value.scope === "PROJECT") {
    if (!value.departmentId || !value.projectId) {
      context.addIssue({
        code: "custom",
        path: ["projectId"],
        message: "Project bindings require both a Department and Project.",
      });
    }
    if (!builtinProjectRoleIds.includes(value.roleId as (typeof builtinProjectRoleIds)[number])) {
      context.addIssue({
        code: "custom",
        path: ["roleId"],
        message: "Select a Project role for a Project binding.",
      });
    }
  }
});

export const replaceExternalRoleBindingsSchema = z.object({
  bindings: z.array(externalRoleBindingInputSchema).max(500),
}).strict().superRefine((value, context) => {
  const keys = new Set<string>();
  value.bindings.forEach((binding, index) => {
    const key = [
      binding.group,
      binding.scope,
      binding.departmentId ?? "",
      binding.projectId ?? "",
      binding.roleId,
    ].join("\u0000");
    if (keys.has(key)) {
      context.addIssue({
        code: "custom",
        path: ["bindings", index],
        message: "This Group, scope, target, and role binding is duplicated.",
      });
    }
    keys.add(key);
  });
});

export type ExternalRoleBindingInput = z.infer<typeof externalRoleBindingInputSchema>;
export type ReplaceExternalRoleBindingsInput = z.infer<typeof replaceExternalRoleBindingsSchema>;

export const validatePlatformSsoSettingsSchema = validatePlatformSecuritySettingsSchema;
export type ValidatePlatformSsoSettingsInput = z.infer<typeof validatePlatformSsoSettingsSchema>;

export interface PlatformSsoValidationView {
  authorizationEndpoint?: string;
  discoveryUrl?: string;
  expiresAt: string;
  issuer?: string;
  jwksUri?: string;
  localCredentialReady: boolean;
  signingKeyCount: number;
  tokenEndpoint?: string;
  validatedAt: string;
  validationToken: string;
}

export interface PlatformSecuritySettingsView {
  canEditOnline: boolean;
  configurationError: string | null;
  localAuthenticationEnabled: boolean;
  sso: {
    callbackUrls: string[];
    clientId: string;
    clientSecretConfigured: boolean;
    displayName: string;
    enabled: boolean;
    groupClaim: string;
    groupPrefix: string;
    issuer: string;
    roleBindings: ExternalRoleBindingView[];
  };
}

export type ExternalRoleBindingSource = "DATABASE" | "CONFIG";

export interface ExternalRoleBindingView {
  id: string;
  enabled: boolean;
  group: string;
  scope: ExternalRoleBindingScope;
  departmentId: string | null;
  departmentName: string | null;
  projectId: string | null;
  projectName: string | null;
  roleId: ExternalRoleId;
  source?: ExternalRoleBindingSource;
  lastMatchedAt: string | null;
}

const platformEmailConnectionFields = {
  password: platformClientSecretUpdateSchema,
  port: z.number().int().min(1).max(65_535),
  secure: z.boolean(),
  username: z.string().trim().max(500),
};

export const updatePlatformEmailSettingsSchema = z.object({
  ...platformEmailConnectionFields,
  enabled: z.boolean(),
  fromAddress: z.string().trim().max(320),
  fromName: z.string().trim().min(1).max(120),
  host: z.string().trim().max(500),
  replyTo: z.string().trim().max(320),
}).strict().superRefine((value, context) => {
  if (!value.enabled) return;
  if (!value.host) {
    context.addIssue({
      code: "custom",
      path: ["host"],
      message: "SMTP host is required when email delivery is enabled.",
    });
  }
  if (!z.email().safeParse(value.fromAddress).success) {
    context.addIssue({
      code: "custom",
      path: ["fromAddress"],
      message: "A valid From address is required when email delivery is enabled.",
    });
  }
  if (value.replyTo && !z.email().safeParse(value.replyTo).success) {
    context.addIssue({
      code: "custom",
      path: ["replyTo"],
      message: "Reply-to must be a valid email address.",
    });
  }
});

export type UpdatePlatformEmailSettingsInput = z.infer<typeof updatePlatformEmailSettingsSchema>;

export const validatePlatformEmailSettingsSchema = z.object({
  ...platformEmailConnectionFields,
  host: z.string().trim().min(1, "SMTP host is required.").max(500),
}).strict();

export type ValidatePlatformEmailSettingsInput = z.infer<typeof validatePlatformEmailSettingsSchema>;

export interface PlatformEmailValidationView {
  authentication: "authenticated" | "not_required";
  host: string;
  port: number;
  secure: boolean;
  validatedAt: string;
}

export interface PlatformEmailSettingsView {
  configurationError: string | null;
  enabled: boolean;
  fromAddress: string;
  fromName: string;
  host: string;
  passwordConfigured: boolean;
  port: number;
  replyTo: string;
  secure: boolean;
  username: string;
}

const platformInfrastructureSecretSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("preserve") }).strict(),
  z.object({ action: z.literal("replace"), value: z.string().min(1).max(4_096) }).strict(),
]);

const platformRuntimeNamespacesSchema = z.object({
  enabled: z.boolean(),
  clusterId: z.string().trim().min(1).max(120),
}).strict();

const httpUrlSchema = (label: string) =>
  z.string().trim().url().refine(isHttpUrl, `${label} must use HTTP or HTTPS.`);

export const validatePlatformInfrastructureSettingsSchema = z.object({
  controlInternalUrl: httpUrlSchema("Control internal URL"),
  runner: z.object({
    url: httpUrlSchema("Runner URL"),
    token: platformInfrastructureSecretSchema,
  }).strict(),
  litellm: z.object({
    url: httpUrlSchema("LiteLLM URL"),
    masterKey: platformInfrastructureSecretSchema,
  }).strict(),
  runtimeNamespaces: platformRuntimeNamespacesSchema,
}).strict();

export const updatePlatformInfrastructureSettingsSchema =
  validatePlatformInfrastructureSettingsSchema.extend({
    validationToken: z.string().min(20).max(2_000),
  }).strict();

export type ValidatePlatformInfrastructureSettingsInput = z.infer<
  typeof validatePlatformInfrastructureSettingsSchema
>;
export type UpdatePlatformInfrastructureSettingsInput = z.infer<
  typeof updatePlatformInfrastructureSettingsSchema
>;

export interface PlatformInfrastructureSettingsView {
  controlInternalUrl: string;
  controlInternalUrlManaged?: boolean;
  runner: {
    url: string;
    tokenConfigured: boolean;
  };
  litellm: {
    url: string;
    masterKeyConfigured: boolean;
  };
  runtimeNamespaces: {
    enabled: boolean;
    clusterId: string;
  };
}

export interface PlatformInfrastructureValidationView {
  control: { ok: true };
  runner: { ok: true; mode: string };
  litellm: { ok: true; version?: string };
  runtimeNamespaces: { ok: true; existingTargetCount: number };
  expiresAt: string;
  validatedAt: string;
  validationToken: string;
}

export const createPlatformDepartmentSchema = z.object({
  administratorUserId: z.string().trim().min(1),
  description: z.string().trim().max(500).nullable(),
  name: departmentNameSchema,
}).strict();

export type CreatePlatformDepartmentInput = z.infer<typeof createPlatformDepartmentSchema>;

export interface PlatformSettingsView extends UpdatePlatformSettingsInput {
  infrastructure: PlatformInfrastructureSettingsView;
  effectiveRuntimeImages: Record<AgentPlatformId, string>;
  effectiveSandbox: {
    cpu: string;
    memory: string;
  };
  sandboxRuntime: {
    available: boolean;
    provider: "openshell";
    mode?: string;
    gatewayEndpoint?: string;
    workspace?: string;
    serviceBaseUrl?: string;
    kubernetesServiceCidrs?: string[];
    gatewayImage?: string;
    supervisorImage?: string;
    defaultImage?: string;
    defaultImagePullPolicy?: string;
    tlsDisabled?: boolean;
  };
  runtimeStatus: {
    available: boolean;
    mode?: string;
  };
  security: PlatformSecuritySettingsView;
  email: PlatformEmailSettingsView;
  revision: number;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface PlatformPersonView {
  departments: Array<{
    id: string;
    name: string;
    role: "administrator" | "member";
    status: "active" | "suspended";
  }>;
  displayName: string;
  email: string;
  id: string;
  projects: Array<{
    activeRole: ProjectMembershipRole;
    departmentId: string;
    departmentName: string;
    id: string;
    name: string;
    roles: ProjectMembershipRole[];
  }>;
  status: "active" | "disabled";
  systemRole: "user" | "platform_administrator";
}

export interface PlatformPeopleView {
  data: PlatformPersonView[];
  filters: {
    departments: Array<{ id: string; name: string }>;
    projects: Array<{
      departmentId: string;
      departmentName: string;
      id: string;
      name: string;
    }>;
  };
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

export interface PlatformOrganizationView {
  departments: Array<{
    id: string;
    name: string;
    description: string | null;
    status: "active" | "suspended";
    members: Array<{
      id: string;
      displayName: string;
      email: string;
      role: "administrator" | "member";
      status: "active" | "suspended";
    }>;
    projects: Array<{
      id: string;
      name: string;
      memberCount: number;
    }>;
  }>;
  people: PlatformPersonView[];
}
