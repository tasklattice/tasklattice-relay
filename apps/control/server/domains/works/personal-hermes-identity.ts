import { createHash } from "node:crypto";

export const personalHermesKeyPrefix = "personal-hermes:";

export function personalHermesUserKey(userId: string): string {
  return `${personalHermesKeyPrefix}${createHash("sha256").update(userId).digest("hex")}:`;
}

export interface PersonalHermesUserIdentity {
  username?: string | null;
  email?: string | null;
  displayName?: string | null;
}

export function personalHermesProfileName(user: { username: string; email: string; displayName: string }): string {
  const name = user.username !== user.email ? user.username : user.displayName;
  // Hermes allows 64 Unicode characters in the default Profile's display name.
  return Array.from(name.trim() || user.username).slice(0, 64).join("");
}

function dnsSlug(value: string | null | undefined, maxLength: number): string {
  if (!value) return "";
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLength)
    .replace(/-+$/g, "");
  return cleaned;
}

/**
 * Generates a human-readable K8s DNS label for a user's personal Hermes instance
 * (e.g. `personal-guohao-hermes`), falling back to a deterministic suffix if non-ASCII
 * or colliding with an existing instance in the project.
 */
export function personalHermesInstanceName(
  user: PersonalHermesUserIdentity | null | undefined,
  fallbackHex: string,
  existingNames?: ReadonlySet<string>,
): string {
  const shortHex = fallbackHex.replace(/[^a-f0-9]/gi, "").toLowerCase().slice(0, 8) || "00000000";
  const rawUsername = user?.username?.trim() ?? "";
  const rawEmail = user?.email?.trim() ?? "";
  const preferredHandle = rawUsername && !rawUsername.includes("@")
    ? rawUsername
    : rawEmail.includes("@")
      ? rawEmail.slice(0, rawEmail.indexOf("@"))
      : rawUsername || user?.displayName?.trim() || "";

  // Prefix "personal-" (9) + suffix "-hermes" (7) + optional "-xxxx" (5) => max slug 42 chars (<= 63 total)
  const slug = dnsSlug(preferredHandle, 40) || dnsSlug(user?.displayName, 40);
  if (!slug) {
    return `personal-user-${shortHex}-hermes`;
  }
  const base = `personal-${slug}-hermes`;
  if (!existingNames?.has(base)) {
    return base;
  }
  const suffix = shortHex.slice(0, 4);
  const trimmedSlug = slug.slice(0, 40 - suffix.length - 1).replace(/-+$/g, "");
  const disambiguated = `personal-${trimmedSlug || "user"}-hermes-${suffix}`;
  if (!existingNames.has(disambiguated)) {
    return disambiguated;
  }
  return `personal-${trimmedSlug.slice(0, 32).replace(/-+$/g, "") || "user"}-hermes-${shortHex}`;
}

export function personalHermesDescription(user: PersonalHermesUserIdentity | null | undefined): string {
  const handle = user?.username?.trim() && user.username.trim() !== user.email?.trim()
    ? `@${user.username.trim()}`
    : user?.email?.trim() || "";
  const label = user?.displayName?.trim() || handle || "Project user";
  const detail = handle && handle !== label ? `${label} (${handle})` : label;
  return `Personal Hermes · ${detail}`.slice(0, 300);
}

export const personalHermesMemoryKeyPrefix = `agent-memory:${personalHermesKeyPrefix}`;

export function personalHermesMemoryUserKey(userId: string): string {
  return `agent-memory:${personalHermesUserKey(userId)}`;
}
