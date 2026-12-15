import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const source = resolve(process.argv[2]);
const release = JSON.parse(await readFile(new URL("../infra/nemoclaw-release.json", import.meta.url), "utf8"));
const revision = execFileSync("git", ["-C", source, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (revision !== release.revision) throw new Error("NemoClaw source does not match the reviewed release revision.");
const pins = JSON.parse(await readFile(join(source, "versions.json"), "utf8"));
const expectedOpenShellVersion = release.openshellBaseVersion ?? release.openshellVersion;
const expectedOpenShellRevision = release.openshellBaseRevision ?? release.openshellRevision;
if (pins.openshell !== expectedOpenShellVersion || pins.openshellRevision !== expectedOpenShellRevision
  || !pins.imageSources.fabric["fabric.tar.gz"].url.endsWith(`/${release.fabricRevision}`)) {
  throw new Error("NemoClaw, Fabric and OpenShell must use one reviewed release cohort.");
}
const destination = join(source, ".build/image-sources/fabric");
const cache = process.env.NEMOCLAW_ASSET_CACHE_DIR || join(tmpdir(), "tali-nemoclaw-assets");
await Promise.all([mkdir(destination, { recursive: true }), mkdir(cache, { recursive: true })]);
const digest = data => createHash("sha256").update(data).digest("hex");
const entries = Object.entries(pins.imageSources.fabric).concat(
  Object.entries(release.hermesHindsight.files).map(([name, pin]) => [`hindsight-hermes/${name}`, pin]),
);
async function fetchSource([name, specification]) {
  if (name.split("/").some(part => !part || part === "." || part === "..") || !/^[a-f0-9]{64}$/.test(specification.sha256)
    || new URL(specification.url).protocol !== "https:") throw new Error("Invalid pinned image source.");
  const path = join(cache, specification.sha256);
  let data;
  try { data = await readFile(path); } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (!data || digest(data) !== specification.sha256) {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(specification.url, { signal: AbortSignal.timeout(180_000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        data = Buffer.from(await response.arrayBuffer());
        if (digest(data) !== specification.sha256) throw new Error("SHA-256 mismatch");
        const temporary = `${path}.${process.pid}.${basename(name)}.tmp`;
        await writeFile(temporary, data);
        await rename(temporary, path);
        break;
      } catch (error) {
        if (attempt === 3) throw new Error(`Unable to prepare ${name}: ${error.message}`);
      }
    }
  }
  await mkdir(join(destination, name, ".."), { recursive: true });
  await cp(path, join(destination, name));
}
await Promise.all(Array.from({ length: 4 }, async () => {
  while (entries.length) await fetchSource(entries.shift());
}));
console.log(`Verified NemoClaw ${release.version} image sources: ${destination}`);
