import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const TOKEN_PREFIX = "tali_prb_v1";
const COORDINATOR_TOKEN_PREFIX = "tali_prc_v1";
const EXPERT_AGENT_TOKEN_PREFIX = "tali_pre_v1";
const EXPERT_AGENT_A2A_TOKEN_PREFIX = "tali_a2a_v1";

export interface ProjectRuntimeBridgeIdentity {
  namespace: string;
  projectId: string;
}

export interface ProjectRuntimeCoordinatorIdentity
  extends ProjectRuntimeBridgeIdentity {
  coordinatorInstanceId: string;
  /**
   * Internal Durable Memory identity fixed when the Runtime credential is
   * issued. Runtime callers never select a provider Bank or Memory per call.
   */
  memoryId?: string;
}

export interface ProjectRuntimeExpertAgentIdentity
  extends ProjectRuntimeBridgeIdentity {
  agentId: string;
  versionId: string;
  contentDigest: string;
  expiresAt: string;
}

function hmacSignature(
  prefix: string,
  encodedPayload: string,
  secret: string,
  missingSecretMessage: string,
): string {
  if (!secret) throw new Error(missingSecretMessage);
  return createHmac("sha256", secret)
    .update(`${prefix}.${encodedPayload}`)
    .digest("base64url");
}

export function signPrefixedHmacToken(
  prefix: string,
  payload: Record<string, unknown>,
  secret: string,
  missingSecretMessage = "Token signing secret is not configured.",
): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = hmacSignature(prefix, encodedPayload, secret, missingSecretMessage);
  return `${prefix}.${encodedPayload}.${sig}`;
}

export function verifyPrefixedHmacToken<T>(
  token: string,
  options: {
    prefix: string;
    secret: string;
    schema: z.ZodType<T>;
    invalidMessage: string;
    missingSecretMessage?: string;
  },
): T {
  const [prefix, encodedPayload, suppliedSignature, extra] = token.split(".");
  if (
    prefix !== options.prefix
    || !encodedPayload
    || !suppliedSignature
    || extra !== undefined
  ) {
    throw new Error(options.invalidMessage);
  }
  const expected = Buffer.from(
    hmacSignature(
      options.prefix,
      encodedPayload,
      options.secret,
      options.missingSecretMessage ?? options.invalidMessage,
    ),
    "utf8",
  );
  const supplied = Buffer.from(suppliedSignature, "utf8");
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    throw new Error(options.invalidMessage);
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    throw new Error(options.invalidMessage);
  }
  const parsed = options.schema.safeParse(decoded);
  if (!parsed.success) {
    throw new Error(options.invalidMessage);
  }
  return parsed.data;
}

const bridgePayloadSchema = z.object({
  version: z.literal(1),
  projectId: z.string(),
  namespace: z.string(),
});

const coordinatorPayloadSchema = bridgePayloadSchema.extend({
  coordinatorInstanceId: z.string(),
  memoryId: z.string().optional(),
});

const expertAgentPayloadSchema = bridgePayloadSchema.extend({
  agentId: z.string(),
  versionId: z.string(),
  contentDigest: z.string(),
  expiresAt: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
});

export function signProjectRuntimeBridgeToken(
  identity: ProjectRuntimeBridgeIdentity,
  secret: string,
): string {
  return signPrefixedHmacToken(
    TOKEN_PREFIX,
    { namespace: identity.namespace, projectId: identity.projectId, version: 1 },
    secret,
    "Project Runtime Bridge signing secret is not configured.",
  );
}

export function verifyProjectRuntimeBridgeToken(
  token: string,
  secret: string,
): ProjectRuntimeBridgeIdentity {
  const decoded = verifyPrefixedHmacToken(token, {
    prefix: TOKEN_PREFIX,
    secret,
    schema: bridgePayloadSchema,
    invalidMessage: "Invalid Project Runtime Bridge token.",
    missingSecretMessage: "Project Runtime Bridge signing secret is not configured.",
  });
  return { projectId: decoded.projectId, namespace: decoded.namespace };
}

export function deriveProjectRuntimeExpertAgentA2aToken(
  identity: Pick<
    ProjectRuntimeExpertAgentIdentity,
    "projectId" | "namespace" | "agentId" | "versionId" | "contentDigest"
  >,
  secret: string,
): string {
  if (!secret) throw new Error("Expert Agent A2A signing secret is not configured.");
  const material = [
    identity.projectId,
    identity.namespace,
    identity.agentId,
    identity.versionId,
    identity.contentDigest,
  ].join("\0");
  return `${EXPERT_AGENT_A2A_TOKEN_PREFIX}_${createHmac("sha256", secret)
    .update(material)
    .digest("base64url")}`;
}

export function signProjectRuntimeExpertAgentToken(
  identity: ProjectRuntimeExpertAgentIdentity,
  secret: string,
): string {
  return signPrefixedHmacToken(
    EXPERT_AGENT_TOKEN_PREFIX,
    {
      agentId: identity.agentId,
      contentDigest: identity.contentDigest,
      expiresAt: identity.expiresAt,
      namespace: identity.namespace,
      projectId: identity.projectId,
      version: 1,
      versionId: identity.versionId,
    },
    secret,
    "Expert Agent Runtime signing secret is not configured.",
  );
}

export function verifyProjectRuntimeExpertAgentToken(
  token: string,
  secret: string,
  now: Date = new Date(),
): ProjectRuntimeExpertAgentIdentity {
  const decoded = verifyPrefixedHmacToken(token, {
    prefix: EXPERT_AGENT_TOKEN_PREFIX,
    secret,
    schema: expertAgentPayloadSchema,
    invalidMessage: "Invalid Expert Agent Runtime token.",
    missingSecretMessage: "Expert Agent Runtime signing secret is not configured.",
  });
  if (Date.parse(decoded.expiresAt) <= now.getTime()) {
    throw new Error("Expert Agent Runtime token has expired.");
  }
  return {
    projectId: decoded.projectId,
    namespace: decoded.namespace,
    agentId: decoded.agentId,
    versionId: decoded.versionId,
    contentDigest: decoded.contentDigest,
    expiresAt: decoded.expiresAt,
  };
}

export function signProjectRuntimeCoordinatorToken(
  identity: ProjectRuntimeCoordinatorIdentity,
  secret: string,
): string {
  return signPrefixedHmacToken(
    COORDINATOR_TOKEN_PREFIX,
    {
      coordinatorInstanceId: identity.coordinatorInstanceId,
      ...(identity.memoryId ? { memoryId: identity.memoryId } : {}),
      namespace: identity.namespace,
      projectId: identity.projectId,
      version: 1,
    },
    secret,
    "Project Runtime Bridge signing secret is not configured.",
  );
}

export function verifyProjectRuntimeCoordinatorToken(
  token: string,
  secret: string,
): ProjectRuntimeCoordinatorIdentity {
  const decoded = verifyPrefixedHmacToken(token, {
    prefix: COORDINATOR_TOKEN_PREFIX,
    secret,
    schema: coordinatorPayloadSchema,
    invalidMessage: "Invalid Project Runtime Coordinator token.",
    missingSecretMessage: "Project Runtime Bridge signing secret is not configured.",
  });
  return {
    projectId: decoded.projectId,
    namespace: decoded.namespace,
    coordinatorInstanceId: decoded.coordinatorInstanceId,
    ...(decoded.memoryId ? { memoryId: decoded.memoryId } : {}),
  };
}
