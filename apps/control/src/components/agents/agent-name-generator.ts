import {
  K8S_DNS_LABEL_MAX_LENGTH,
  normalizeK8sResourceName,
  type AgentPlatformId,
} from "@tali/contracts";
import { BLANK_PERSONA_ID } from "./specializations";

const ADJECTIVES = [
  "amber",
  "brisk",
  "calm",
  "clever",
  "cobalt",
  "crisp",
  "eager",
  "gentle",
  "golden",
  "keen",
  "lively",
  "lucid",
  "mighty",
  "nimble",
  "noble",
  "quiet",
  "rapid",
  "silver",
  "steady",
  "sunny",
  "swift",
  "vivid",
  "warm",
  "wise",
] as const;

const ANIMALS = [
  "badger",
  "beaver",
  "crane",
  "dolphin",
  "eagle",
  "falcon",
  "ferret",
  "finch",
  "fox",
  "gecko",
  "heron",
  "ibis",
  "koala",
  "lemur",
  "lynx",
  "marten",
  "newt",
  "otter",
  "owl",
  "panda",
  "puffin",
  "raven",
  "robin",
  "seal",
  "tiger",
  "wolf",
] as const;

export interface AgentNameSuffix {
  adjective: string;
  animal: string;
  hash: string;
}

function randomIndex(length: number): number {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return (buf[0] ?? 0) % length;
  }
  return Math.floor(Math.random() * length);
}

function randomHash(length = 4): string {
  const alphabet = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += alphabet[randomIndex(alphabet.length)];
  }
  return out;
}

export function generateAgentNameSuffix(): AgentNameSuffix {
  return {
    adjective: ADJECTIVES[randomIndex(ADJECTIVES.length)] ?? "swift",
    animal: ANIMALS[randomIndex(ANIMALS.length)] ?? "otter",
    hash: randomHash(4),
  };
}

export function blueprintInstanceName(name: string, hash?: string): string {
  const suffix = hash ? `-${hash}` : "";
  const base = normalizeK8sResourceName(name, K8S_DNS_LABEL_MAX_LENGTH - suffix.length);
  return base.length >= 3 ? base + suffix : "";
}

/**
 * Generates a Kubernetes RFC 1123 DNS-label compliant Agent name:
 * `<persona>-<harness>-<adjective>-<animal>-<hash>` (max 63 chars).
 * Prefers the Persona's display name when provided, falling back to its ID.
 */
export function buildAgentName(
  harnessId: AgentPlatformId,
  personaId: string,
  suffix: AgentNameSuffix,
  personaName?: string | null,
): string {
  const harnessSlug = normalizeK8sResourceName(harnessId, 12) || "agent";
  const adjSlug = normalizeK8sResourceName(suffix.adjective, 12) || "swift";
  const animalSlug = normalizeK8sResourceName(suffix.animal, 12) || "otter";
  const hashSlug = normalizeK8sResourceName(suffix.hash, 6) || "0000";
  const tail = `${harnessSlug}-${adjSlug}-${animalSlug}-${hashSlug}`;
  const maxPersonaLength = Math.min(24, Math.max(4, K8S_DNS_LABEL_MAX_LENGTH - 1 - tail.length));
  const isBlank = !personaId || personaId === BLANK_PERSONA_ID;
  const personaSlug = isBlank
    ? "blank"
    : normalizeK8sResourceName(personaName ?? "", maxPersonaLength)
      || normalizeK8sResourceName(personaId, maxPersonaLength)
      || "blank";
  return normalizeK8sResourceName(`${personaSlug}-${tail}`, K8S_DNS_LABEL_MAX_LENGTH);
}
