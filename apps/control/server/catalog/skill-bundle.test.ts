import { describe, expect, it } from "vitest";
import {
  buildDeterministicSkillTarGz,
  extractSkillMarkdownFromArchive,
  packageUploadedSkill,
  parseSkillMarkdown,
  resolveWellKnownIndexUrl,
  sha256Digest,
} from "./skill-bundle";

const validSkillMd = `---
name: release-notes-helper
description: Draft concise release notes from merged commits and deployment checks.
version: 1.2.3
author: Relay Engineering
---

# Release Notes Helper

Summarize merged changes by area and link verification results.
`;

describe("skill-bundle", () => {
  it("parses SKILL.md frontmatter and packages deterministically", () => {
    const parsed = parseSkillMarkdown(validSkillMd);
    expect(parsed.name).toBe("release-notes-helper");
    expect(parsed.version).toBe("1.2.3");
    expect(parsed.author).toBe("Relay Engineering");

    const first = packageUploadedSkill({
      fileName: "SKILL.md",
      content: Buffer.from(validSkillMd, "utf8"),
    });
    const second = packageUploadedSkill({
      fileName: "SKILL.md",
      content: Buffer.from(validSkillMd, "utf8"),
    });

    expect(first.skillId).toBe("release-notes-helper");
    expect(first.version).toBe("1.2.3");
    expect(first.digest).toBe(second.digest);
    expect(first.digest).toBe(sha256Digest(first.archive));
    expect(first.files).toEqual(["SKILL.md"]);
    expect(extractSkillMarkdownFromArchive(first.archive)).toBe(validSkillMd);
  });

  it("repackages multi-file .tar.gz archives while preserving scripts and references", () => {
    const rawTarGz = buildDeterministicSkillTarGz(
      "release-notes-helper",
      new Map([
        ["SKILL.md", Buffer.from(validSkillMd, "utf8")],
        ["scripts/format.py", Buffer.from("print('ok')\n", "utf8")],
        ["references/style.md", Buffer.from("# Style\n", "utf8")],
      ]),
    );

    const packaged = packageUploadedSkill({
      fileName: "release-notes-helper-1.2.3.tar.gz",
      content: rawTarGz,
    });

    expect(packaged.skillId).toBe("release-notes-helper");
    expect(packaged.fileCount).toBe(3);
    expect(packaged.files).toEqual([
      "SKILL.md",
      "references/style.md",
      "scripts/format.py",
    ]);
    expect(packaged.digest).toBe(sha256Digest(rawTarGz));
  });

  it("rejects invalid frontmatter and unsafe archive paths", () => {
    expect(() =>
      packageUploadedSkill({
        fileName: "SKILL.md",
        content: Buffer.from("# Missing frontmatter\n", "utf8"),
      }),
    ).toThrow(/frontmatter/i);

    const traversalArchive = buildDeterministicSkillTarGz(
      "../escape",
      new Map([["SKILL.md", Buffer.from(validSkillMd, "utf8")]]),
    );
    expect(() =>
      packageUploadedSkill({
        fileName: "escape.tar.gz",
        content: traversalArchive,
      }),
    ).toThrow(/traversal/i);
  });

  it("normalizes registry base URLs to the Well-Known Discovery index path", () => {
    expect(resolveWellKnownIndexUrl("https://skills.example.com").toString()).toBe(
      "https://skills.example.com/.well-known/agent-skills/index.json",
    );
    expect(
      resolveWellKnownIndexUrl("https://skills.example.com/team/").toString(),
    ).toBe("https://skills.example.com/team/.well-known/agent-skills/index.json");
    expect(
      resolveWellKnownIndexUrl(
        "https://skills.example.com/.well-known/agent-skills/index.json",
      ).toString(),
    ).toBe("https://skills.example.com/.well-known/agent-skills/index.json");
  });
});
