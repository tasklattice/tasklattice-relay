import { z } from "zod";

export const instanceStatuses = [
  "PROVISIONING",
  "READY",
  "FAILED",
  "DESTROYING",
] as const;

export const provisioningStages = [
  "QUEUED",
  "PROVIDER",
  "SANDBOX",
  "POD",
  "RUNTIME",
  "ENDPOINT",
  "READY",
] as const;

export type InstanceStatus = (typeof instanceStatuses)[number];
export type ProvisioningStage = (typeof provisioningStages)[number];

// Stable Control-to-Runner routing contract. The implementation behind this
// target can be a dedicated 0.1.10 Gateway today or an operator-managed
// workspace on a newer OpenShell release without changing Agent APIs.
export const projectRuntimeNamespaceSchema = z.string().regex(
  /^tp-[a-z2-7]{13}$/,
  "Project Runtime Target must be a Relay-managed Namespace.",
);

// External A2A instances are database-only UUIDs; managed instances use short IDs.
export const instanceIdSchema = z.union([z.uuid(), z.string().regex(/^ti-[a-z2-7]{13}$/)]);

export const runnerRuntimeTargetSchema = z.object({
  namespace: projectRuntimeNamespaceSchema,
}).strict();

export type RunnerRuntimeTarget = z.infer<typeof runnerRuntimeTargetSchema>;

export const sha256DigestPattern = /^sha256:[a-f0-9]{64}$/;

export function isHttpUrl(value: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function requireHttpOrHttpsUrl(
  url: string,
  path: string,
  label: string,
  context: z.RefinementCtx,
): void {
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    return;
  }
  if (protocol !== "https:" && protocol !== "http:") {
    context.addIssue({
      code: "custom",
      path: [path],
      message: `${label} must use HTTP or HTTPS.`,
    });
  }
}

export const mcpSecretReferenceSchema = z.string().trim().min(1).max(500).refine(
  (value) => /^(?:k8s|memory):\/\//.test(value),
  "Credentials must use a supported Secret reference.",
);

export const optionalMcpSecretReferenceSchema = z.string().trim()
  .max(500, "Use no more than 500 characters.")
  .refine(
    (value) => !value || /^(?:k8s|memory|internal):\/\//.test(value),
    "Credentials must use a supported Secret reference.",
  );

export interface WebSocketSessionResponse {
  id: string;
  expiresAt: string;
  websocketUrl: string;
}
