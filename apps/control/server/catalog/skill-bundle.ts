import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import YAML from "yaml";
import {
  skillCategories,
  skillSlugSchema,
  type SkillDefinition,
} from "@tali/contracts";

export const SKILL_BUNDLE_LIMITS = {
  maxFileCount: 500,
  maxFileSizeBytes: 5 * 1024 * 1024,
  maxUnpackedSizeBytes: 50 * 1024 * 1024,
  maxArchiveSizeBytes: 10 * 1024 * 1024,
} as const;

export interface ParsedSkillFrontmatter {
  name: string;
  description: string;
  version?: string;
  author?: string;
  category?: SkillDefinition["category"];
  metadata?: Record<string, unknown>;
  body: string;
}

export interface PackagedSkillBundle {
  skillId: string;
  version: string;
  frontmatter: ParsedSkillFrontmatter;
  archive: Buffer;
  archiveFormat: "tar+gzip";
  contentType: "application/gzip";
  digest: `sha256:${string}`;
  compressedSizeBytes: number;
  unpackedSizeBytes: number;
  fileCount: number;
  files: string[];
}

export class SkillBundleValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "SkillBundleValidationError";
  }
}

export function sha256Digest(data: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(data).digest("hex")}`;
}

export function resolveWellKnownIndexUrl(inputUrl: string): URL {
  const url = new URL(inputUrl.trim());
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SkillBundleValidationError("Skill Registry URL must use http or https.");
  }
  if (url.username || url.password) {
    throw new SkillBundleValidationError("Skill Registry URL must not embed credentials.");
  }
  if (!url.pathname.endsWith(".json")) {
    const basePath = url.pathname.replace(/\/+$/, "");
    url.pathname = `${basePath}/.well-known/agent-skills/index.json`;
  }
  return url;
}

export function parseSkillMarkdown(markdown: string): ParsedSkillFrontmatter {
  const normalized = markdown.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    throw new SkillBundleValidationError("SKILL.md must begin with YAML frontmatter (---).");
  }
  const endMarker = normalized.indexOf("\n---\n", 4);
  const eofMarker = endMarker === -1 && normalized.endsWith("\n---")
    ? normalized.length - 4
    : endMarker;
  if (eofMarker === -1) {
    throw new SkillBundleValidationError("SKILL.md frontmatter is missing a closing --- delimiter.");
  }
  const rawYaml = normalized.slice(4, eofMarker);
  const body = normalized.slice(eofMarker + 4).trim();
  let parsed: unknown;
  try {
    parsed = YAML.parse(rawYaml);
  } catch (error) {
    throw new SkillBundleValidationError(
      `SKILL.md frontmatter contains invalid YAML: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new SkillBundleValidationError("SKILL.md frontmatter must be a YAML mapping.");
  }
  const record = parsed as Record<string, unknown>;
  const rawName = typeof record.name === "string" ? record.name.trim() : "";
  const slugResult = skillSlugSchema.safeParse(rawName);
  if (!slugResult.success) {
    throw new SkillBundleValidationError(
      `SKILL.md frontmatter 'name' is invalid: ${slugResult.error.issues[0]?.message ?? "required"}`,
    );
  }
  const description = typeof record.description === "string" ? record.description.trim() : "";
  if (!description) {
    throw new SkillBundleValidationError("SKILL.md frontmatter requires a non-empty 'description'.");
  }
  const version = typeof record.version === "string" && record.version.trim()
    ? record.version.trim().slice(0, 40)
    : undefined;
  const metadata = record.metadata && typeof record.metadata === "object" && !Array.isArray(record.metadata)
    ? (record.metadata as Record<string, unknown>)
    : undefined;
  const author = typeof record.author === "string" && record.author.trim()
    ? record.author.trim().slice(0, 120)
    : typeof metadata?.author === "string" && metadata.author.trim()
      ? metadata.author.trim().slice(0, 120)
      : undefined;
  const rawCategory = typeof record.category === "string"
    ? record.category.trim()
    : typeof metadata?.category === "string"
      ? metadata.category.trim()
      : undefined;
  const category = rawCategory && (skillCategories as readonly string[]).includes(rawCategory)
    ? (rawCategory as SkillDefinition["category"])
    : undefined;

  return {
    name: slugResult.data,
    description: description.slice(0, 500),
    ...(version ? { version } : {}),
    ...(author ? { author } : {}),
    ...(category ? { category } : {}),
    ...(metadata ? { metadata } : {}),
    body,
  };
}

function assertSafeRelativePath(rawPath: string): string {
  const cleaned = rawPath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  if (!cleaned || cleaned.startsWith("/") || cleaned.includes("\0")) {
    throw new SkillBundleValidationError(`Unsafe path in Skill archive: ${rawPath}`);
  }
  const parts = cleaned.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) {
    throw new SkillBundleValidationError(`Path traversal detected in Skill archive: ${rawPath}`);
  }
  return cleaned;
}

function readTarString(buffer: Buffer, offset: number, length: number): string {
  const slice = buffer.subarray(offset, offset + length);
  const zeroIndex = slice.indexOf(0);
  return slice.subarray(0, zeroIndex === -1 ? length : zeroIndex).toString("utf8");
}

function readTarOctal(buffer: Buffer, offset: number, length: number): number {
  const raw = readTarString(buffer, offset, length).trim();
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 8);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new SkillBundleValidationError("Corrupted numeric header in tar archive.");
  }
  return parsed;
}

function parsePaxRecords(data: Buffer): Record<string, string> {
  const result: Record<string, string> = {};
  const text = data.toString("utf8");
  let cursor = 0;
  while (cursor < text.length) {
    const space = text.indexOf(" ", cursor);
    if (space === -1) break;
    const recordLen = Number.parseInt(text.slice(cursor, space), 10);
    if (!Number.isFinite(recordLen) || recordLen <= 0) break;
    const record = text.slice(space + 1, cursor + recordLen).replace(/\n$/, "");
    const eq = record.indexOf("=");
    if (eq !== -1) {
      result[record.slice(0, eq)] = record.slice(eq + 1);
    }
    cursor += recordLen;
  }
  return result;
}

export function extractTarGzFiles(archive: Uint8Array): Map<string, Buffer> {
  if (archive.byteLength > SKILL_BUNDLE_LIMITS.maxArchiveSizeBytes) {
    throw new SkillBundleValidationError("Skill archive exceeds the 10 MiB compressed limit.");
  }
  let tarBuffer: Buffer;
  try {
    tarBuffer = gunzipSync(archive, {
      maxOutputLength: SKILL_BUNDLE_LIMITS.maxUnpackedSizeBytes + 2 * 1024 * 1024,
    });
  } catch (error) {
    throw new SkillBundleValidationError(
      `Invalid gzip Skill archive: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const files = new Map<string, Buffer>();
  let totalUnpacked = 0;
  let offset = 0;
  let nextPax: Record<string, string> = {};

  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;

    const nameField = readTarString(header, 0, 100);
    const prefixField = readTarString(header, 345, 155);
    const typeFlag = String.fromCharCode(header[156] ?? 0);
    const rawSize = readTarOctal(header, 124, 12);
    offset += 512;

    const size = nextPax.size ? Number.parseInt(nextPax.size, 10) : rawSize;
    if (!Number.isFinite(size) || size < 0 || offset + size > tarBuffer.length) {
      throw new SkillBundleValidationError("Truncated or invalid entry size in Skill tar archive.");
    }
    const content = Buffer.from(tarBuffer.subarray(offset, offset + size));
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;

    if (typeFlag === "x") {
      nextPax = { ...nextPax, ...parsePaxRecords(content) };
      continue;
    }
    if (typeFlag === "g") {
      nextPax = {};
      continue;
    }

    const fullPath = nextPax.path ?? (prefixField ? `${prefixField}/${nameField}` : nameField);
    nextPax = {};

    if (typeFlag === "5") {
      if (fullPath && fullPath !== "." && fullPath !== "./") {
        assertSafeRelativePath(fullPath);
      }
      continue;
    }
    if (typeFlag !== "0" && typeFlag !== "\0") {
      throw new SkillBundleValidationError(
        `Unsupported tar entry type '${typeFlag}' for ${fullPath}; symlinks and special files are disallowed.`,
      );
    }

    const safePath = assertSafeRelativePath(fullPath);
    if (safePath.endsWith("/.DS_Store") || safePath === ".DS_Store") continue;
    if (content.byteLength > SKILL_BUNDLE_LIMITS.maxFileSizeBytes) {
      throw new SkillBundleValidationError(`Skill file ${safePath} exceeds the 5 MiB limit.`);
    }
    totalUnpacked += content.byteLength;
    if (totalUnpacked > SKILL_BUNDLE_LIMITS.maxUnpackedSizeBytes) {
      throw new SkillBundleValidationError("Unpacked Skill archive exceeds the 50 MiB limit.");
    }
    if (files.size >= SKILL_BUNDLE_LIMITS.maxFileCount) {
      throw new SkillBundleValidationError("Skill archive exceeds the 500-file limit.");
    }
    files.set(safePath, content);
  }

  return files;
}

function writeTarOctal(target: Buffer, offset: number, length: number, value: number): void {
  const octal = value.toString(8).padStart(length - 1, "0");
  target.write(octal.slice(-(length - 1)), offset, length - 1, "ascii");
  target[offset + length - 1] = 0;
}

function createTarHeader(entryPath: string, size: number, typeFlag: "0" | "x" = "0"): Buffer {
  const header = Buffer.alloc(512, 0);
  const nameBytes = Buffer.from(entryPath, "utf8");
  if (nameBytes.length <= 100) {
    nameBytes.copy(header, 0);
  } else {
    const slash = entryPath.lastIndexOf("/", 155);
    if (slash > 0 && entryPath.length - slash - 1 <= 100) {
      Buffer.from(entryPath.slice(0, slash), "utf8").copy(header, 345, 0, 155);
      Buffer.from(entryPath.slice(slash + 1), "utf8").copy(header, 0, 0, 100);
    } else {
      nameBytes.subarray(0, 100).copy(header, 0);
    }
  }
  writeTarOctal(header, 100, 8, 0o644);
  writeTarOctal(header, 108, 8, 0);
  writeTarOctal(header, 116, 8, 0);
  writeTarOctal(header, 124, 12, size);
  writeTarOctal(header, 136, 12, 0);
  header.fill(0x20, 148, 156);
  header[156] = typeFlag.charCodeAt(0);
  header.write("ustar\0", 257, 6, "ascii");
  header.write("00", 263, 2, "ascii");

  let checksum = 0;
  for (let index = 0; index < 512; index += 1) checksum += header[index] ?? 0;
  const checksumText = checksum.toString(8).padStart(6, "0");
  header.write(checksumText, 148, 6, "ascii");
  header[154] = 0;
  header[155] = 0x20;
  return header;
}

function createPaxPathRecord(entryPath: string): Buffer {
  const suffix = ` path=${entryPath}\n`;
  let totalLen = suffix.length + 2;
  while (true) {
    const line = `${totalLen}${suffix}`;
    const byteLen = Buffer.byteLength(line, "utf8");
    if (byteLen === totalLen) return Buffer.from(line, "utf8");
    totalLen = byteLen;
  }
}

export function buildDeterministicSkillTarGz(
  skillId: string,
  relativeFiles: Map<string, Buffer>,
): Buffer {
  const chunks: Buffer[] = [];
  const sortedPaths = [...relativeFiles.keys()].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  for (const relPath of sortedPaths) {
    const data = relativeFiles.get(relPath)!;
    const entryPath = `${skillId}/${relPath}`;
    if (Buffer.byteLength(entryPath, "utf8") > 100) {
      const paxPayload = createPaxPathRecord(entryPath);
      const paxPad = (512 - (paxPayload.length % 512)) % 512;
      chunks.push(createTarHeader(`PaxHeader/${relPath.slice(-80)}`, paxPayload.length, "x"));
      chunks.push(paxPayload);
      if (paxPad) chunks.push(Buffer.alloc(paxPad, 0));
    }
    chunks.push(createTarHeader(entryPath, data.length, "0"));
    chunks.push(data);
    const pad = (512 - (data.length % 512)) % 512;
    if (pad) chunks.push(Buffer.alloc(pad, 0));
  }
  chunks.push(Buffer.alloc(1024, 0));
  const tarBuffer = Buffer.concat(chunks);
  const gzipped = gzipSync(tarBuffer, { level: 9 });
  // Normalize gzip header mtime (bytes 4..7) and OS byte (byte 9 = 255) for cross-platform determinism.
  if (gzipped.length >= 10) {
    gzipped[4] = 0;
    gzipped[5] = 0;
    gzipped[6] = 0;
    gzipped[7] = 0;
    gzipped[9] = 255;
  }
  return gzipped;
}

export function extractSkillMarkdownFromArchive(archive: Uint8Array): string {
  const files = extractTarGzFiles(archive);
  for (const [filePath, data] of files) {
    if (filePath === "SKILL.md" || /^[^/]+\/SKILL\.md$/.test(filePath)) {
      return data.toString("utf8");
    }
  }
  throw new SkillBundleValidationError("Skill archive does not contain SKILL.md.");
}

export function packageUploadedSkill(input: {
  fileName: string;
  content: Buffer;
  versionOverride?: string;
}): PackagedSkillBundle {
  const lowerName = input.fileName.toLowerCase();
  const isGzipMagic = input.content.length >= 2 && input.content[0] === 0x1f && input.content[1] === 0x8b;
  const isArchive = isGzipMagic || lowerName.endsWith(".tar.gz") || lowerName.endsWith(".tgz");

  const relativeFiles = new Map<string, Buffer>();
  if (isArchive) {
    const extracted = extractTarGzFiles(input.content);
    if (extracted.size === 0) {
      throw new SkillBundleValidationError("Skill archive is empty.");
    }
    const paths = [...extracted.keys()];
    const hasRootSkillMd = extracted.has("SKILL.md");
    if (hasRootSkillMd) {
      for (const [path, data] of extracted) relativeFiles.set(path, data);
    } else {
      const topSegments = new Set(paths.map((path) => path.split("/")[0]));
      if (topSegments.size !== 1) {
        throw new SkillBundleValidationError(
          "Skill archive must contain SKILL.md at the root or inside a single <skill-name>/ directory.",
        );
      }
      const prefix = `${[...topSegments][0]}/`;
      for (const [path, data] of extracted) {
        const rel = path.startsWith(prefix) ? path.slice(prefix.length) : path;
        if (rel) relativeFiles.set(rel, data);
      }
    }
  } else if (lowerName.endsWith(".md") || lowerName === "skill.md") {
    if (input.content.byteLength > SKILL_BUNDLE_LIMITS.maxFileSizeBytes) {
      throw new SkillBundleValidationError("SKILL.md exceeds the 5 MiB limit.");
    }
    relativeFiles.set("SKILL.md", input.content);
  } else {
    throw new SkillBundleValidationError(
      "Upload either a SKILL.md file or a .tar.gz / .tgz Skill archive.",
    );
  }

  const skillMdBuffer = relativeFiles.get("SKILL.md");
  if (!skillMdBuffer) {
    throw new SkillBundleValidationError("Uploaded Skill bundle must contain SKILL.md.");
  }

  const frontmatter = parseSkillMarkdown(skillMdBuffer.toString("utf8"));
  const skillId = frontmatter.name;
  const version = input.versionOverride?.trim() || frontmatter.version || "1.0.0";
  const unpackedSizeBytes = [...relativeFiles.values()].reduce((sum, item) => sum + item.byteLength, 0);
  if (unpackedSizeBytes > SKILL_BUNDLE_LIMITS.maxUnpackedSizeBytes) {
    throw new SkillBundleValidationError("Unpacked Skill exceeds the 50 MiB limit.");
  }

  const archive = buildDeterministicSkillTarGz(skillId, relativeFiles);
  if (archive.byteLength > SKILL_BUNDLE_LIMITS.maxArchiveSizeBytes) {
    throw new SkillBundleValidationError("Compressed Skill archive exceeds the 10 MiB limit.");
  }

  return {
    skillId,
    version,
    frontmatter,
    archive,
    archiveFormat: "tar+gzip",
    contentType: "application/gzip",
    digest: sha256Digest(archive),
    compressedSizeBytes: archive.byteLength,
    unpackedSizeBytes,
    fileCount: relativeFiles.size,
    files: [...relativeFiles.keys()].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)),
  };
}
