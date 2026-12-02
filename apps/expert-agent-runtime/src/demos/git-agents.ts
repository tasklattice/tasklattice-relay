import { execFile as execFileCallback } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);

const GIT_TIMEOUT_MS = 25_000;
const HTTP_TIMEOUT_MS = 15_000;
const MAX_BUFFER_BYTES = 8 * 1024 * 1024;
const MAX_CLONE_DEPTH = 60;

export type GitProviderKind = "GitHub" | "Bitbucket" | "GitLab" | "Git";

export interface GitAgentTraceEvent {
  step: string;
  status: "COMPLETED" | "FAILED";
  summary: string;
  occurredAt: string;
  attributes: Record<string, boolean | number | string | null>;
}

export interface GitAgentRunResult {
  text: string;
  traceEvents: GitAgentTraceEvent[];
  data: Record<string, unknown>;
}

export interface GitAgentOptions {
  allowLocalRepos?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface ParsedGitTarget {
  rawUrl: string;
  cloneUrl: string;
  displayRepo: string;
  provider: GitProviderKind;
  branch?: string;
  prNumber?: string;
  prKind?: "github" | "bitbucket" | "gitlab";
  ownerPath?: string;
  repoName?: string;
  compareBase?: string;
  compareHead?: string;
}

interface ParsedCommit {
  sha: string;
  shortSha: string;
  author: string;
  date: string;
  subject: string;
  body: string;
  files: Array<{ path: string; added: number; deleted: number }>;
}

interface ParsedDiffFile {
  path: string;
  added: number;
  deleted: number;
  addedLines: string[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function traceEvent(
  step: string,
  summary: string,
  attributes: Record<string, boolean | number | string | null> = {},
  status: "COMPLETED" | "FAILED" = "COMPLETED",
): GitAgentTraceEvent {
  return {
    step,
    status,
    summary,
    occurredAt: nowIso(),
    attributes,
  };
}

function safeGitEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "echo",
    GIT_LFS_SKIP_SMUDGE: "1",
    LC_ALL: "C",
  };
}

function isSafeRefName(ref: string): boolean {
  return (
    ref.length > 0
    && ref.length <= 200
    && !ref.startsWith("-")
    && !ref.includes("..")
    && !/[\s~^:?*[\\\x00-\x1f]/.test(ref)
  );
}

function isSafeRevisionExpr(expr: string): boolean {
  return (
    expr.length > 0
    && expr.length <= 240
    && !expr.startsWith("-")
    && /^[A-Za-z0-9._/~^@-]+$/.test(expr)
  );
}

function detectProvider(hostname: string): GitProviderKind {
  const host = hostname.toLowerCase();
  if (host === "github.com" || host.endsWith(".github.com")) return "GitHub";
  if (host === "bitbucket.org" || host.endsWith(".bitbucket.org") || host.includes("bitbucket")) {
    return "Bitbucket";
  }
  if (host === "gitlab.com" || host.endsWith(".gitlab.com") || host.includes("gitlab")) {
    return "GitLab";
  }
  return "Git";
}

function validateCloneUrl(url: URL, allowLocalRepos: boolean): void {
  if (url.protocol === "file:") {
    if (!allowLocalRepos) {
      throw new Error("Local file:// Git URLs are not permitted. Provide an https:// or http:// Git repository URL.");
    }
    return;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`Unsupported Git URL scheme "${url.protocol}". Use https:// or http://.`);
  }
  if (url.username || url.password) {
    throw new Error("Embedded credentials in Git URLs are not permitted.");
  }
  const host = url.hostname.toLowerCase();
  if (host === "169.254.169.254" || host === "metadata.google.internal") {
    throw new Error("Metadata service addresses are not permitted.");
  }
}

export function extractGitTarget(
  prompt: string,
  allowLocalRepos = false,
): ParsedGitTarget | undefined {
  const urlMatches = prompt.match(/(?:https?|file):\/\/[^\s<>()[\]"'`,;]+/gi);
  if (!urlMatches?.length) return undefined;

  for (const candidateRaw of urlMatches) {
    const cleaned = candidateRaw.replace(/[.,;:!?)'"\]]+$/, "");
    let parsed: URL;
    try {
      parsed = new URL(cleaned);
    } catch {
      continue;
    }
    validateCloneUrl(parsed, allowLocalRepos);

    if (parsed.protocol === "file:") {
      const segments = parsed.pathname.split("/").filter(Boolean);
      const repoName = (segments.at(-1) ?? "local-repo").replace(/\.git$/i, "");
      return {
        rawUrl: cleaned,
        cloneUrl: cleaned,
        displayRepo: repoName,
        provider: "Git",
        repoName,
      };
    }

    const provider = detectProvider(parsed.hostname);
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length < 2) continue;

    // GitHub PR / compare / tree URLs
    if (provider === "GitHub") {
      const owner = segments[0]!;
      const repoRaw = segments[1]!;
      const section = segments[2];
      const fourth = segments[3];
      const rest = segments.slice(4);
      const repo = repoRaw.replace(/\.git$/i, "");
      const cloneUrl = `${parsed.origin}/${owner}/${repo}.git`;
      const target: ParsedGitTarget = {
        rawUrl: cleaned,
        cloneUrl,
        displayRepo: `${owner}/${repo}`,
        provider,
        ownerPath: owner,
        repoName: repo,
      };
      if (section === "pull" && fourth && /^\d+$/.test(fourth)) {
        target.prNumber = fourth;
        target.prKind = "github";
      } else if (section === "compare" && fourth) {
        const range = [fourth, ...rest].join("/");
        const parts = range.split(/\.\.\.|\.\./);
        if (parts.length === 2 && parts[0] && parts[1]) {
          target.compareBase = decodeURIComponent(parts[0]);
          target.compareHead = decodeURIComponent(parts[1]);
        }
      } else if ((section === "tree" || section === "commits") && fourth) {
        target.branch = decodeURIComponent(fourth);
      }
      return target;
    }

    // Bitbucket PR / compare / src URLs
    if (provider === "Bitbucket") {
      const workspace = segments[0]!;
      const repoRaw = segments[1]!;
      const section = segments[2];
      const fourth = segments[3];
      const rest = segments.slice(4);
      const repo = repoRaw.replace(/\.git$/i, "");
      const cloneUrl = `${parsed.origin}/${workspace}/${repo}.git`;
      const target: ParsedGitTarget = {
        rawUrl: cleaned,
        cloneUrl,
        displayRepo: `${workspace}/${repo}`,
        provider,
        ownerPath: workspace,
        repoName: repo,
      };
      if (section === "pull-requests" && fourth && /^\d+$/.test(fourth)) {
        target.prNumber = fourth;
        target.prKind = "bitbucket";
      } else if (section === "branches" && fourth === "compare" && rest[0]) {
        const range = rest.join("/");
        const parts = range.split(/\.\.\.|\.\./);
        // Bitbucket compare URLs use source..destination
        if (parts.length === 2 && parts[0] && parts[1]) {
          target.compareHead = decodeURIComponent(parts[0]);
          target.compareBase = decodeURIComponent(parts[1]);
        }
      } else if ((section === "src" || section === "commits" || section === "branch") && fourth) {
        target.branch = decodeURIComponent(fourth);
      }
      return target;
    }

    // GitLab MR / compare / tree URLs (supports nested groups via /-/ delimiter)
    if (provider === "GitLab") {
      const dashIndex = segments.indexOf("-");
      const projectSegments = dashIndex >= 2 ? segments.slice(0, dashIndex) : segments;
      const repoRaw = projectSegments.at(-1)!;
      const repo = repoRaw.replace(/\.git$/i, "");
      const ownerPath = projectSegments.slice(0, -1).join("/");
      const projectPath = `${ownerPath}/${repo}`;
      const cloneUrl = `${parsed.origin}/${projectPath}.git`;
      const target: ParsedGitTarget = {
        rawUrl: cleaned,
        cloneUrl,
        displayRepo: projectPath,
        provider,
        ownerPath,
        repoName: repo,
      };
      if (dashIndex >= 2) {
        const section = segments[dashIndex + 1];
        const fourth = segments[dashIndex + 2];
        const rest = segments.slice(dashIndex + 3);
        if (section === "merge_requests" && fourth && /^\d+$/.test(fourth)) {
          target.prNumber = fourth;
          target.prKind = "gitlab";
        } else if (section === "compare" && fourth) {
          const range = [fourth, ...rest].join("/");
          const parts = range.split(/\.\.\.|\.\./);
          if (parts.length === 2 && parts[0] && parts[1]) {
            target.compareBase = decodeURIComponent(parts[0]);
            target.compareHead = decodeURIComponent(parts[1]);
          }
        } else if ((section === "tree" || section === "commits") && fourth) {
          target.branch = decodeURIComponent(fourth);
        }
      }
      return target;
    }

    // Generic Git server (Gitea, Forgejo, Azure DevOps, self-hosted Git)
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    const repo = (segments.at(-1) ?? "repository").replace(/\.git$/i, "");
    const displayRepo = cleanPath.replace(/^\//, "").replace(/\.git$/i, "");
    return {
      rawUrl: cleaned,
      cloneUrl: `${parsed.origin}${cleanPath}`,
      displayRepo,
      provider,
      repoName: repo,
    };
  }

  return undefined;
}

function extractRevisionRange(prompt: string): { base: string; head: string } | undefined {
  const withoutUrls = prompt.replace(/(?:https?|file):\/\/\S+/gi, " ");
  const match = withoutUrls.match(
    /(?:^|[\s(`'"])([A-Za-z0-9._/~^@-]+)\.\.\.?([A-Za-z0-9._/~^@-]+)(?:$|[\s)`'".,;])/,
  );
  if (!match?.[1] || !match[2]) return undefined;
  const base = match[1];
  const head = match[2];
  if (!isSafeRevisionExpr(base) || !isSafeRevisionExpr(head)) return undefined;
  return { base, head };
}

function extractBranchHint(prompt: string): string | undefined {
  const match = prompt.match(/(?:branch|分支)\s*[:=]?\s*([A-Za-z0-9._/-]+)/i);
  if (!match?.[1]) return undefined;
  return isSafeRefName(match[1]) ? match[1] : undefined;
}

function extractDaysWindow(prompt: string): { days: number; label: string } {
  const lower = prompt.toLowerCase();
  const daysMatch = lower.match(/(?:last|past|recent|最近|过去)\s*(\d{1,3})\s*(?:days?|d|天)/i)
    ?? lower.match(/\b(\d{1,3})d\b/i);
  if (daysMatch?.[1]) {
    const days = Math.min(Math.max(Number(daysMatch[1]), 1), 365);
    return { days, label: `last ${days} day${days === 1 ? "" : "s"}` };
  }
  const hoursMatch = lower.match(/\b(\d{1,3})h\b/i);
  if (hoursMatch?.[1]) {
    const hours = Math.min(Math.max(Number(hoursMatch[1]), 1), 720);
    return { days: Math.max(1, Math.ceil(hours / 24)), label: `last ${hours}h` };
  }
  if (/\b(today|daily|24\s*hours?)\b|今天|今日|每日/i.test(prompt)) {
    return { days: 1, label: "last 24 hours" };
  }
  if (/\b(month|30\s*days?)\b|本月|一个月/i.test(prompt)) {
    return { days: 30, label: "last 30 days" };
  }
  return { days: 7, label: "last 7 days" };
}

async function runGit(
  args: string[],
  cwd?: string,
  timeoutMs = GIT_TIMEOUT_MS,
): Promise<string> {
  const { stdout } = await execFile("git", args, {
    cwd,
    env: safeGitEnv(),
    timeout: timeoutMs,
    maxBuffer: MAX_BUFFER_BYTES,
  });
  return stdout;
}

async function withBareClone<T>(
  target: ParsedGitTarget,
  options: GitAgentOptions,
  fn: (repoDir: string) => Promise<T>,
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? GIT_TIMEOUT_MS;
  const tempRoot = await mkdtemp(join(tmpdir(), "tali-git-agent-"));
  const repoDir = join(tempRoot, "repo.git");
  try {
    const cloneArgs = ["clone", "--bare", `--depth=${MAX_CLONE_DEPTH}`];
    if (target.branch && isSafeRefName(target.branch)) {
      cloneArgs.push("--branch", target.branch);
    }
    cloneArgs.push("--", target.cloneUrl, repoDir);
    try {
      await runGit(cloneArgs, undefined, timeoutMs);
    } catch (error) {
      // Retry without --branch if branch wasn't found at clone time
      if (target.branch) {
        await rm(repoDir, { recursive: true, force: true });
        await runGit(
          ["clone", "--bare", `--depth=${MAX_CLONE_DEPTH}`, "--", target.cloneUrl, repoDir],
          undefined,
          timeoutMs,
        );
      } else {
        throw error;
      }
    }
    return await fn(repoDir);
  } finally {
    await rm(tempRoot, { recursive: true, force: true });
  }
}

function parseGitLogWithNumstat(raw: string): ParsedCommit[] {
  const records = raw.split("\x1e").map((chunk) => chunk.trim()).filter(Boolean);
  const commits: ParsedCommit[] = [];
  for (const record of records) {
    const [headerPart, ...statLines] = record.split("\n");
    if (!headerPart) continue;
    const fields = headerPart.split("\x1f");
    if (fields.length < 5) continue;
    const sha = fields[0] ?? "";
    const shortSha = fields[1] ?? "";
    const author = fields[2] ?? "";
    const date = fields[3] ?? "";
    const subject = fields[4] ?? "";
    const body = fields[5] ?? "";
    const files: Array<{ path: string; added: number; deleted: number }> = [];
    for (const line of statLines) {
      const match = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
      if (!match?.[1] || !match[2] || !match[3]) continue;
      files.push({
        added: match[1] === "-" ? 0 : Number(match[1]),
        deleted: match[2] === "-" ? 0 : Number(match[2]),
        path: match[3].trim(),
      });
    }
    commits.push({
      sha: sha.trim(),
      shortSha: shortSha.trim(),
      author: author.trim(),
      date: date.trim(),
      subject: subject.trim(),
      body: body.trim(),
      files,
    });
  }
  return commits;
}

async function readCommits(
  repoDir: string,
  extraArgs: string[],
  timeoutMs = GIT_TIMEOUT_MS,
): Promise<ParsedCommit[]> {
  const format = "%x1e%H%x1f%h%x1f%an%x1f%cs%x1f%s%x1f%b";
  const output = await runGit(
    ["log", `--format=${format}`, "--numstat", ...extraArgs],
    repoDir,
    timeoutMs,
  );
  return parseGitLogWithNumstat(output);
}

function parseUnifiedDiff(diffText: string): ParsedDiffFile[] {
  const files: ParsedDiffFile[] = [];
  let current: ParsedDiffFile | undefined;

  for (const line of diffText.split(/\r?\n/)) {
    const gitHeader = line.match(/^diff --git a\/.+ b\/(.+)$/);
    if (gitHeader?.[1]) {
      current = { path: gitHeader[1].trim(), added: 0, deleted: 0, addedLines: [] };
      files.push(current);
      continue;
    }
    if (line.startsWith("+++ b/")) {
      const path = line.slice("+++ b/".length).trim();
      if (!current || current.path !== path) {
        current = { path, added: 0, deleted: 0, addedLines: [] };
        files.push(current);
      }
      continue;
    }
    if (!current) continue;
    if (line.startsWith("+") && !line.startsWith("+++")) {
      current.added += 1;
      if (current.addedLines.length < 400) current.addedLines.push(line.slice(1));
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      current.deleted += 1;
    }
  }
  return files;
}

function looksLikeUnifiedDiff(text: string): boolean {
  return /(?:^|\n)diff --git a\/.+ b\//.test(text)
    || (/(?:^|\n)--- a\//.test(text) && /(?:^|\n)\+\+\+ b\//.test(text));
}

function parsePastedCommitLines(prompt: string): ParsedCommit[] {
  const lines = prompt
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-*•]\s*/, "").trim())
    .filter((line) => line.length >= 6);
  const conventional = /^(?:([0-9a-f]{7,40})\s+)?((?:feat|fix|perf|refactor|docs|chore|build|ci|test|security|style|revert)(?:\([^)]+\))?!?: .+)$/i;
  const shaPrefixed = /^([0-9a-f]{7,40})\s+(.+)$/i;

  const parsed: ParsedCommit[] = [];
  for (const line of lines) {
    const conv = line.match(conventional);
    if (conv?.[2]) {
      parsed.push({
        sha: conv[1] ?? `pasted-${parsed.length + 1}`,
        shortSha: (conv[1] ?? `c${parsed.length + 1}`).slice(0, 7),
        author: "Contributor",
        date: nowIso().slice(0, 10),
        subject: conv[2].trim(),
        body: "",
        files: [],
      });
      continue;
    }
    const shaMatch = line.match(shaPrefixed);
    if (shaMatch?.[1] && shaMatch[2]) {
      parsed.push({
        sha: shaMatch[1],
        shortSha: shaMatch[1].slice(0, 7),
        author: "Contributor",
        date: nowIso().slice(0, 10),
        subject: shaMatch[2].trim(),
        body: "",
        files: [],
      });
    }
  }
  return parsed;
}

function classifyCommit(subject: string): {
  type: "breaking" | "feat" | "fix" | "perf" | "security" | "docs" | "chore" | "other";
  cleanSubject: string;
} {
  const breaking = /^[a-z]+(?:\([^)]+\))?!:/.test(subject) || /breaking change/i.test(subject);
  const match = subject.match(/^([a-z]+)(?:\(([^)]+)\))?!?: (.+)$/i);
  if (!match?.[1] || !match[3]) {
    return { type: breaking ? "breaking" : "other", cleanSubject: subject };
  }
  const rawType = match[1];
  const scope = match[2];
  const rest = match[3];
  const label = scope ? `${scope}: ${rest}` : rest;
  if (breaking) return { type: "breaking", cleanSubject: label };
  const lowered = rawType.toLowerCase();
  if (lowered === "feat") return { type: "feat", cleanSubject: label };
  if (lowered === "fix") return { type: "fix", cleanSubject: label };
  if (lowered === "perf") return { type: "perf", cleanSubject: label };
  if (lowered === "security" || lowered === "sec") return { type: "security", cleanSubject: label };
  if (lowered === "docs") return { type: "docs", cleanSubject: label };
  if (["chore", "ci", "build", "style", "test"].includes(lowered)) {
    return { type: "chore", cleanSubject: label };
  }
  return { type: "other", cleanSubject: label };
}

function topArea(filePath: string): string {
  const parts = filePath.split("/").filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? "(root)";
  return `${parts[0]}/${parts[1]}`;
}

function formatGitError(target: ParsedGitTarget, error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (/Authentication failed|could not read Username|Repository not found|403|401/i.test(raw)) {
    return `Unable to access ${target.provider} repository ${target.displayRepo} anonymously (repository may be private or require credentials).`;
  }
  if (/ETIMEDOUT|timed out|killed/i.test(raw)) {
    return `Timed out fetching ${target.provider} repository ${target.displayRepo}.`;
  }
  const firstLine = (raw.split("\n")[0] ?? raw).slice(0, 240);
  return `Git operation failed for ${target.displayRepo}: ${firstLine}`;
}

// ---------------------------------------------------------------------------
// 1. Git Activity Digest
// ---------------------------------------------------------------------------

export async function runGitActivityDigest(
  prompt: string,
  options: GitAgentOptions = {},
): Promise<GitAgentRunResult> {
  const trace: GitAgentTraceEvent[] = [];
  const target = extractGitTarget(prompt, options.allowLocalRepos);
  const window = extractDaysWindow(prompt);

  if (!target) {
    const pasted = parsePastedCommitLines(prompt);
    if (pasted.length > 0) {
      trace.push(traceEvent("Parse target", "Parsed pasted commit log from task input.", { mode: "pasted", commits: pasted.length }));
      trace.push(traceEvent("Analyze commit activity", `Summarized ${pasted.length} pasted commits.`, { commits: pasted.length }));
      trace.push(traceEvent("Compose digest", "Built activity summary from pasted commits.", { mode: "pasted" }));
      const breakdown = summarizeCommitTypes(pasted);
      const text = [
        "Git Activity Digest (pasted commit log)",
        "",
        `Commits analyzed: ${pasted.length}`,
        `Breakdown: ${breakdown}`,
        "",
        "Recent commits",
        ...pasted.slice(0, 12).map((c) => `• ${c.shortSha} — ${c.subject}`),
      ].join("\n");
      return {
        text,
        traceEvents: trace,
        data: { mode: "pasted", commitCount: pasted.length },
      };
    }

    trace.push(traceEvent("Parse target", "No Git repository URL or commit log found in prompt.", { missingTarget: true }));
    const text = [
      "Git Activity Digest requires a Git repository URL (GitHub, Bitbucket, GitLab, or any Git host) or a pasted git log.",
      "",
      "Examples:",
      "• Summarize last 7 days of activity for https://github.com/octocat/Hello-World",
      "• Digest commits over 30d for https://bitbucket.org/<workspace>/<repo>",
      "• Summarize recent changes in https://gitlab.com/<group>/<repo>",
    ].join("\n");
    return {
      text,
      traceEvents: trace,
      data: { needsInput: true },
    };
  }

  const branchHint = target.branch ?? extractBranchHint(prompt);
  if (branchHint) target.branch = branchHint;

  trace.push(
    traceEvent("Parse target", `Resolved ${target.provider} repository ${target.displayRepo} (${window.label}).`, {
      provider: target.provider,
      repo: target.displayRepo,
      windowDays: window.days,
    }),
  );

  try {
    return await withBareClone(target, options, async (repoDir) => {
      const timeoutMs = options.timeoutMs ?? GIT_TIMEOUT_MS;
      const defaultBranch = (await runGit(["symbolic-ref", "--short", "HEAD"], repoDir, timeoutMs).catch(() => "HEAD")).trim();
      const branchesRaw = await runGit(["for-each-ref", "--format=%(refname:short)", "refs/heads"], repoDir, timeoutMs).catch(() => "");
      const tagsRaw = await runGit(["tag", "--sort=-creatordate"], repoDir, timeoutMs).catch(() => "");
      const branches = branchesRaw.split("\n").map((b) => b.trim()).filter(Boolean);
      const recentTags = tagsRaw.split("\n").map((t) => t.trim()).filter(Boolean).slice(0, 5);

      trace.push(
        traceEvent("Fetch Git repository", `Cloned ${target.displayRepo} (${defaultBranch}, shallow depth ${MAX_CLONE_DEPTH}).`, {
          provider: target.provider,
          branch: defaultBranch,
          branches: branches.length,
        }),
      );

      let commits = await readCommits(repoDir, [`--since=${window.days}.days.ago`, "--max-count=50"], timeoutMs);
      let usedFallback = false;
      if (commits.length === 0) {
        commits = await readCommits(repoDir, ["--max-count=15"], timeoutMs);
        usedFallback = true;
      }

      const authors = new Map<string, { commits: number; added: number; deleted: number }>();
      const areas = new Map<string, { touches: number; added: number; deleted: number }>();
      let totalAdded = 0;
      let totalDeleted = 0;

      for (const commit of commits) {
        const entry = authors.get(commit.author) ?? { commits: 0, added: 0, deleted: 0 };
        entry.commits += 1;
        for (const file of commit.files) {
          entry.added += file.added;
          entry.deleted += file.deleted;
          totalAdded += file.added;
          totalDeleted += file.deleted;
          const areaKey = topArea(file.path);
          const area = areas.get(areaKey) ?? { touches: 0, added: 0, deleted: 0 };
          area.touches += 1;
          area.added += file.added;
          area.deleted += file.deleted;
          areas.set(areaKey, area);
        }
        authors.set(commit.author, entry);
      }

      const topAuthors = [...authors.entries()]
        .sort((a, b) => b[1].commits - a[1].commits)
        .slice(0, 6);
      const topAreas = [...areas.entries()]
        .sort((a, b) => b[1].touches - a[1].touches || (b[1].added + b[1].deleted) - (a[1].added + a[1].deleted))
        .slice(0, 6);

      trace.push(
        traceEvent(
          "Analyze commit activity",
          `Analyzed ${commits.length} commits from ${authors.size} contributors (+${totalAdded}/-${totalDeleted} lines).`,
          {
            commitCount: commits.length,
            authorCount: authors.size,
            fallbackHistory: usedFallback,
          },
        ),
      );

      const breakdown = summarizeCommitTypes(commits);
      const timeframeNote = usedFallback
        ? `No commits in ${window.label}; showing latest ${commits.length} commits`
        : `${window.label} (${commits.length} commits)`;

      const lines = [
        `Git Activity Digest — ${target.displayRepo} (${target.provider})`,
        "",
        `Branch: ${defaultBranch} | Window: ${timeframeNote}`,
        `Diff volume: +${totalAdded} / -${totalDeleted} lines across ${areas.size} areas | Contributors: ${authors.size}`,
        `Commit mix: ${breakdown}`,
        ...(recentTags.length ? [`Latest tags: ${recentTags.join(", ")}`] : []),
        "",
        "Top contributors",
        ...(topAuthors.length
          ? topAuthors.map(([name, stats]) => `• ${name} — ${stats.commits} commit${stats.commits === 1 ? "" : "s"} (+${stats.added}/-${stats.deleted})`)
          : ["• No commits found in repository history."]),
        "",
        "Active areas",
        ...(topAreas.length
          ? topAreas.map(([area, stats]) => `• ${area} — ${stats.touches} file change${stats.touches === 1 ? "" : "s"} (+${stats.added}/-${stats.deleted})`)
          : ["• No file changes recorded in inspected commits."]),
        "",
        "Recent commits",
        ...commits.slice(0, 10).map((c) => `• ${c.shortSha} (${c.date}) ${c.subject} — ${c.author}`),
      ];

      trace.push(
        traceEvent("Compose digest", `Composed activity digest for ${target.displayRepo}.`, {
          provider: target.provider,
          commitCount: commits.length,
        }),
      );

      return {
        text: lines.join("\n"),
        traceEvents: trace,
        data: {
          provider: target.provider,
          repository: target.displayRepo,
          branch: defaultBranch,
          windowLabel: window.label,
          usedFallback,
          commitCount: commits.length,
          contributorCount: authors.size,
          totalAdded,
          totalDeleted,
          topAreas: topAreas.map(([area, stats]) => ({ area, ...stats })),
        },
      };
    });
  } catch (error) {
    const message = formatGitError(target, error);
    trace.push(traceEvent("Fetch Git repository", message, { error: true }, "FAILED"));
    throw new Error(message);
  }
}

function summarizeCommitTypes(commits: ParsedCommit[]): string {
  const counts: Record<string, number> = {};
  for (const commit of commits) {
    const { type } = classifyCommit(commit.subject);
    counts[type] = (counts[type] ?? 0) + 1;
  }
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return entries.length
    ? entries.map(([k, v]) => `${k}: ${v}`).join(", ")
    : "none";
}

// ---------------------------------------------------------------------------
// 2. Pull Request Risk Scanner
// ---------------------------------------------------------------------------

interface RiskSignal {
  severity: "HIGH" | "MEDIUM" | "LOW";
  category: string;
  detail: string;
  files: string[];
}

function evaluateDiffRisk(files: ParsedDiffFile[]): {
  level: "HIGH" | "MEDIUM" | "LOW";
  score: number;
  totalAdded: number;
  totalDeleted: number;
  signals: RiskSignal[];
  gates: string[];
} {
  let score = 0;
  const signals: RiskSignal[] = [];
  const gates = new Set<string>();

  const totalAdded = files.reduce((sum, f) => sum + f.added, 0);
  const totalDeleted = files.reduce((sum, f) => sum + f.deleted, 0);

  const authFiles = files.filter((f) =>
    /(?:^|\/)(?:auth|rbac|acl|policy|policies|permission|permissions|security|oauth|jwt|token|session|secret|crypto|cors)/i.test(f.path),
  );
  if (authFiles.length) {
    score += 35;
    signals.push({
      severity: "HIGH",
      category: "Security & authorization surface",
      detail: `${authFiles.length} security/auth-related file(s) modified.`,
      files: authFiles.map((f) => f.path),
    });
    gates.add("Security or auth-owner code review before merge");
  }

  const secretMatches = files.filter((f) =>
    f.addedLines.some((line) =>
      /(?:AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,})/.test(line),
    ),
  );
  if (secretMatches.length) {
    score += 50;
    signals.push({
      severity: "HIGH",
      category: "Potential credential or private key literal",
      detail: `Added lines match secret/key patterns in ${secretMatches.length} file(s).`,
      files: secretMatches.map((f) => f.path),
    });
    gates.add("Block merge until suspected credentials are removed and rotated");
  }

  const dbFiles = files.filter((f) =>
    /(?:prisma\/migrations|migrations\/|schema\.prisma|alembic|flyway|liquibase|\.sql$)/i.test(f.path)
    || f.addedLines.some((line) => /\b(?:DROP TABLE|ALTER TABLE|DROP COLUMN|TRUNCATE)\b/i.test(line)),
  );
  if (dbFiles.length) {
    score += 30;
    signals.push({
      severity: "HIGH",
      category: "Database schema or migration change",
      detail: `${dbFiles.length} database/migration file(s) touched.`,
      files: dbFiles.map((f) => f.path),
    });
    gates.add("Verify backward-compatible migration and rollback plan in staging");
  }

  const infraFiles = files.filter((f) =>
    /(?:Dockerfile|helm\/|Chart\.yaml|values\.ya?ml|k8s\/|kubernetes\/|terraform\/|\.tf$|\.github\/workflows\/|bitbucket-pipelines\.ya?ml|\.gitlab-ci\.ya?ml)/i.test(f.path),
  );
  if (infraFiles.length) {
    score += 20;
    signals.push({
      severity: "MEDIUM",
      category: "Build, CI/CD, or runtime infrastructure",
      detail: `${infraFiles.length} deployment/pipeline file(s) modified.`,
      files: infraFiles.map((f) => f.path),
    });
    gates.add("Run container build and deployment smoke check");
  }

  const depFiles = files.filter((f) =>
    /(?:package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|go\.mod|go\.sum|Cargo\.toml|Cargo\.lock|requirements\.txt|pyproject\.toml|poetry\.lock)$/i.test(f.path),
  );
  if (depFiles.length) {
    score += 10;
    signals.push({
      severity: "LOW",
      category: "Dependency manifest or lockfile update",
      detail: `${depFiles.length} dependency file(s) changed.`,
      files: depFiles.map((f) => f.path),
    });
    gates.add("Confirm dependency vulnerability scan is green");
  }

  const testFiles = files.filter((f) =>
    /(?:\.test\.|\.spec\.|_test\.|__tests__\/|\/tests?\/)/i.test(f.path),
  );
  const codeFiles = files.filter((f) =>
    /\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt|rb|php|cs|cpp|c)$/i.test(f.path)
    && !testFiles.includes(f),
  );
  if (codeFiles.length > 0 && testFiles.length === 0) {
    score += 20;
    signals.push({
      severity: "MEDIUM",
      category: "Missing test changes",
      detail: `${codeFiles.length} production code file(s) changed with 0 corresponding test files modified.`,
      files: codeFiles.slice(0, 6).map((f) => f.path),
    });
    gates.add("Add unit or integration test coverage for changed code paths");
  }

  if (files.length >= 15 || totalAdded + totalDeleted >= 500) {
    score += 15;
    signals.push({
      severity: "MEDIUM",
      category: "Large blast radius",
      detail: `${files.length} files changed (+${totalAdded}/-${totalDeleted} lines).`,
      files: [],
    });
    gates.add("Require two reviewers or split into smaller reviewable PRs");
  }

  const level: "HIGH" | "MEDIUM" | "LOW" = score >= 50 ? "HIGH" : score >= 20 ? "MEDIUM" : "LOW";
  if (gates.size === 0) {
    gates.add("Standard peer review and CI checks");
  }

  return {
    level,
    score: Math.min(score, 100),
    totalAdded,
    totalDeleted,
    signals,
    gates: [...gates],
  };
}

async function fetchBitbucketPrDiff(
  target: ParsedGitTarget,
  fetchImpl: typeof fetch,
): Promise<{ title: string; diff: string; base?: string; head?: string }> {
  const apiBase = `https://api.bitbucket.org/2.0/repositories/${encodeURIComponent(target.ownerPath!)}/${encodeURIComponent(target.repoName!)}/pullrequests/${encodeURIComponent(target.prNumber!)}`;
  const [metaRes, diffRes] = await Promise.all([
    fetchImpl(apiBase, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }),
    fetchImpl(`${apiBase}/diff`, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) }),
  ]);
  if (!diffRes.ok) {
    throw new Error(`Bitbucket API returned HTTP ${diffRes.status} for PR #${target.prNumber}.`);
  }
  const diff = await diffRes.text();
  let title = `PR #${target.prNumber}`;
  let base: string | undefined;
  let head: string | undefined;
  if (metaRes.ok) {
    const meta = await metaRes.json() as {
      title?: string;
      destination?: { branch?: { name?: string } };
      source?: { branch?: { name?: string } };
    };
    if (meta.title) title = `PR #${target.prNumber}: ${meta.title}`;
    base = meta.destination?.branch?.name;
    head = meta.source?.branch?.name;
  }
  return {
    title,
    diff,
    ...(base ? { base } : {}),
    ...(head ? { head } : {}),
  };
}

export async function runPullRequestRiskScanner(
  prompt: string,
  options: GitAgentOptions = {},
): Promise<GitAgentRunResult> {
  const trace: GitAgentTraceEvent[] = [];
  const target = extractGitTarget(prompt, options.allowLocalRepos);

  // Mode A: Direct pasted unified diff
  if (!target && looksLikeUnifiedDiff(prompt)) {
    const files = parseUnifiedDiff(prompt);
    trace.push(traceEvent("Parse target", `Detected pasted unified diff (${files.length} files).`, { mode: "pasted-diff", files: files.length }));
    trace.push(traceEvent("Fetch change diff", "Parsed diff hunks directly from task input.", { files: files.length }));
    const assessment = evaluateDiffRisk(files);
    trace.push(traceEvent("Score risk signals", `Computed ${assessment.level} risk (score ${assessment.score}/100).`, { risk: assessment.level, score: assessment.score }));
    trace.push(traceEvent("Recommend merge gates", `Prepared ${assessment.gates.length} merge gate(s).`, { gateCount: assessment.gates.length }));

    return {
      text: formatRiskReport("Pasted unified diff", "Git", "unified diff", files, assessment),
      traceEvents: trace,
      data: {
        mode: "pasted-diff",
        risk: assessment.level,
        score: assessment.score,
        fileCount: files.length,
        totalAdded: assessment.totalAdded,
        totalDeleted: assessment.totalDeleted,
        signals: assessment.signals,
        gates: assessment.gates,
      },
    };
  }

  if (!target) {
    trace.push(traceEvent("Parse target", "No repository URL, PR URL, or unified diff found in prompt.", { missingTarget: true }));
    const text = [
      "Pull Request Risk Scanner accepts a GitHub/Bitbucket/GitLab PR URL, any Git repository URL (with optional base..head range), or a pasted unified git diff.",
      "",
      "Examples:",
      "• Scan https://github.com/org/repo/pull/142",
      "• Scan https://bitbucket.org/workspace/repo/pull-requests/42",
      "• Scan https://gitlab.com/group/repo/-/merge_requests/19",
      "• Scan https://github.com/org/repo main..feature/auth",
      "• Or paste a unified `git diff` directly into this task.",
    ].join("\n");
    return { text, traceEvents: trace, data: { needsInput: true } };
  }

  const explicitRange = extractRevisionRange(prompt);
  const rangeLabel = target.prNumber
    ? `PR #${target.prNumber}`
    : target.compareBase && target.compareHead
      ? `${target.compareBase}..${target.compareHead}`
      : explicitRange
        ? `${explicitRange.base}..${explicitRange.head}`
        : "latest commit";

  trace.push(
    traceEvent("Parse target", `Resolved ${target.provider} ${target.displayRepo} (${rangeLabel}).`, {
      provider: target.provider,
      repo: target.displayRepo,
      range: rangeLabel,
    }),
  );

  try {
    let diffText = "";
    let resolvedLabel = rangeLabel;

    if (target.prKind === "bitbucket" && target.prNumber) {
      const fetchImpl = options.fetchImpl ?? fetch;
      const pr = await fetchBitbucketPrDiff(target, fetchImpl);
      diffText = pr.diff;
      resolvedLabel = pr.base && pr.head ? `${pr.title} (${pr.base} ← ${pr.head})` : pr.title;
      trace.push(traceEvent("Fetch change diff", `Fetched Bitbucket PR diff for ${target.displayRepo}#${target.prNumber}.`, { provider: "Bitbucket" }));
    } else {
      const fetched = await withBareClone(target, options, async (repoDir) => {
        const timeoutMs = options.timeoutMs ?? GIT_TIMEOUT_MS;
        let baseRef = target.compareBase ?? explicitRange?.base;
        let headRef = target.compareHead ?? explicitRange?.head;

        if (target.prKind === "github" && target.prNumber) {
          await runGit(["fetch", "--depth=30", "origin", `pull/${target.prNumber}/head:refs/heads/pr-${target.prNumber}`], repoDir, timeoutMs);
          baseRef = "HEAD";
          headRef = `refs/heads/pr-${target.prNumber}`;
          resolvedLabel = `PR #${target.prNumber}`;
        } else if (target.prKind === "gitlab" && target.prNumber) {
          await runGit(["fetch", "--depth=30", "origin", `merge-requests/${target.prNumber}/head:refs/heads/mr-${target.prNumber}`], repoDir, timeoutMs);
          baseRef = "HEAD";
          headRef = `refs/heads/mr-${target.prNumber}`;
          resolvedLabel = `MR !${target.prNumber}`;
        } else if (baseRef && headRef) {
          // Fetch requested refs if they aren't already in the shallow clone
          for (const ref of [baseRef, headRef]) {
            if (isSafeRefName(ref) && !ref.includes("~") && !ref.includes("^")) {
              await runGit(["fetch", "--depth=30", "origin", `${ref}:refs/heads/${ref}`], repoDir, timeoutMs).catch(() => undefined);
            }
          }
          resolvedLabel = `${baseRef}..${headRef}`;
        } else {
          // Default to inspecting the latest commit (or merge commit parents)
          const parentsRaw = (await runGit(["rev-list", "--parents", "-n", "1", "HEAD"], repoDir, timeoutMs)).trim();
          const parents = parentsRaw.split(/\s+/).filter(Boolean);
          const headCommit = parents[0];
          const firstParent = parents[1];
          const secondParent = parents[2];
          if (headCommit && firstParent && secondParent) {
            baseRef = firstParent;
            headRef = secondParent;
            resolvedLabel = `merge ${headCommit.slice(0, 7)} (${firstParent.slice(0, 7)}..${secondParent.slice(0, 7)})`;
          } else if (headCommit && firstParent) {
            baseRef = firstParent;
            headRef = headCommit;
            resolvedLabel = `commit ${headCommit.slice(0, 7)}`;
          } else {
            // Initial single-commit repo: diff against empty tree
            baseRef = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
            headRef = "HEAD";
            resolvedLabel = "initial commit";
          }
        }

        const diff = await runGit(["diff", "--unified=1", `${baseRef}..${headRef}`], repoDir, timeoutMs);
        return { diff, resolvedLabel };
      });
      diffText = fetched.diff;
      resolvedLabel = fetched.resolvedLabel;
      trace.push(traceEvent("Fetch change diff", `Computed Git diff for ${target.displayRepo} (${resolvedLabel}).`, { provider: target.provider }));
    }

    const files = parseUnifiedDiff(diffText);
    const assessment = evaluateDiffRisk(files);

    trace.push(
      traceEvent("Score risk signals", `Risk ${assessment.level} (${assessment.score}/100) across ${files.length} files.`, {
        risk: assessment.level,
        score: assessment.score,
        fileCount: files.length,
        signalCount: assessment.signals.length,
      }),
    );
    trace.push(
      traceEvent("Recommend merge gates", `Recommended ${assessment.gates.length} merge gate(s).`, {
        gateCount: assessment.gates.length,
      }),
    );

    return {
      text: formatRiskReport(target.displayRepo, target.provider, resolvedLabel, files, assessment),
      traceEvents: trace,
      data: {
        provider: target.provider,
        repository: target.displayRepo,
        range: resolvedLabel,
        risk: assessment.level,
        score: assessment.score,
        fileCount: files.length,
        totalAdded: assessment.totalAdded,
        totalDeleted: assessment.totalDeleted,
        signals: assessment.signals,
        gates: assessment.gates,
      },
    };
  } catch (error) {
    const message = formatGitError(target, error);
    trace.push(traceEvent("Fetch change diff", message, { error: true }, "FAILED"));
    throw new Error(message);
  }
}

function formatRiskReport(
  repoLabel: string,
  provider: GitProviderKind,
  rangeLabel: string,
  files: ParsedDiffFile[],
  assessment: ReturnType<typeof evaluateDiffRisk>,
): string {
  const lines = [
    `Pull Request Risk Scan — ${repoLabel} (${provider})`,
    "",
    `Scope: ${rangeLabel}`,
    `Risk: ${assessment.level} (${assessment.score}/100) | Files: ${files.length} (+${assessment.totalAdded} / -${assessment.totalDeleted})`,
    "",
    "Detected signals",
    ...(assessment.signals.length
      ? assessment.signals.map((signal) => {
          const suffix = signal.files.length ? ` [${signal.files.slice(0, 4).join(", ")}${signal.files.length > 4 ? ", …" : ""}]` : "";
          return `• [${signal.severity}] ${signal.category}: ${signal.detail}${suffix}`;
        })
      : ["• No elevated risk signals detected in changed files."]),
    "",
    "Recommended merge gates",
    ...assessment.gates.map((gate) => `• ${gate}`),
    "",
    "Changed files",
    ...(files.length
      ? files.slice(0, 12).map((file) => `• ${file.path} (+${file.added}/-${file.deleted})`)
      : ["• No changed files found in diff."]),
    ...(files.length > 12 ? [`• …and ${files.length - 12} more file(s)`] : []),
  ];
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 3. Release Notes Composer
// ---------------------------------------------------------------------------

export async function runReleaseNotesComposer(
  prompt: string,
  options: GitAgentOptions = {},
): Promise<GitAgentRunResult> {
  const trace: GitAgentTraceEvent[] = [];
  const target = extractGitTarget(prompt, options.allowLocalRepos);

  if (!target) {
    const pasted = parsePastedCommitLines(prompt);
    if (pasted.length > 0) {
      trace.push(traceEvent("Parse release range", `Parsed ${pasted.length} pasted commit entries.`, { mode: "pasted", commits: pasted.length }));
      trace.push(traceEvent("Inspect Git commits", `Classified ${pasted.length} commits.`, { commits: pasted.length }));
      const report = buildReleaseNotes("Pasted commits", "Git", "pasted list", pasted);
      trace.push(traceEvent("Group changes", `Grouped ${report.highlights} user-facing items and ${report.operatorNotes.length} operator notes.`, { highlights: report.highlights }));
      trace.push(traceEvent("Compose release notes", "Generated release notes.", { mode: "pasted" }));
      return {
        text: report.text,
        traceEvents: trace,
        data: report.data,
      };
    }

    trace.push(traceEvent("Parse release range", "No Git repository URL or commit list found in prompt.", { missingTarget: true }));
    const text = [
      "Release Notes Composer accepts any Git repository URL (GitHub, Bitbucket, GitLab, or self-hosted Git) with an optional tag/commit range, or a pasted commit list.",
      "",
      "Examples:",
      "• Generate release notes for https://github.com/org/repo v1.2.0..v1.3.0",
      "• Draft release notes for https://bitbucket.org/workspace/repo",
      "• Compose release notes for https://gitlab.com/group/repo HEAD~20..HEAD",
    ].join("\n");
    return { text, traceEvents: trace, data: { needsInput: true } };
  }

  const explicitRange = extractRevisionRange(prompt);
  trace.push(
    traceEvent("Parse release range", `Resolved ${target.provider} repository ${target.displayRepo}.`, {
      provider: target.provider,
      repo: target.displayRepo,
      explicitRange: explicitRange ? `${explicitRange.base}..${explicitRange.head}` : null,
    }),
  );

  try {
    return await withBareClone(target, options, async (repoDir) => {
      const timeoutMs = options.timeoutMs ?? GIT_TIMEOUT_MS;
      let rangeSpec: string | undefined;
      let rangeLabel = "recent commits";

      if (target.compareBase && target.compareHead) {
        rangeSpec = `${target.compareBase}..${target.compareHead}`;
        rangeLabel = rangeSpec;
      } else if (explicitRange) {
        rangeSpec = `${explicitRange.base}..${explicitRange.head}`;
        rangeLabel = rangeSpec;
      } else {
        const tagsRaw = await runGit(["tag", "--sort=-creatordate"], repoDir, timeoutMs).catch(() => "");
        const tags = tagsRaw.split("\n").map((t) => t.trim()).filter(Boolean);
        if (tags.length >= 1) {
          const sinceLatest = await readCommits(repoDir, [`${tags[0]}..HEAD`, "--max-count=50"], timeoutMs).catch(() => []);
          if (sinceLatest.length > 0) {
            rangeSpec = `${tags[0]}..HEAD`;
            rangeLabel = `${tags[0]}..HEAD`;
          } else if (tags.length >= 2) {
            rangeSpec = `${tags[1]}..${tags[0]}`;
            rangeLabel = `${tags[1]}..${tags[0]}`;
          }
        }
      }

      const logArgs = rangeSpec ? [rangeSpec, "--max-count=50"] : ["--max-count=25"];
      const commits = await readCommits(repoDir, logArgs, timeoutMs);

      trace.push(
        traceEvent("Inspect Git commits", `Read ${commits.length} commits for ${rangeLabel}.`, {
          provider: target.provider,
          range: rangeLabel,
          commitCount: commits.length,
        }),
      );

      const report = buildReleaseNotes(target.displayRepo, target.provider, rangeLabel, commits);

      trace.push(
        traceEvent("Group changes", `Grouped ${report.highlights} highlights and ${report.operatorNotes.length} operator notes.`, {
          highlights: report.highlights,
          operatorNoteCount: report.operatorNotes.length,
        }),
      );
      trace.push(
        traceEvent("Compose release notes", `Generated release notes for ${target.displayRepo} (${rangeLabel}).`, {
          provider: target.provider,
          commitCount: commits.length,
        }),
      );

      return {
        text: report.text,
        traceEvents: trace,
        data: report.data,
      };
    });
  } catch (error) {
    const message = formatGitError(target, error);
    trace.push(traceEvent("Inspect Git commits", message, { error: true }, "FAILED"));
    throw new Error(message);
  }
}

function buildReleaseNotes(
  repoLabel: string,
  provider: GitProviderKind,
  rangeLabel: string,
  commits: ParsedCommit[],
) {
  const breaking: string[] = [];
  const features: string[] = [];
  const fixes: string[] = [];
  const other: string[] = [];
  const operatorNotes = new Set<string>();
  const contributors = new Set<string>();

  for (const commit of commits) {
    if (commit.author) contributors.add(commit.author);
    const { type, cleanSubject } = classifyCommit(commit.subject);
    const entry = `${cleanSubject} (${commit.shortSha})`;
    if (type === "breaking") {
      breaking.push(entry);
      operatorNotes.add(`Review breaking change before rollout: ${cleanSubject} (${commit.shortSha}).`);
    } else if (type === "feat") {
      features.push(entry);
    } else if (type === "fix" || type === "perf" || type === "security") {
      fixes.push(entry);
    } else if (type !== "chore" && type !== "docs") {
      other.push(entry);
    }

    const touchedMigrations = commit.files.some((f) => /migration|schema\.prisma|\.sql$/i.test(f.path));
    const touchedInfra = commit.files.some((f) => /Dockerfile|helm\/|Chart\.yaml|values\.ya?ml|k8s\//i.test(f.path));
    if (touchedMigrations) {
      operatorNotes.add(`Database migration touched in ${commit.shortSha} (${commit.subject}) — run migrations before traffic cutover.`);
    }
    if (touchedInfra) {
      operatorNotes.add(`Deployment/container configuration updated in ${commit.shortSha} (${commit.subject}) — verify rollout values.`);
    }
  }

  const lines = [
    `Release Notes — ${repoLabel} (${provider})`,
    "",
    `Range: ${rangeLabel} | Commits: ${commits.length} | Contributors: ${contributors.size}`,
  ];

  if (breaking.length) {
    lines.push("", "Breaking changes", ...breaking.map((item) => `• ${item}`));
  }

  lines.push(
    "",
    "What's new",
    ...(features.length ? features.map((item) => `• ${item}`) : ["• No new feature commits tagged in this range."]),
  );

  lines.push(
    "",
    "Fixes & improvements",
    ...(fixes.length
      ? fixes.map((item) => `• ${item}`)
      : other.length
        ? other.slice(0, 10).map((item) => `• ${item}`)
        : ["• No fixes recorded in this range."]),
  );

  if (fixes.length > 0 && other.length > 0) {
    lines.push("", "Other changes", ...other.slice(0, 8).map((item) => `• ${item}`));
  }

  lines.push(
    "",
    "Operator & migration notes",
    ...(operatorNotes.size
      ? [...operatorNotes].map((note) => `• ${note}`)
      : ["• No schema migrations, breaking changes, or deployment manifest changes detected."]),
  );

  if (contributors.size > 0) {
    lines.push("", `Contributors: ${[...contributors].slice(0, 12).join(", ")}`);
  }

  return {
    text: lines.join("\n"),
    highlights: breaking.length + features.length + fixes.length,
    operatorNotes: [...operatorNotes],
    data: {
      provider,
      repository: repoLabel,
      range: rangeLabel,
      commitCount: commits.length,
      breakingCount: breaking.length,
      featureCount: features.length,
      fixCount: fixes.length,
      operatorNoteCount: operatorNotes.size,
      contributors: [...contributors],
    },
  };
}
