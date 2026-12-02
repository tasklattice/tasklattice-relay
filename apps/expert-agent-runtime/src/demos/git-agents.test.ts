import { execFile as execFileCallback } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  extractGitTarget,
  runGitActivityDigest,
  runPullRequestRiskScanner,
  runReleaseNotesComposer,
} from "./git-agents.js";

const execFile = promisify(execFileCallback);

async function git(cwd: string, args: string[]) {
  await execFile("git", args, {
    cwd,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "Alice Dev",
      GIT_AUTHOR_EMAIL: "alice@example.com",
      GIT_COMMITTER_NAME: "Alice Dev",
      GIT_COMMITTER_EMAIL: "alice@example.com",
    },
  });
}

describe("Git provider-agnostic A2A agents", () => {
  let rootDir = "";
  let repoUrl = "";

  beforeAll(async () => {
    rootDir = await mkdtemp(join(tmpdir(), "tali-git-test-"));
    const workDir = join(rootDir, "sample-repo");
    await mkdir(join(workDir, "src/auth"), { recursive: true });
    await mkdir(join(workDir, "prisma/migrations/001_init"), { recursive: true });

    await git(workDir, ["init", "-b", "main"]);
    await writeFile(join(workDir, "README.md"), "# Sample Repo\n");
    await git(workDir, ["add", "."]);
    await git(workDir, ["commit", "-m", "chore: initial repository setup"]);
    await git(workDir, ["tag", "v1.0.0"]);

    await writeFile(join(workDir, "src/app.ts"), "export const version = '1.1.0';\n");
    await git(workDir, ["add", "."]);
    await git(workDir, ["commit", "-m", "feat(core): add repository summary endpoint"]);

    await writeFile(
      join(workDir, "src/auth/token-policy.ts"),
      "export function verifyToken(token: string) { return token.length > 10; }\n",
    );
    await writeFile(
      join(workDir, "prisma/migrations/001_init/migration.sql"),
      "ALTER TABLE sessions ADD COLUMN revoked_at TIMESTAMP;\n",
    );
    await git(workDir, ["add", "."]);
    await git(workDir, ["commit", "-m", "fix(auth): enforce token revocation check"]);
    await git(workDir, ["tag", "v1.1.0"]);

    repoUrl = `file://${workDir}`;
  });

  afterAll(async () => {
    if (rootDir) await rm(rootDir, { recursive: true, force: true });
  });

  it("parses GitHub, Bitbucket, GitLab, and generic Git URLs", () => {
    expect(extractGitTarget("Scan https://github.com/acme/payments/pull/42")).toMatchObject({
      provider: "GitHub",
      cloneUrl: "https://github.com/acme/payments.git",
      displayRepo: "acme/payments",
      prKind: "github",
      prNumber: "42",
    });

    expect(extractGitTarget("Review https://bitbucket.org/teamx/core-api/pull-requests/17")).toMatchObject({
      provider: "Bitbucket",
      cloneUrl: "https://bitbucket.org/teamx/core-api.git",
      displayRepo: "teamx/core-api",
      prKind: "bitbucket",
      prNumber: "17",
    });

    expect(extractGitTarget("Inspect https://gitlab.com/org/platform/relay/-/merge_requests/9")).toMatchObject({
      provider: "GitLab",
      cloneUrl: "https://gitlab.com/org/platform/relay.git",
      displayRepo: "org/platform/relay",
      prKind: "gitlab",
      prNumber: "9",
    });

    expect(extractGitTarget("Digest https://git.internal.example/infra/service.git")).toMatchObject({
      provider: "Git",
      cloneUrl: "https://git.internal.example/infra/service.git",
      displayRepo: "infra/service",
    });
  });

  it("runs Git Activity Digest against a real Git repository", async () => {
    const result = await runGitActivityDigest(
      `Summarize last 7 days of commits for ${repoUrl}`,
      { allowLocalRepos: true },
    );

    expect(result.data).toMatchObject({
      repository: "sample-repo",
      commitCount: 3,
      contributorCount: 1,
    });
    expect(result.text).toContain("Git Activity Digest — sample-repo");
    expect(result.text).toContain("Alice Dev");
    expect(result.text).toContain("feat(core): add repository summary endpoint");
    expect(result.traceEvents.map((e) => e.step)).toEqual([
      "Parse target",
      "Fetch Git repository",
      "Analyze commit activity",
      "Compose digest",
    ]);
  });

  it("runs Pull Request Risk Scanner on a real Git range and detects auth + migration + missing test risks", async () => {
    const result = await runPullRequestRiskScanner(
      `Scan ${repoUrl} v1.0.0..v1.1.0 for merge risks`,
      { allowLocalRepos: true },
    );

    expect(result.data).toMatchObject({
      risk: "HIGH",
      fileCount: 3,
    });
    expect(result.text).toContain("Security & authorization surface");
    expect(result.text).toContain("Database schema or migration change");
    expect(result.text).toContain("Missing test changes");
    expect(result.text).toContain("src/auth/token-policy.ts");
  });

  it("runs Pull Request Risk Scanner on a pasted unified diff", async () => {
    const diffPrompt = [
      "diff --git a/src/auth/rbac.ts b/src/auth/rbac.ts",
      "--- a/src/auth/rbac.ts",
      "+++ b/src/auth/rbac.ts",
      "@@ -1,2 +1,3 @@",
      "+export const allowAdmin = true;",
    ].join("\n");

    const result = await runPullRequestRiskScanner(diffPrompt);
    expect(result.data).toMatchObject({
      mode: "pasted-diff",
      risk: "HIGH",
      fileCount: 1,
    });
    expect(result.text).toContain("src/auth/rbac.ts");
  });

  it("runs Release Notes Composer across real Git tags", async () => {
    const result = await runReleaseNotesComposer(
      `Generate release notes for ${repoUrl} v1.0.0..v1.1.0`,
      { allowLocalRepos: true },
    );

    expect(result.data).toMatchObject({
      range: "v1.0.0..v1.1.0",
      commitCount: 2,
      featureCount: 1,
      fixCount: 1,
    });
    expect(result.text).toContain("What's new");
    expect(result.text).toContain("core: add repository summary endpoint");
    expect(result.text).toContain("auth: enforce token revocation check");
    expect(result.text).toContain("Database migration touched");
  });
});
