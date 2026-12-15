import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import tar from "tar-stream";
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

export async function extractTarGzFiles(archive: Uint8Array): Promise<Map<string, Buffer>> {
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

  return new Promise<Map<string, Buffer>>((resolve, reject) => {
    const files = new Map<string, Buffer>();
    const extract = tar.extract();
    let totalUnpacked = 0;
    let settled = false;

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      extract.destroy();
      reject(
        error instanceof SkillBundleValidationError
          ? error
          : new SkillBundleValidationError(
              `Invalid tar Skill archive: ${error instanceof Error ? error.message : String(error)}`,
            ),
      );
    };

    extract.on("entry", (header, stream, next) => {
      if (settled) {
        stream.resume();
        next();
        return;
      }

      if (header.type === "directory") {
        try {
          if (header.name && header.name !== "." && header.name !== "./") {
            assertSafeRelativePath(header.name);
          }
        } catch (error) {
          stream.resume();
          fail(error);
          return;
        }
        stream.resume();
        next();
        return;
      }

      if (header.type !== "file") {
        stream.resume();
        fail(
          new SkillBundleValidationError(
            `Unsupported tar entry type '${header.type ?? "unknown"}' for ${header.name}; symlinks and special files are disallowed.`,
          ),
        );
        return;
      }

      let safePath: string;
      try {
        safePath = assertSafeRelativePath(header.name);
      } catch (error) {
        stream.resume();
        fail(error);
        return;
      }

      if (safePath.endsWith("/.DS_Store") || safePath === ".DS_Store") {
        stream.resume();
        next();
        return;
      }

      if ((header.size ?? 0) > SKILL_BUNDLE_LIMITS.maxFileSizeBytes) {
        stream.resume();
        fail(new SkillBundleValidationError(`Skill file ${safePath} exceeds the 5 MiB limit.`));
        return;
      }

      if (files.size >= SKILL_BUNDLE_LIMITS.maxFileCount) {
        stream.resume();
        fail(new SkillBundleValidationError("Skill archive exceeds the 500-file limit."));
        return;
      }

      const chunks: Buffer[] = [];
      let entrySize = 0;
      stream.on("data", (rawChunk: unknown) => {
        if (settled) return;
        const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk as Uint8Array);
        entrySize += chunk.byteLength;
        totalUnpacked += chunk.byteLength;
        if (entrySize > SKILL_BUNDLE_LIMITS.maxFileSizeBytes) {
          fail(new SkillBundleValidationError(`Skill file ${safePath} exceeds the 5 MiB limit.`));
          return;
        }
        if (totalUnpacked > SKILL_BUNDLE_LIMITS.maxUnpackedSizeBytes) {
          fail(new SkillBundleValidationError("Unpacked Skill archive exceeds the 50 MiB limit."));
          return;
        }
        chunks.push(chunk);
      });
      stream.on("error", fail);
      stream.on("end", () => {
        if (settled) return;
        files.set(safePath, Buffer.concat(chunks));
        next();
      });
    });

    extract.on("error", fail);
    extract.on("finish", () => {
      if (settled) return;
      settled = true;
      resolve(files);
    });

    extract.end(tarBuffer);
  });
}

export async function buildDeterministicSkillTarGz(
  skillId: string,
  relativeFiles: Map<string, Buffer>,
): Promise<Buffer> {
  const pack = tar.pack();
  const chunks: Buffer[] = [];
  pack.on("data", (rawChunk: unknown) => {
    chunks.push(Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk as Uint8Array));
  });

  const tarBufferPromise = new Promise<Buffer>((resolve, reject) => {
    pack.on("end", () => resolve(Buffer.concat(chunks)));
    pack.on("error", reject);
  });

  const sortedPaths = [...relativeFiles.keys()].sort((left, right) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
  const epoch = new Date(0);
  for (const relPath of sortedPaths) {
    const data = relativeFiles.get(relPath)!;
    pack.entry(
      {
        name: `${skillId}/${relPath}`,
        size: data.length,
        mode: 0o644,
        uid: 0,
        gid: 0,
        mtime: epoch,
        uname: "",
        gname: "",
      },
      data,
    );
  }
  pack.finalize();

  const tarBuffer = await tarBufferPromise;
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

export async function extractSkillMarkdownFromArchive(archive: Uint8Array): Promise<string> {
  const files = await extractTarGzFiles(archive);
  for (const [filePath, data] of files) {
    if (filePath === "SKILL.md" || /^[^/]+\/SKILL\.md$/.test(filePath)) {
      return data.toString("utf8");
    }
  }
  throw new SkillBundleValidationError("Skill archive does not contain SKILL.md.");
}

export async function packageUploadedSkill(input: {
  fileName: string;
  content: Buffer;
  versionOverride?: string;
}): Promise<PackagedSkillBundle> {
  const lowerName = input.fileName.toLowerCase();
  const isGzipMagic = input.content.length >= 2 && input.content[0] === 0x1f && input.content[1] === 0x8b;
  const isArchive = isGzipMagic || lowerName.endsWith(".tar.gz") || lowerName.endsWith(".tgz");

  const relativeFiles = new Map<string, Buffer>();
  if (isArchive) {
    const extracted = await extractTarGzFiles(input.content);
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

  const archive = await buildDeterministicSkillTarGz(skillId, relativeFiles);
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
