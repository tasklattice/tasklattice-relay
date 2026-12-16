import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const cipherVersion = "v1";
const algorithm = "aes-256-gcm";

export function sealAes256Gcm(
  plaintext: string,
  key: Buffer,
  options: { separator: string; aad?: Buffer },
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(algorithm, key, iv);
  if (options.aad) cipher.setAAD(options.aad);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return [
    cipherVersion,
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(options.separator);
}

export function openAes256Gcm(
  envelope: string,
  key: Buffer,
  options: {
    separator: string;
    aad?: Buffer;
    unsupportedFormatMessage: string;
    decryptionFailedMessage?: string;
  },
): string {
  const [version, encodedIv, encodedTag, encodedCiphertext, ...rest] =
    envelope.split(options.separator);
  if (
    version !== cipherVersion
    || !encodedIv
    || !encodedTag
    || encodedCiphertext === undefined
    || rest.length > 0
  ) {
    throw new Error(options.unsupportedFormatMessage);
  }
  try {
    const decipher = createDecipheriv(
      algorithm,
      key,
      Buffer.from(encodedIv, "base64url"),
    );
    if (options.aad) decipher.setAAD(options.aad);
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(encodedCiphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch (error) {
    if (options.decryptionFailedMessage) {
      throw new Error(options.decryptionFailedMessage);
    }
    throw error;
  }
}

function encryptionKey(rootSecret: string): Buffer {
  return createHash("sha256")
    .update("tasklattice:platform-settings:v1\0", "utf8")
    .update(rootSecret, "utf8")
    .digest();
}

export function encryptPlatformSecret(value: string, rootSecret: string): string {
  return sealAes256Gcm(value, encryptionKey(rootSecret), { separator: ":" });
}

export function decryptPlatformSecret(value: string, rootSecret: string): string {
  return openAes256Gcm(value, encryptionKey(rootSecret), {
    separator: ":",
    unsupportedFormatMessage: "The stored Platform secret has an unsupported format.",
    decryptionFailedMessage:
      "The stored Platform secret cannot be decrypted with the active deployment key.",
  });
}
