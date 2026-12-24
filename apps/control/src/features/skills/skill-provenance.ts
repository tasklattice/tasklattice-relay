import type { SkillDefinition } from "@tali/contracts";

export interface SkillProvenance {
  publisher: string;
  originType: "Open-Source SkillHub" | "Platform Built-in" | "Uploaded Bundle" | "External Registry";
  repositoryLabel?: string;
  repositoryUrl?: string;
  license?: string;
  brandAsset?: string;
  summary: string;
}

const curatedProvenanceById: Record<string, SkillProvenance> = {
  "security-best-practices": {
    publisher: "OpenAI Skills",
    originType: "Open-Source SkillHub",
    repositoryLabel: "openai/skills · security-best-practices",
    repositoryUrl: "https://github.com/openai/skills/tree/main/skills/.curated/security-best-practices",
    license: "Apache-2.0",
    brandAsset: "/assets/providers/openai.webp",
    summary:
      "Curated upstream security audit bundle from OpenAI's official Agent Skills repository, containing language-specific security review references packaged with SHA-256 verification.",
  },
  "gh-fix-ci": {
    publisher: "OpenAI Skills",
    originType: "Open-Source SkillHub",
    repositoryLabel: "openai/skills · gh-fix-ci",
    repositoryUrl: "https://github.com/openai/skills/tree/main/skills/.curated/gh-fix-ci",
    license: "Apache-2.0",
    brandAsset: "/assets/providers/openai.webp",
    summary:
      "Curated CI failure investigation bundle from OpenAI's official Agent Skills repository, including the check-inspection script and root-cause remediation workflow.",
  },
  "jupyter-notebook": {
    publisher: "OpenAI Skills",
    originType: "Open-Source SkillHub",
    repositoryLabel: "openai/skills · jupyter-notebook",
    repositoryUrl: "https://github.com/openai/skills/tree/main/skills/.curated/jupyter-notebook",
    license: "Apache-2.0",
    brandAsset: "/assets/providers/openai.webp",
    summary:
      "Curated Jupyter notebook engineering bundle from OpenAI's official Agent Skills repository, packaged with experiment/tutorial templates, quality checklists, new_notebook.py, and JupyterHub MCP execution guidance.",
  },
  "mcp-builder": {
    publisher: "Anthropic Skills",
    originType: "Open-Source SkillHub",
    repositoryLabel: "anthropics/skills · mcp-builder",
    repositoryUrl: "https://github.com/anthropics/skills/tree/main/skills/mcp-builder",
    license: "Apache-2.0",
    brandAsset: "/assets/providers/anthropic.webp",
    summary:
      "Official Anthropic Model Context Protocol server engineering bundle covering TypeScript SDK, Python FastMCP, tool design, and evaluation reference documentation.",
  },
  "systematic-debugging": {
    publisher: "Superpowers (obra/superpowers)",
    originType: "Open-Source SkillHub",
    repositoryLabel: "obra/superpowers · systematic-debugging",
    repositoryUrl: "https://github.com/obra/superpowers/tree/main/skills/systematic-debugging",
    license: "MIT",
    summary:
      "Upstream 4-phase scientific debugging bundle from obra/superpowers, including root-cause tracing, defense-in-depth, and condition-based waiting reference guides.",
  },
  "skill-code-generation": {
    publisher: "Superpowers (obra/superpowers)",
    originType: "Open-Source SkillHub",
    repositoryLabel: "obra/superpowers · test-driven-development",
    repositoryUrl: "https://github.com/obra/superpowers/tree/main/skills/test-driven-development",
    license: "MIT",
    summary:
      "Upstream Test-Driven Development (Red-Green-Refactor) skill from obra/superpowers, bundled with testing anti-patterns reference material.",
  },
  "kubernetes-expert": {
    publisher: "DevOps Skills (NotHarshhaa/devops-skills)",
    originType: "Open-Source SkillHub",
    repositoryLabel: "NotHarshhaa/devops-skills · k8s-review",
    repositoryUrl: "https://github.com/NotHarshhaa/devops-skills/tree/master/k8s-review",
    license: "MIT",
    summary:
      "Open-source Kubernetes workload and manifest auditing playbook covering security contexts, probes, RBAC, PDBs, NetworkPolicies, and cluster failure diagnostics.",
  },
  "incident-triage": {
    publisher: "DevOps Skills (NotHarshhaa/devops-skills)",
    originType: "Open-Source SkillHub",
    repositoryLabel: "NotHarshhaa/devops-skills · incident",
    repositoryUrl: "https://github.com/NotHarshhaa/devops-skills/tree/master/incident",
    license: "MIT",
    summary:
      "Open-source SRE incident response playbook covering P0-P3 severity classification, golden signals correlation, safe containment, and blameless postmortems.",
  },
  "infrastructure-change-review": {
    publisher: "DevOps Skills (NotHarshhaa/devops-skills)",
    originType: "Open-Source SkillHub",
    repositoryLabel: "NotHarshhaa/devops-skills · terraform-review + docker-review",
    repositoryUrl: "https://github.com/NotHarshhaa/devops-skills/tree/master/terraform-review",
    license: "MIT",
    summary:
      "Open-source IaC and container security review bundle combining Terraform plan/state blast-radius checks with Dockerfile multi-stage hardening references.",
  },
  "skill-sql-query": {
    publisher: "DevOps Skills (NotHarshhaa/devops-skills)",
    originType: "Open-Source SkillHub",
    repositoryLabel: "NotHarshhaa/devops-skills · db-review",
    repositoryUrl: "https://github.com/NotHarshhaa/devops-skills/tree/master/db-review",
    license: "MIT",
    summary:
      "Open-source database engineering playbook covering PostgreSQL/MySQL schema design, zero-downtime migration lock safety, indexing, and EXPLAIN ANALYZE query tuning.",
  },
  "hindsight-coding-agent": {
    publisher: "Vectorize Hindsight",
    originType: "Platform Built-in",
    repositoryLabel: "vectorize-io/hindsight",
    repositoryUrl: "https://github.com/vectorize-io/hindsight",
    license: "Apache-2.0",
    brandAsset: "/assets/brands/hindsight-favicon.png",
    summary:
      "Official Hindsight coding-agent durable memory skill bundled with Relay images and activated automatically when a Project Durable Memory bank is bound.",
  },
  "design-taste-frontend": {
    publisher: "tasteskill v2",
    originType: "Open-Source SkillHub",
    repositoryLabel: "design-taste-frontend · tasteskill v2",
    summary:
      "Anti-slop frontend art direction skill distilled from 247 curated sites (One Page Love & Awwwards), packaged with direction libraries, static rules linter, and zero-dependency Chrome DevTools browser inspector.",
  },
  "asd-ste100": {
    publisher: "Dustin Yuchen Teng (danyuchn)",
    originType: "Open-Source SkillHub",
    repositoryLabel: "danyuchn/asd-ste100-skill",
    repositoryUrl: "https://github.com/danyuchn/asd-ste100-skill",
    license: "MIT",
    summary:
      "Open-source ASD-STE100 Issue 9 Simplified Technical English skill built for AI agent instructions, tool schemas, error messages, and technical prose, including full rule references and scripts/ste-lint.py.",
  },
};

export function resolveSkillProvenance(skill: SkillDefinition): SkillProvenance {
  const curated = curatedProvenanceById[skill.id];
  if (curated) return curated;

  if (skill.endpoint.startsWith("https://") || skill.endpoint.startsWith("http://")) {
    let host = skill.endpoint;
    try {
      host = new URL(skill.endpoint).host;
    } catch {
      // keep raw endpoint label
    }
    return {
      publisher: skill.author || host,
      originType: "External Registry",
      repositoryLabel: host,
      repositoryUrl: skill.endpoint,
      summary:
        "Imported from an external Well-Known Agent Skills registry and stored in Project artifact storage for governed sandbox delivery.",
    };
  }

  if (skill.trustLevel === "BUILT_IN" || skill.endpoint.startsWith("tali+postgresql://skill-artifacts/")) {
    const isUploaded =
      skill.owner.toLowerCase().includes("project")
      || skill.author.toLowerCase().includes("upload")
      || skill.author.toLowerCase().includes("qa");
    return {
      publisher: skill.author || "TaskLattice Relay",
      originType: isUploaded ? "Uploaded Bundle" : "Platform Built-in",
      summary: isUploaded
        ? "Uploaded directly into this Project's Well-Known Skills registry and packaged as a SHA-256 verified .tar.gz bundle."
        : "Maintained in the TaskLattice Relay vendor Skill catalog and delivered to compatible Harnesses through the Project Runtime Bridge.",
    };
  }

  return {
    publisher: skill.author || "Project catalog",
    originType: "Uploaded Bundle",
    summary:
      "Registered in this Project's Skill catalog. Upload a SKILL.md or .tar.gz archive to publish a verified bundle for Harness sandboxes.",
  };
}
