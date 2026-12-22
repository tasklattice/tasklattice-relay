import {
  agentPlatformIds,
  instanceIdSchema,
  type AgentPlatformId,
} from "@tali/contracts";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { getControlConfig } from "../../infra/config/control-config";

const issuer = "tali-run-telemetry";
const audience = "tali-control";
const tokenLifetimeSeconds = 400 * 24 * 60 * 60;
const textEncoder = new TextEncoder();

const claimsSchema = z.object({
  aud: z.literal(audience),
  exp: z.number().int().positive(),
  iat: z.number().int().nonnegative(),
  iss: z.literal(issuer),
  projectId: z.string().min(1),
  instanceId: instanceIdSchema,
  agentPlatform: z.enum(agentPlatformIds),
}).strict();

export type RunTelemetryClaims = z.infer<typeof claimsSchema>;

function signingKey(): Uint8Array {
  return textEncoder.encode(getControlConfig().auth.secret);
}

export async function signRunTelemetryToken(input: {
  projectId: string;
  instanceId: string;
  agentPlatform: AgentPlatformId;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1_000);
  return new SignJWT({ ...input })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + tokenLifetimeSeconds)
    .sign(signingKey());
}

export async function verifyRunTelemetryToken(
  token: string,
): Promise<RunTelemetryClaims> {
  if (!token) {
    throw new Error("Missing or invalid Run telemetry token.");
  }
  const { payload } = await jwtVerify(token, signingKey(), {
    algorithms: ["HS256"],
    issuer,
    audience,
  });
  return claimsSchema.parse(payload);
}

export function runTelemetryBearerToken(request: Request): string {
  return request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
}
