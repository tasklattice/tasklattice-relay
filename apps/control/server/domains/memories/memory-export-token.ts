import { z } from "zod";
import { getControlConfig } from "../../infra/config/control-config";
import {
  signPrefixedHmacToken,
  verifyPrefixedHmacToken,
} from "../runtime-bridge/project-runtime-bridge-token";

const PREFIX = "tali_mem_export_v1";
const DEFAULT_TTL_SECONDS = 5 * 60;
const INVALID_MESSAGE = "The Memory export authorization is invalid or expired.";

const memoryExportClaimsSchema = z.object({
  actorId: z.string(),
  expiresAt: z.number().int(),
  memoryId: z.string(),
  projectId: z.string(),
});

export type MemoryExportClaims = z.infer<typeof memoryExportClaimsSchema>;

export function signMemoryExportToken(
  input: Omit<MemoryExportClaims, "expiresAt"> & { ttlSeconds?: number },
  secret = getControlConfig().auth.secret,
  now = Date.now(),
): { expiresAt: string; token: string } {
  const expiresAt = Math.floor(now / 1_000) + Math.max(
    1,
    Math.min(input.ttlSeconds ?? DEFAULT_TTL_SECONDS, 15 * 60),
  );
  const claims: MemoryExportClaims = {
    actorId: input.actorId,
    expiresAt,
    memoryId: input.memoryId,
    projectId: input.projectId,
  };
  return {
    expiresAt: new Date(expiresAt * 1_000).toISOString(),
    token: signPrefixedHmacToken(PREFIX, claims, secret, INVALID_MESSAGE),
  };
}

export function verifyMemoryExportToken(
  token: string,
  expected: Omit<MemoryExportClaims, "expiresAt">,
  secret = getControlConfig().auth.secret,
  now = Date.now(),
): MemoryExportClaims {
  const claims = verifyPrefixedHmacToken(token, {
    prefix: PREFIX,
    secret,
    schema: memoryExportClaimsSchema,
    invalidMessage: INVALID_MESSAGE,
  });
  if (
    claims.actorId !== expected.actorId
    || claims.memoryId !== expected.memoryId
    || claims.projectId !== expected.projectId
    || claims.expiresAt <= Math.floor(now / 1_000)
  ) {
    throw new Error(INVALID_MESSAGE);
  }
  return claims;
}
