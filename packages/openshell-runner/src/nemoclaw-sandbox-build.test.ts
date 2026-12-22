import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const directories: string[] = [];
const root = resolve(import.meta.dirname, "../../..");
const script = join(root, "scripts/build-nemoclaw-sandbox.sh");
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "tali-fabric-build-"));
  directories.push(directory);
  const bin = join(directory, "bin");
  await mkdir(bin);
  await writeFile(join(bin, "node"), `#!/bin/bash
set -euo pipefail
case "\${1##*/}" in
  prepare-nemoclaw-source.mjs) mkdir -p "$2/image/fabric"; touch "$2/image/fabric/Dockerfile" ;;
  prepare-nemoclaw-image-sources.mjs) mkdir -p "$2/.build/image-sources/fabric" ;;
  *) exit 80 ;;
esac
`, { mode: 0o755 });
  await writeFile(join(bin, "docker"), `#!/bin/bash
set -euo pipefail
printf '%s\\n' "$*" >> "$DOCKER_LOG"
for argument in "$@"; do
  case "$argument" in type=local,dest=*)
    directory="\${argument#type=local,dest=}"
    mkdir -p "$directory"
    printf '%s' '{"adapters":[{"descriptor":{"adapter_id":"nvidia.fabric.hermes"}}]}' > "$directory/catalog.json"
    ;;
  esac
done
`, { mode: 0o755 });
  return { directory, bin, log: join(directory, "docker.log") };
}

describe("NemoClaw Agent Configs image build", () => {
  it.each([
    ["hermes", "hermes"],
    ["openclaw", "openclaw"],
    ["codex", "codex"],
    ["claude", "generic"],
  ])("builds %s's installed catalog, labeled runtime and Relay wrapper", async (platform, stage) => {
    const { directory, bin, log } = await fixture();
    const result = spawnSync("bash", [script], { encoding: "utf8", env: {
      ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`, TMPDIR: directory,
      DOCKER_LOG: log, NEMOCLAW_AGENT_PLATFORM: platform, NEMOCLAW_BUILD_OUTPUT: "local",
    } });
    expect(result.status, result.stderr).toBe(0);
    const commands = (await readFile(log, "utf8")).trim().split("\n");
    expect(commands).toHaveLength(3);
    expect(commands[0]).toContain("/image/fabric/Dockerfile");
    expect(commands[0]).toContain(`--build-arg STAGE=${stage} --target catalog --output type=local`);
    expect(commands[1]).toContain("--target labeled --build-arg CATALOG=");
    expect(commands[1]).toContain(`--tag tali-agent-${platform}-upstream:0.1.0-rc.7`);
    expect(commands[2]).toContain(`--file ${root}/deploy/docker/agents/Dockerfile.agent`);
    expect(commands[2]).toContain(`--target ${platform}`);
    expect(commands[2]).toContain(`--build-arg BASE_IMAGE=tali-agent-${platform}-upstream:0.1.0-rc.7`);
    expect(commands[2]).toContain(":dev");
    expect(commands.some(command => command.startsWith("pull "))).toBe(false);
  });

  it("exports catalogs locally and pushes the two CI image stages with matching architecture", async () => {
    const { directory, bin, log } = await fixture();
    const result = spawnSync("bash", [script], { encoding: "utf8", env: {
      ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`, TMPDIR: directory, DOCKER_LOG: log,
      CI: "true", GITHUB_ACTIONS: "true", GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v1.2.3",
      GITHUB_WORKFLOW_REF: "owner/repo/.github/workflows/release.yml@refs/tags/v1.2.3",
      DOCKER_DEFAULT_PLATFORM: "linux/arm64", NEMOCLAW_BUILD_OUTPUT: "ci-push", NEMOCLAW_AGENT_PLATFORM: "hermes",
      NEMOCLAW_HERMES_IMAGE: "registry.example/sandbox:1.2.3-arm64", NEMOCLAW_UPSTREAM_IMAGE: "registry.example/sandbox:build-upstream-arm64",
    } });
    expect(result.status, result.stderr).toBe(0);
    const commands = (await readFile(log, "utf8")).trim().split("\n");
    expect(commands).toHaveLength(3);
    expect(commands.every(command => command.startsWith("buildx build --platform linux/arm64 "))).toBe(true);
    expect(commands[0]).not.toContain("--push");
    expect(commands.slice(1).every(command => command.includes("--push"))).toBe(true);
  });

  it.each(["deepagents", "dcode"])("rejects retired platform %s before preparing sources", platform => {
    const result = spawnSync("bash", [script], { encoding: "utf8", env: { ...process.env, NEMOCLAW_AGENT_PLATFORM: platform } });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("Unsupported NEMOCLAW_AGENT_PLATFORM");
  });

  it("rejects release output outside the approved workflow and local non-dev tags", () => {
    const release = spawnSync("bash", [script], { encoding: "utf8", env: { ...process.env,
      CI: "false", GITHUB_ACTIONS: "false", NEMOCLAW_BUILD_OUTPUT: "ci-push" } });
    expect(release.status).toBe(2);
    const local = spawnSync("bash", [script], { encoding: "utf8", env: { ...process.env,
      NEMOCLAW_BUILD_OUTPUT: "local", NEMOCLAW_HERMES_IMAGE: "registry.example/sandbox:1.2.3" } });
    expect(local.status).toBe(2);
    expect(local.stderr).toContain("Local Sandbox builds must use a :dev final image tag");
  });
});
