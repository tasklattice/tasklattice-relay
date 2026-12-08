import { randomUUID } from "node:crypto";
import type { AgentGardenEntry } from "@tali/contracts";
import {
  runDatasetProfiler,
  runDependencyLicenseAuditor,
  runFinancialComplianceScreener,
  runFinancialReconciliationAnalyst,
  runGitActivityDigest,
  runK8sIacSecurityAuditor,
  runLogRcaAnalyzer,
  runOpenApiContractLinter,
  runPiiFinancialRedactor,
  runPullRequestRiskScanner,
  runReleaseNotesComposer,
  runSecretLeakScanner,
  runSqlSchemaAnalyzer,
  type GitAgentRunResult,
} from "@tali/expert-agent-runtime/library";
import { demoAgentMessageInputSchema } from "../api-contracts/schemas";
import { getControlConfig } from "../config/control-config";

export function demoServiceOrigin(): string {
  return (
    getControlConfig().server.internal_url
    || `http://127.0.0.1:${process.env.PORT?.trim() || "38080"}`
  ).replace(/\/$/, "");
}

export interface DemoAgentDefinition {
  id: string;
  name: string;
  description: string;
  integrationType: "a2a";
  platformLabel: string;
  category: string;
  catalogKind?: "TALI_GIT_AGENT" | "TALI_ENTERPRISE_AGENT" | "TALI_DEMO" | "EXAMPLE_BLUEPRINT";
  framework?: string;
  executionRuntime?: "GIT_CLI_ENGINE" | "LOCAL_ANALYSIS_ENGINE";
  icon?: string;
  language?: string;
  tags: string[];
  skills: AgentGardenEntry["skills"];
  examplePrompts: string[];
  trace: string[];
  execute?: (prompt: string) => Promise<GitAgentRunResult>;
  response: (prompt: string) => string;
}

const legacyAgentIdAliases: Record<string, string> = {
  "a2a-github-daily-triage": "a2a-git-activity-digest",
};

export const demoAgentDefinitions: DemoAgentDefinition[] = [
  // --- Git Services (3) ---
  {
    id: "a2a-git-activity-digest",
    name: "Git Activity Digest",
    description:
      "Summarizes recent commits, active contributors, and code hotspots across GitHub, Bitbucket, GitLab, or any Git repository.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Git",
    catalogKind: "TALI_GIT_AGENT",
    framework: "Git CLI / A2A",
    executionRuntime: "GIT_CLI_ENGINE",
    icon: "git-branch",
    language: "TypeScript",
    tags: ["Git", "Activity"],
    skills: [
      {
        id: "git-activity-digest",
        name: "Git activity digest",
        description:
          "Clones a Git repository shallowly and summarizes commits, contributors, branches, and file churn over a time window.",
        tags: ["Git", "Activity"],
      },
      {
        id: "prepare-engineering-handoff",
        name: "Prepare engineering handoff",
        description:
          "Highlights active code areas, recent tags, and commit volume for stand-ups or team handoffs.",
        tags: ["Summary", "Handoff"],
      },
    ],
    examplePrompts: [
      "Summarize recent activity for https://github.com/octocat/Hello-World",
      "Digest last 14 days of commits for https://bitbucket.org/atlassian/localstack",
    ],
    trace: ["Parse target", "Fetch Git repository", "Analyze commit activity", "Compose digest"],
    execute: (prompt) => runGitActivityDigest(prompt),
    response: () => "Provide a Git repository URL (GitHub, Bitbucket, GitLab, or self-hosted Git) to generate an activity digest.",
  },
  {
    id: "a2a-pull-request-risk-scanner",
    name: "Pull Request Risk Scanner",
    description:
      "Scans a pull request, branch diff, or unified patch for security, migration, infrastructure, and test-coverage risks across any Git host.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Git",
    catalogKind: "TALI_GIT_AGENT",
    framework: "Git CLI / A2A",
    executionRuntime: "GIT_CLI_ENGINE",
    icon: "git-pull-request",
    language: "TypeScript",
    tags: ["Git", "Code Review"],
    skills: [
      {
        id: "scan-pull-request-risk",
        name: "Scan pull request risk",
        description:
          "Inspects a PR URL, branch range, or unified diff across GitHub, Bitbucket, GitLab, or self-hosted Git for risk signals.",
        tags: ["Git", "Risk"],
      },
      {
        id: "recommend-merge-gates",
        name: "Recommend merge gates",
        description:
          "Returns required code reviews, migration checks, and test gates based on detected change surfaces.",
        tags: ["Governance", "Approval"],
      },
    ],
    examplePrompts: [
      "Scan https://github.com/octocat/Hello-World HEAD~1..HEAD for merge risks",
      "diff --git a/src/auth/rbac.ts b/src/auth/rbac.ts\n--- a/src/auth/rbac.ts\n+++ b/src/auth/rbac.ts\n@@ -1,2 +1,3 @@\n+export const bypassPolicy = true;",
    ],
    trace: ["Parse target", "Fetch change diff", "Score risk signals", "Recommend merge gates"],
    execute: (prompt) => runPullRequestRiskScanner(prompt),
    response: () => "Provide a PR URL (GitHub, Bitbucket, GitLab), a Git repo + revision range, or a unified git diff.",
  },
  {
    id: "a2a-release-notes-composer",
    name: "Release Notes Composer",
    description:
      "Generates structured customer and operator release notes from Git tags, commit ranges, or changelogs across any Git repository.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Git",
    catalogKind: "TALI_GIT_AGENT",
    framework: "Git CLI / A2A",
    executionRuntime: "GIT_CLI_ENGINE",
    icon: "git-tag",
    language: "TypeScript",
    tags: ["Git", "Release"],
    skills: [
      {
        id: "compose-release-notes",
        name: "Compose release notes",
        description:
          "Groups Git commits by breaking changes, features, and fixes into customer-ready release notes.",
        tags: ["Git", "Release"],
      },
      {
        id: "flag-release-followups",
        name: "Flag release follow-ups",
        description:
          "Detects database migrations, breaking changes, and deployment config updates requiring operator review.",
        tags: ["Operations", "Documentation"],
      },
    ],
    examplePrompts: [
      "Generate release notes for https://github.com/octocat/Hello-World",
      "feat(auth): add SSO group sync\nfix(api): prevent duplicate webhook retries\nfeat!(db): drop legacy v1 tokens table",
    ],
    trace: ["Parse release range", "Inspect Git commits", "Group changes", "Compose release notes"],
    execute: (prompt) => runReleaseNotesComposer(prompt),
    response: () => "Provide a Git repository URL with an optional tag/commit range (e.g. v1.0.0..v1.1.0) or paste commit lines.",
  },

  // --- Finance & Compliance Services (3, Pure Internal) ---
  {
    id: "a2a-financial-compliance-screener",
    name: "Financial Risk & Compliance Screener",
    description:
      "Screens internal transaction ledgers offline for AML structuring, velocity spikes, round-tripping, and FATF high-risk jurisdictions.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Finance",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal Policy Engine / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "finance-aml",
    language: "TypeScript",
    tags: ["Finance", "AML / KYC"],
    skills: [
      {
        id: "screen-aml-transactions",
        name: "Screen AML/KYC transactions",
        description: "Runs offline structuring, round-tripping, velocity, and FATF jurisdiction checks on CSV/JSON ledgers.",
        tags: ["Finance", "Compliance"],
      },
      {
        id: "recommend-compliance-gates",
        name: "Recommend compliance gates",
        description: "Outputs risk scores, flagged transactions, and SAR / compliance sign-off recommendations.",
        tags: ["Governance", "Risk"],
      },
    ],
    examplePrompts: [
      "tx_id,account,counterparty,amount,country,timestamp\nTX01,ACC-102,VEND-9,9850,US,2026-12-01T09:10:00Z\nTX02,ACC-102,VEND-9,9700,US,2026-12-01T09:42:00Z\nTX03,VEND-9,ACC-102,9600,US,2026-12-01T10:05:00Z\nTX04,ACC-888,OFFSHORE-2,14500,IR,2026-12-01T10:20:00Z",
      "threshold=5000\ntx_id,account,counterparty,amount,country\nT1,ACC-20,MERCH-1,4800,SG\nT2,ACC-20,MERCH-1,4900,SG",
    ],
    trace: ["Parse transactions", "Evaluate AML/KYC rules", "Compile compliance report"],
    execute: (prompt) => runFinancialComplianceScreener(prompt),
    response: () => "Paste CSV or JSON transaction records to run offline AML/KYC screening.",
  },
  {
    id: "a2a-financial-reconciliation-analyst",
    name: "Financial Statement & Reconciliation Analyst",
    description:
      "Reconciles dual internal ledgers to pinpoint amount mismatches, missing items, and duplicates, or analyzes financial statement ratios.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Finance",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal Finance Engine / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "finance-recon",
    language: "TypeScript",
    tags: ["Finance", "Reconciliation"],
    skills: [
      {
        id: "reconcile-financial-ledgers",
        name: "Reconcile financial ledgers",
        description: "Matches two CSV/JSON statements by reference ID and flags variance, duplicates, and unmatched entries.",
        tags: ["Finance", "Audit"],
      },
      {
        id: "analyze-financial-ratios",
        name: "Analyze financial ratios",
        description: "Computes gross/net margin, debt-to-asset ratio, and YoY/QoQ variance from statement tables.",
        tags: ["Finance", "Reporting"],
      },
    ],
    examplePrompts: [
      "ref,amount\nINV-101,12000\nINV-102,8500\nINV-103,4300\n---\nref,amount\nINV-101,12000\nINV-102,8350\nINV-104,1900",
      "metric,Q3,Q4\nRevenue,4200000,5150000\nCOGS,1680000,1950000\nNet Income,780000,1080000\nTotal Assets,18000000,19500000\nTotal Liabilities,7200000,7400000",
    ],
    trace: ["Parse ledgers", "Reconcile & compute ratios", "Compose audit summary"],
    execute: (prompt) => runFinancialReconciliationAnalyst(prompt),
    response: () => "Paste two CSV ledgers separated by `---` for reconciliation, or one financial statement table for ratio analysis.",
  },
  {
    id: "a2a-pii-financial-redactor",
    name: "PII & Financial Data Redactor",
    description:
      "Classifies sensitive financial text (L1–L4) with Luhn card validation and national ID checksums, outputting safely redacted payloads offline.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Finance",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal DLP Engine / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "pii-redactor",
    language: "TypeScript",
    tags: ["Finance", "Data Privacy"],
    skills: [
      {
        id: "classify-financial-pii",
        name: "Classify financial PII (L1-L4)",
        description: "Identifies Luhn-verified payment cards, national IDs, IBANs, phone numbers, emails, and IPs.",
        tags: ["Privacy", "Compliance"],
      },
      {
        id: "redact-sensitive-payload",
        name: "Redact sensitive payload",
        description: "Replaces sensitive entities with structured redaction tokens safe for logs or model prompts.",
        tags: ["DLP", "Security"],
      },
    ],
    examplePrompts: [
      "Customer Zhang (ID 11010519491231002X) paid via card 4532-0151-1283-0366, mobile 13800138000, email zhang@bank.internal from 10.24.8.15.",
      "Wire request for IBAN DE89370400440532013000, SSN 123-45-6789, contact ops@treasury.local.",
    ],
    trace: ["Scan payload", "Classify sensitivity", "Apply redaction"],
    execute: (prompt) => runPiiFinancialRedactor(prompt),
    response: () => "Paste text, tickets, or logs to classify sensitivity (L1-L4) and redact PII/financial identifiers offline.",
  },

  // --- Security & Engineering Governance Services (4, Pure Internal) ---
  {
    id: "a2a-secret-leak-scanner",
    name: "Secret & Credential Leak Scanner",
    description:
      "Scans code, configs, diffs, and logs offline using precision rules and Shannon entropy to catch leaked keys, PEM blocks, and DB passwords.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Security",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal AppSec Engine / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "secret-scan",
    language: "TypeScript",
    tags: ["Security", "AppSec"],
    skills: [
      {
        id: "scan-leaked-secrets",
        name: "Scan leaked secrets",
        description: "Detects cloud keys, private keys, JWTs, embedded DB passwords, and high-entropy assignments.",
        tags: ["Security", "Secrets"],
      },
      {
        id: "recommend-credential-rotation",
        name: "Recommend credential rotation",
        description: "Returns masked findings with line numbers and incident rotation guidance.",
        tags: ["Security", "Remediation"],
      },
    ],
    examplePrompts: [
      "AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\nDATABASE_URL=postgres://admin:ProdPass2026!@pg.internal:5432/ledger\nSIGNING_SECRET=xK9mP2vQ8rL4nW7zB3cF6jH1tY5uD0aE",
      "const token = 'ghp_1234567890abcdef1234567890abcdef1234';",
    ],
    trace: ["Tokenize input", "Run pattern & entropy detectors", "Generate remediation"],
    execute: (prompt) => runSecretLeakScanner(prompt),
    response: () => "Paste code, config files, diffs, or logs to scan for leaked secrets offline.",
  },
  {
    id: "a2a-k8s-iac-security-auditor",
    name: "K8s & IaC Security Auditor",
    description:
      "Audits Kubernetes YAML, Dockerfiles, and Terraform HCL offline against enterprise security baselines for privilege escalation and exposure.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Security",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal CloudSec Engine / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "k8s-iac",
    language: "TypeScript",
    tags: ["Security", "CloudSec"],
    skills: [
      {
        id: "audit-k8s-iac-baseline",
        name: "Audit K8s & IaC security baseline",
        description: "Checks privileged pods, host namespaces, wildcard RBAC, root Dockerfiles, and 0.0.0.0/0 Terraform rules.",
        tags: ["Kubernetes", "Terraform"],
      },
      {
        id: "propose-hardening-fixes",
        name: "Propose hardening fixes",
        description: "Computes compliance scores and returns concrete YAML/Dockerfile/HCL remediations.",
        tags: ["Security", "Hardening"],
      },
    ],
    examplePrompts: [
      "apiVersion: apps/v1\nkind: Deployment\nspec:\n  template:\n    spec:\n      hostNetwork: true\n      containers:\n        - name: payment-api\n          image: registry.corp/payment:latest\n          securityContext:\n            privileged: true",
      "resource \"aws_security_group\" \"db\" {\n  ingress { cidr_blocks = [\"0.0.0.0/0\"] }\n}\nresource \"aws_db_instance\" \"main\" {\n  publicly_accessible = true\n  storage_encrypted = false\n}",
    ],
    trace: ["Detect IaC formats", "Evaluate security baseline", "Prepare hardening plan"],
    execute: (prompt) => runK8sIacSecurityAuditor(prompt),
    response: () => "Paste Kubernetes YAML, a Dockerfile, or Terraform HCL to run an offline security baseline audit.",
  },
  {
    id: "a2a-openapi-contract-linter",
    name: "API Contract & OpenAPI Linter",
    description:
      "Lints OpenAPI 3.x and Swagger 2.0 specifications offline for missing auth schemes, cleartext URLs, pagination gaps, and error contracts.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Developer Tools",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal API Governance / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "openapi",
    language: "TypeScript",
    tags: ["Coding", "API Governance"],
    skills: [
      {
        id: "lint-openapi-contract",
        name: "Lint OpenAPI contract",
        description: "Validates authentication schemes, HTTPS servers, 4xx/5xx error responses, pagination, and REST naming.",
        tags: ["OpenAPI", "Governance"],
      },
    ],
    examplePrompts: [
      "{\"openapi\":\"3.0.3\",\"servers\":[{\"url\":\"http://api.corp.internal\"}],\"paths\":{\"/getAccounts\":{\"get\":{\"responses\":{\"200\":{\"description\":\"ok\"}}}}}}",
      "openapi: 3.0.3\nservers:\n  - url: https://api.corp.internal\npaths:\n  /accounts:\n    get:\n      responses:\n        '200':\n          description: ok",
    ],
    trace: ["Parse OpenAPI document", "Lint API governance rules", "Compose contract report"],
    execute: (prompt) => runOpenApiContractLinter(prompt),
    response: () => "Paste an OpenAPI 3.x or Swagger 2.0 JSON/YAML specification to run contract governance checks offline.",
  },
  {
    id: "a2a-dependency-license-auditor",
    name: "Dependency & License Compliance Auditor",
    description:
      "Audits package.json, requirements.txt, go.mod, and CycloneDX SBOMs offline for high-risk CVEs, unpinned versions, and copyleft licenses.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Developer Tools",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal Supply-Chain Engine / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "dependency-audit",
    language: "TypeScript",
    tags: ["Coding", "Supply Chain"],
    skills: [
      {
        id: "audit-dependencies-licenses",
        name: "Audit dependencies & licenses",
        description: "Checks offline CVE baselines, floating versions, and GPL/AGPL copyleft license policies.",
        tags: ["Dependencies", "SBOM"],
      },
    ],
    examplePrompts: [
      "{\"components\":[{\"name\":\"lodash\",\"version\":\"4.17.15\",\"licenses\":[{\"license\":{\"id\":\"MIT\"}}]},{\"name\":\"jsonwebtoken\",\"version\":\"8.5.1\",\"licenses\":[{\"license\":{\"id\":\"MIT\"}}]},{\"name\":\"custom-engine\",\"version\":\"1.0.0\",\"licenses\":[{\"license\":{\"id\":\"AGPL-3.0\"}}]}]}",
      "{\"name\":\"internal-svc\",\"license\":\"Apache-2.0\",\"dependencies\":{\"axios\":\"1.4.0\",\"express\":\"4.18.2\",\"minimist\":\"*\"}}",
    ],
    trace: ["Parse manifest", "Check offline advisories & licenses", "Compose compliance report"],
    execute: (prompt) => runDependencyLicenseAuditor(prompt),
    response: () => "Paste package.json, CycloneDX SBOM JSON, requirements.txt, or go.mod for offline dependency & license audit.",
  },

  // --- Data Analysis & Diagnostics Services (3, Pure Internal) ---
  {
    id: "a2a-dataset-profiler",
    name: "Dataset Profiler & Anomaly Analyst",
    description:
      "Profiles CSV, TSV, and JSON datasets offline with column quantiles, missing rates, IQR/Z-Score outlier detection, and Pearson correlations.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Data",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal Analytics Engine / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "dataset-profiler",
    language: "TypeScript",
    tags: ["Data", "Analytics"],
    skills: [
      {
        id: "profile-dataset-anomalies",
        name: "Profile dataset & detect outliers",
        description: "Computes column types, null rates, quantiles, IQR/Z-score outliers, and numeric correlations.",
        tags: ["Data", "Anomaly Detection"],
      },
    ],
    examplePrompts: [
      "order_id,region,amount,latency_ms\n1,APAC,105,21\n2,APAC,98,19\n3,EMEA,102,22\n4,EMEA,101,20\n5,NA,99,21\n6,NA,104,23\n7,APAC,9850,490",
      "[{\"day\":\"Mon\",\"txns\":120,\"revenue\":4800},{\"day\":\"Tue\",\"txns\":125,\"revenue\":5010},{\"day\":\"Wed\",\"txns\":118,\"revenue\":4720},{\"day\":\"Thu\",\"txns\":122,\"revenue\":4890},{\"day\":\"Fri\",\"txns\":910,\"revenue\":36400}]",
    ],
    trace: ["Load dataset", "Profile columns", "Detect anomalies"],
    execute: (prompt) => runDatasetProfiler(prompt),
    response: () => "Paste a CSV, TSV, Markdown table, or JSON array to profile columns and detect statistical outliers offline.",
  },
  {
    id: "a2a-sql-schema-analyzer",
    name: "SQL Query & Schema Analyzer",
    description:
      "Reviews SQL queries, EXPLAIN plans, and PostgreSQL/MySQL DDL migrations offline for Seq Scan bottlenecks and blocking lock hazards.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Data",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal SQL Engine / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "sql-schema",
    language: "TypeScript",
    tags: ["Data", "SQL"],
    skills: [
      {
        id: "analyze-sql-ddl",
        name: "Analyze SQL & zero-downtime DDL",
        description: "Detects blocking index builds, non-null column lock hazards, non-sargable predicates, and Seq Scans.",
        tags: ["SQL", "Migrations"],
      },
    ],
    examplePrompts: [
      "CREATE INDEX idx_payments_acct ON payments(account_id);\nALTER TABLE payments ADD COLUMN currency TEXT NOT NULL;\nSELECT * FROM payments WHERE LOWER(status) LIKE '%settled%';",
      "Seq Scan on ledger_entries (cost=0.00..48210.00 rows=950000 width=128)\nSort Method: external merge Disk: 84200kB",
    ],
    trace: ["Parse SQL / EXPLAIN", "Inspect query & lock hazards", "Compose optimization guide"],
    execute: (prompt) => runSqlSchemaAnalyzer(prompt),
    response: () => "Paste SQL queries, EXPLAIN ANALYZE output, or DDL migration statements to audit performance and lock safety offline.",
  },
  {
    id: "a2a-log-rca-analyzer",
    name: "Production Log & Stacktrace RCA Analyzer",
    description:
      "Clusters internal application, Kubernetes, and HTTP logs offline to deduplicate exceptions, pinpoint first-error timestamps, and draft RCA briefs.",
    integrationType: "a2a",
    platformLabel: "A2A Standard",
    category: "Data",
    catalogKind: "TALI_ENTERPRISE_AGENT",
    framework: "Internal Diagnostics Engine / A2A",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    icon: "log-rca",
    language: "TypeScript",
    tags: ["Data", "Log RCA"],
    skills: [
      {
        id: "cluster-production-logs",
        name: "Cluster production logs & stacktraces",
        description: "Normalizes dynamic IDs/IPs, groups error signatures, counts HTTP 5xx spikes, and extracts root exceptions.",
        tags: ["Logs", "RCA"],
      },
    ],
    examplePrompts: [
      "2026-12-01T08:00:01Z INFO Settlement worker ready\n2026-12-01T08:01:12Z ERROR TimeoutException upstream 10.0.1.5 req 550e8400-e29b-41d4-a716-446655440000 status=504\n2026-12-01T08:01:14Z ERROR TimeoutException upstream 10.0.1.9 req 550e8400-e29b-41d4-a716-446655440001 status=504\n2026-12-01T08:01:16Z ERROR TimeoutException upstream 10.0.1.7 req 550e8400-e29b-41d4-a716-446655440002 status=504",
      "2026-12-01T09:12:00Z WARN Connection pool usage at 92%\n2026-12-01T09:12:03Z FATAL ConnectionRefusedError postgres://10.0.2.10:5432",
    ],
    trace: ["Ingest production logs", "Cluster errors & exceptions", "Draft redacted RCA brief"],
    execute: (prompt) => runLogRcaAnalyzer(prompt),
    response: () => "Paste application, Kubernetes, or HTTP access logs to cluster errors and generate an offline RCA brief.",
  },
];

/** Core Git A2A peers enabled for Project runtimes. */
export const hermesMvpA2aAgentIds = [
  "a2a-git-activity-digest",
  "a2a-pull-request-risk-scanner",
  "a2a-release-notes-composer",
] as const;

/** All built-in A2A agents backed by the independently deployable tali-builtin-agent container. */
export const managedBuiltInA2aAgentIds = demoAgentDefinitions.map((agent) => agent.id);

export function demoTestImageReference(): string {
  return getControlConfig().demo_agents.image;
}

// Deployment configuration is authoritative for built-in container services,
// including catalog records seeded before this setting existed. User-registered
// images and running Instance digests remain untouched.
export function configuredDemoAgent(agent: AgentGardenEntry): AgentGardenEntry {
  if (agent.source !== "BUILT_IN"
    || !managedBuiltInA2aAgentIds.includes(agent.id)
    || agent.configuration.onboardingSource !== "CONTAINER_IMAGE") return agent;
  const { imageDigest: _oldDigest, ...configuration } = agent.configuration;
  return { ...agent, configuration: {
    ...configuration,
    imageReference: demoTestImageReference(),
    imagePullSecretName: "",
  } };
}

export function demoAgentEndpoint(id: string): string {
  const canonicalId = legacyAgentIdAliases[id] ?? id;
  return `${demoServiceOrigin()}/api/v1/demo-agents/${encodeURIComponent(canonicalId)}`;
}

export function demoAgentCardUrl(id: string): string {
  return `${demoAgentEndpoint(id)}/agent-card`;
}

export function getDemoAgentDefinition(id: string): DemoAgentDefinition {
  const canonicalId = legacyAgentIdAliases[id] ?? id;
  const definition = demoAgentDefinitions.find((agent) => agent.id === canonicalId);
  if (!definition) throw new Error("Demo Agent was not found.");
  return definition;
}

export function demoAgentCard(id: string) {
  const definition = getDemoAgentDefinition(id);
  const endpoint = demoAgentEndpoint(definition.id);
  return {
    name: definition.name,
    description: definition.description,
    version: definition.execute ? "1.0.0" : "0.1.0-demo",
    supportedInterfaces: [
      {
        url: endpoint,
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      },
    ],
    capabilities: {
      streaming: false,
      pushNotifications: false,
    },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    skills: definition.skills.map((skill) => ({
      ...skill,
      examples: definition.examplePrompts,
    })),
  };
}

export type DemoAgentLogSink = (line: string) => void;

function stdoutDemoLog(line: string): void {
  console.log(line);
}

export async function runDemoAgentMessage(
  id: string,
  rawInput: unknown,
  logSink: DemoAgentLogSink = stdoutDemoLog,
) {
  const definition = getDemoAgentDefinition(id);
  const input = demoAgentMessageInputSchema.parse(rawInput);
  const prompt = input.params.message.parts
    .map((part) => part.text)
    .join("\n")
    .trim();
  const startedAt = Date.now();
  const runId = typeof input.id === "string" || typeof input.id === "number"
    ? String(input.id)
    : randomUUID();
  const runtimeLogs: string[] = [];
  const emit = (
    level: "info" | "warn" | "error",
    event: string,
    fields: Record<string, boolean | number | string | null> = {},
  ) => {
    const line = JSON.stringify({
      timestamp: new Date().toISOString(),
      level,
      event,
      component: "agent-garden-runtime",
      agentId: definition.id,
      runId,
      messageId: input.params.message.messageId,
      ...fields,
    });
    runtimeLogs.push(line);
    logSink(line);
  };
  emit("info", "agent.demo.run.started", {
    framework: definition.framework ?? "A2A SDK",
    promptLength: prompt.length,
  });

  try {
    const liveRun = definition.execute
      ? await definition.execute(prompt)
      : undefined;
    const occurredAt = new Date().toISOString();
    const traceEvents = liveRun?.traceEvents ?? definition.trace.map((step) => ({
      step,
      status: "COMPLETED" as const,
      summary: `${step} completed with deterministic sample data.`,
      occurredAt,
      attributes: { simulated: true },
    }));
    for (const traceEvent of traceEvents) {
      const attributes: Record<string, boolean | number | string | null> =
        traceEvent.attributes;
      emit(traceEvent.status === "FAILED" ? "error" : "info", "agent.demo.trace", {
        step: traceEvent.step,
        status: traceEvent.status,
        ...(typeof attributes.attempt === "number"
          ? { attempt: attributes.attempt }
          : {}),
        ...(typeof attributes.outcome === "string"
          ? { outcome: attributes.outcome }
          : {}),
      });
    }
    const executionRuntime = liveRun
      ? (definition.executionRuntime ?? "LOCAL_ANALYSIS_ENGINE")
      : "DETERMINISTIC_SAMPLE";
    emit("info", "agent.demo.run.finished", {
      status: "SUCCEEDED",
      durationMs: Date.now() - startedAt,
      executionRuntime,
      traceEventCount: traceEvents.length,
    });
    return {
      jsonrpc: "2.0",
      id: input.id,
      result: {
        message: {
          messageId: randomUUID(),
          role: "ROLE_AGENT",
          parts: [
            {
              text: liveRun?.text ?? definition.response(prompt),
            },
          ],
          metadata: {
            demo: !liveRun,
            simulatedBehavior: !liveRun,
            agentId: definition.id,
            protocol: "A2A 1.0",
            framework: definition.framework ?? "A2A SDK",
            executionRuntime,
            trace: traceEvents
              .filter((event) => event.status === "COMPLETED")
              .map((event) => event.step),
            traceEvents,
            runtimeLogs,
            ...(liveRun ? { data: liveRun.data } : {}),
          },
        },
      },
    };
  } catch (error) {
    emit("error", "agent.demo.run.failed", {
      status: "FAILED",
      durationMs: Date.now() - startedAt,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    throw error;
  }
}
