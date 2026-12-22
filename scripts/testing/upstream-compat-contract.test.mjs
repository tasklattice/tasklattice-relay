import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const SUPPORTED_PLATFORMS = ["claude", "codex", "hermes", "openclaw"];

test("nemoclaw-release.json pins valid NemoClaw, Fabric, and OpenShell revisions", async () => {
  const release = JSON.parse(
    await readFile(resolve(root, "deploy/nemoclaw-release.json"), "utf8"),
  );
  assert.match(release.version, /^v\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/);
  assert.match(release.revision, /^[a-f0-9]{40}$/);
  assert.match(release.fabricRevision, /^[a-f0-9]{40}$/);
  assert.match(release.openshellVersion, /^\d+\.\d+\.\d+$/);
  assert.match(release.openshellRevision, /^[a-f0-9]{40}$/);
  for (const [name, spec] of Object.entries(release.hermesHindsight.files)) {
    assert.ok(spec.url.startsWith("https://"), `${name} must use HTTPS`);
    assert.match(spec.sha256, /^[a-f0-9]{64}$/, `${name} must pin sha256`);
  }
});

test("unified Dockerfile.agent exposes a target and platform label for every supported harness", async () => {
  const dockerfile = await readFile(
    resolve(root, "deploy/docker/agents/Dockerfile.agent"),
    "utf8",
  );
  for (const platform of SUPPORTED_PLATFORMS) {
    assert.match(
      dockerfile,
      new RegExp(`^FROM\\s+\\S+\\s+AS\\s+${platform}\\b`, "m"),
      `Missing target stage for ${platform}`,
    );
    assert.ok(
      dockerfile.includes(`LABEL io.tasklattice.agent.platform="${platform}"`),
      `Missing platform label for ${platform}`,
    );
  }
  assert.ok(
    dockerfile.includes("COPY --chmod=0555 runtime/fabric-runtime.py /usr/local/bin/tali-fabric"),
    "Shared stage must install tali-fabric once for all platforms",
  );
});

test("purify-openclaw.sh verifies required extensions instead of hardcoding total plugin count", async () => {
  const script = await readFile(
    resolve(root, "deploy/docker/agents/scripts/purify-openclaw.sh"),
    "utf8",
  );
  assert.doesNotMatch(script, /manifest_count.*!=\s*"5"/);
  for (const ext of ["openai", "memory-core", "browser", "document-extract", "web-readability"]) {
    assert.ok(script.includes(ext), `Missing required extension check: ${ext}`);
  }
});

test("fabric-runtime.py preserves public fabric-agent-ctl schema and fast check path", async () => {
  const runtime = await readFile(resolve(root, "runtime/fabric-runtime.py"), "utf8");
  assert.ok(runtime.includes("fabric.agent/v1alpha1"));
  assert.ok(runtime.includes("TALI_CODEX_BIN"));
  assert.ok(runtime.includes("TALI_CLAUDE_BIN"));
  assert.ok(runtime.includes("sys.argv[1] == 'check'"));
});
