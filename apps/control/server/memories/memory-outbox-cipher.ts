import { createHmac } from "node:crypto";
import { openAes256Gcm, sealAes256Gcm } from "../platform/platform-secret-crypto";

const VERSION = "v1";

function keyFor(secret: string, projectId: string): Buffer {
  if (secret.length < 32) {
    throw new Error("The Memory outbox encryption secret must contain at least 32 characters.");
  }
  return createHmac("sha256", secret)
    .update("tasklattice-memory-outbox\0")
    .update(projectId)
    .digest();
}

function associatedData(memoryId: string, idempotencyKey: string): Buffer {
  return Buffer.from(`${VERSION}\0${memoryId}\0${idempotencyKey}`, "utf8");
}

/** AES-256-GCM envelope used only for short-lived retain payloads in Relay DB. */
export class MemoryOutboxCipher {
  constructor(
    private readonly projectId: string,
    private readonly secret: () => string,
  ) {}

  encrypt(value: unknown, memoryId: string, idempotencyKey: string): string {
    return sealAes256Gcm(
      JSON.stringify(value),
      keyFor(this.secret(), this.projectId),
      { separator: ".", aad: associatedData(memoryId, idempotencyKey) },
    );
  }

  decrypt<T>(envelope: string, memoryId: string, idempotencyKey: string): T {
    const plaintext = openAes256Gcm(
      envelope,
      keyFor(this.secret(), this.projectId),
      {
        separator: ".",
        aad: associatedData(memoryId, idempotencyKey),
        unsupportedFormatMessage: "The Memory outbox payload envelope is invalid.",
      },
    );
    return JSON.parse(plaintext) as T;
  }
}
