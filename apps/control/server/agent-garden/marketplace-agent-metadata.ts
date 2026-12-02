import type {
  AgentMarketplaceBrief,
  AgentGardenEntry,
} from "@tali/contracts";

type MarketplaceDefinition = {
  category: string;
  description: string;
  examplePrompts: string[];
  id: string;
  integrationType: "a2a";
  name: string;
  platformLabel: string;
  skills: AgentGardenEntry["skills"];
};

const marketplaceBriefs: Record<string, AgentMarketplaceBrief> = {
  "a2a-git-activity-digest": {
    tagline: "Summarize real commit activity, contributors, and code hotspots across any Git host.",
    overview:
      "Git Activity Digest clones any accessible GitHub, Bitbucket, GitLab, or self-hosted Git repository shallowly and analyzes recent commit history, contributor velocity, active code areas, and release tags into a concise engineering handoff.",
    useCases: [
      "Generate a daily or weekly engineering digest from any GitHub, Bitbucket, or GitLab repository.",
      "Identify high-churn modules and active contributors before stand-up or sprint review.",
      "Summarize pasted git logs without granting write access to source control.",
    ],
    inputs: [
      "Any Git repository URL (GitHub, Bitbucket, GitLab, Gitea, or self-hosted Git)",
      "Optional time window (e.g. 24h, 7d, 30d) or branch name",
      "Or a pasted commit log for offline analysis",
    ],
    outputs: [
      "Commit volume, diff churn, and commit-type breakdown",
      "Top contributors and hottest repository areas",
      "Recent commits and latest release tags",
    ],
    requirements: [
      "Network reachability to the target Git remote (or pasted commit log)",
      "Read-only repository access for public or reachable Git remotes",
      "Compatible A2A caller or Agent Garden runner",
    ],
  },
  "a2a-pull-request-risk-scanner": {
    tagline: "Scan pull requests, branch diffs, and patches for merge risks across any Git provider.",
    overview:
      "Pull Request Risk Scanner inspects real diffs from GitHub PR URLs, Bitbucket PR URLs, GitLab MR URLs, arbitrary Git base..head revision ranges, or pasted unified diffs. It scores security, database migration, infrastructure, blast-radius, and missing-test signals and recommends concrete merge gates.",
    useCases: [
      "Scan a GitHub, Bitbucket, or GitLab pull request before requesting final approval.",
      "Compare two branches or commits on any self-hosted Git server for auth and migration risks.",
      "Paste a local git diff directly to get an instant risk score and merge checklist.",
    ],
    inputs: [
      "GitHub PR URL, Bitbucket PR URL, or GitLab MR URL",
      "Any Git repository URL with a base..head revision range",
      "Or a pasted unified git diff",
    ],
    outputs: [
      "Risk rating (HIGH / MEDIUM / LOW) and numeric score",
      "Concrete file-level risk signals (auth, secrets, migrations, infra, missing tests)",
      "Actionable merge gates and changed-file inventory",
    ],
    requirements: [
      "Reachable Git remote or pasted unified diff",
      "Read-only access — no branches or pull requests are modified",
      "Human reviewer sign-off for high-risk merge gates",
    ],
  },
  "a2a-release-notes-composer": {
    tagline: "Generate customer and operator release notes from Git tags and commits on any Git repo.",
    overview:
      "Release Notes Composer inspects real Git tag or commit ranges across GitHub, Bitbucket, GitLab, or any Git repository. It categorizes Conventional Commits into breaking changes, new features, and fixes while automatically flagging migrations and deployment manifest changes for operators.",
    useCases: [
      "Draft customer-facing release notes between two Git tags (e.g. v1.2.0..v1.3.0).",
      "Automatically surface database migration and Helm/Docker operator notes from commit diffs.",
      "Turn a pasted list of commit messages into structured release notes.",
    ],
    inputs: [
      "Any Git repository URL with an optional tag or commit range",
      "Automatic latest-tag range detection when no range is specified",
      "Or a pasted commit list",
    ],
    outputs: [
      "Grouped breaking changes, features, and fixes with commit SHAs",
      "Operator and migration rollout notes",
      "Contributor summary for the release range",
    ],
    requirements: [
      "Reachable Git repository or pasted commit list",
      "Read-only Git access",
      "Release owner review before external publication",
    ],
  },
  "a2a-financial-compliance-screener": {
    tagline: "Run air-gapped AML/KYC transaction screening without sending financial data outside the intranet.",
    overview:
      "Financial Risk & Compliance Screener evaluates CSV, Markdown, or JSON transaction ledgers entirely inside your private infrastructure. It detects structuring (smurfing), account velocity spikes, reciprocal round-tripping transfers, FATF high-risk jurisdictions, and reporting-threshold breaches with clear escalation gates.",
    useCases: [
      "Screen daily payment or wire-transfer exports for AML structuring and round-tripping.",
      "Detect high-risk FATF jurisdiction exposure before settlement.",
      "Generate auditable evidence packets for Tier-2 compliance analysts.",
    ],
    inputs: [
      "CSV, Markdown, or JSON transaction ledger",
      "Optional custom reporting threshold (e.g. threshold=5000)",
    ],
    outputs: [
      "Overall risk rating (HIGH / MEDIUM / LOW) and numeric score",
      "Flagged transactions grouped by AML/KYC rule",
      "Actionable compliance holds and SAR escalation checklist",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "Compliance analyst sign-off for holds or regulatory filings",
    ],
  },
  "a2a-financial-reconciliation-analyst": {
    tagline: "Automate dual-ledger reconciliation and financial ratio variance checks inside the corporate network.",
    overview:
      "Financial Statement & Reconciliation Analyst matches two internal CSV/JSON ledgers (such as General Ledger vs. Bank Statement) to surface exact amount variances, unmatched entries, and duplicate references, or analyzes single financial statements for key profitability, leverage, and period-over-period shifts.",
    useCases: [
      "Reconcile daily settlement batches against bank statements.",
      "Identify duplicate invoice postings and missing counterparty entries.",
      "Compute gross margin, net margin, debt-to-asset ratio, and QoQ/YoY deltas.",
    ],
    inputs: [
      "Two CSV/JSON ledgers separated by `---` for reconciliation",
      "Or a financial statement table for ratio and variance analysis",
    ],
    outputs: [
      "Matched vs. exception summary with total dollar variance",
      "Line-by-line mismatches, missing items, and duplicate alerts",
      "Key financial ratios and significant period deltas",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "Finance controller review before posting adjusting journal entries",
    ],
  },
  "a2a-pii-financial-redactor": {
    tagline: "Classify L1-L4 financial sensitivity and redact PII/payment cards offline before data leaves a boundary.",
    overview:
      "PII & Financial Data Redactor scans internal text, tickets, and logs completely offline using Luhn payment-card checksums, ISO 7064 Chinese national ID verification, SSN, IBAN, phone, email, and IPv4 detectors. It classifies data into L1-L4 sensitivity tiers and outputs ready-to-use redacted text.",
    useCases: [
      "Sanitize support transcripts and production logs before sharing with engineering or LLMs.",
      "Classify exported financial files against L1-L4 data security tiers.",
      "Mask Luhn-verified card numbers and national IDs without false positives on order IDs.",
    ],
    inputs: [
      "Raw text, support tickets, CSV excerpts, or application logs",
      "Purely local execution with no data leaving the cluster",
    ],
    outputs: [
      "L1-L4 sensitivity classification and per-field hit counts",
      "Cleanly redacted output with structured redaction tokens",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "Data governance policy for downstream use of redacted artifacts",
    ],
  },
  "a2a-secret-leak-scanner": {
    tagline: "Detect leaked cloud keys, private keys, DB passwords, and high-entropy tokens offline.",
    overview:
      "Secret & Credential Leak Scanner combines precision pattern detectors (AWS, GitHub, GitLab, Slack, Stripe, PEM private keys, JWTs, database URLs) with Shannon entropy analysis to catch hardcoded credentials in code, configs, diffs, and logs without ever echoing raw secret values.",
    useCases: [
      "Scan configuration files, diffs, or logs before sharing or committing.",
      "Catch high-entropy hardcoded API tokens missed by static regexes.",
      "Produce masked incident evidence and immediate key-rotation steps.",
    ],
    inputs: [
      "Source code snippets, .env files, diffs, or log excerpts",
      "Purely offline scanning inside the Project cluster",
    ],
    outputs: [
      "Verdict (CRITICAL / HIGH / CLEAN) and line-numbered masked findings",
      "Immediate credential revocation and secret-store migration guidance",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "Security/platform owner to rotate any confirmed leaked secrets",
    ],
  },
  "a2a-k8s-iac-security-auditor": {
    tagline: "Audit Kubernetes YAML, Dockerfiles, and Terraform HCL offline against enterprise security baselines.",
    overview:
      "K8s & IaC Security Auditor inspects container and infrastructure manifests entirely offline for privileged containers, host namespace sharing, hostPath mounts, wildcard RBAC, root Dockerfiles, mutable :latest tags, and unrestricted 0.0.0.0/0 or unencrypted Terraform resources.",
    useCases: [
      "Gate Kubernetes Deployment and RBAC YAML before cluster rollout.",
      "Audit Dockerfiles for root execution and supply-chain anti-patterns.",
      "Verify Terraform security groups and database encryption settings.",
    ],
    inputs: [
      "Kubernetes YAML manifests, Dockerfiles, or Terraform HCL blocks",
      "Purely local baseline inspection with zero cluster mutation",
    ],
    outputs: [
      "Compliance verdict (PASS / WARN / FAIL) and 0-100 score",
      "Rule-ID findings (K8S/DOC/TF) with concrete hardening fixes",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "Platform engineering approval for any baseline exceptions",
    ],
  },
  "a2a-openapi-contract-linter": {
    tagline: "Enforce API security, pagination, error-contract, and REST governance on OpenAPI specs offline.",
    overview:
      "API Contract & OpenAPI Linter parses OpenAPI 3.x and Swagger 2.0 JSON/YAML specifications offline and grades them against production governance standards: authentication schemes, HTTPS server URLs, 4xx error contracts, collection pagination parameters, operationId coverage, and RESTful naming.",
    useCases: [
      "Review microservice OpenAPI specs before gateway publication.",
      "Detect unauthenticated endpoints and missing pagination on list routes.",
      "Standardize API error models across internal engineering teams.",
    ],
    inputs: [
      "OpenAPI 3.x or Swagger 2.0 specification (JSON or YAML)",
      "Purely offline contract linting",
    ],
    outputs: [
      "Governance score (0-100, Grade A-D) and operation count",
      "Rule-referenced findings with concrete contract remediation steps",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "API owner sign-off for intentional contract deviations",
    ],
  },
  "a2a-dependency-license-auditor": {
    tagline: "Audit package manifests and SBOMs offline for known high-risk CVEs, floating versions, and copyleft licenses.",
    overview:
      "Dependency & License Compliance Auditor parses package.json, CycloneDX SBOM JSON, requirements.txt, and go.mod offline to detect known high-severity vulnerabilities, unpinned wildcard dependencies, and copyleft license risks (GPL/AGPL/SSPL) without contacting external registries.",
    useCases: [
      "Screen third-party dependency manifests in air-gapped enterprise environments.",
      "Flag AGPL/GPL copyleft obligations before shipping commercial software.",
      "Enforce bounded version pinning across Node.js, Python, and Go repos.",
    ],
    inputs: [
      "package.json, CycloneDX SBOM JSON, requirements.txt, or go.mod",
      "Purely offline supply-chain analysis",
    ],
    outputs: [
      "Supply-chain gate verdict (PASS / REVIEW / BLOCK)",
      "Offline CVE hits, license alerts, and unpinned dependency list",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "Legal or security review for copyleft or vulnerability waivers",
    ],
  },
  "a2a-dataset-profiler": {
    tagline: "Profile CSV/JSON datasets offline with quantiles, null rates, IQR/Z-Score outliers, and correlations.",
    overview:
      "Dataset Profiler & Anomaly Analyst ingests tabular CSV, TSV, Markdown, or JSON datasets completely offline, infers column types, calculates missing rates and full distribution quantiles, isolates statistical outlier rows using IQR and Z-Score thresholds, and surfaces strong Pearson correlations.",
    useCases: [
      "Run instant data-quality checks on exported financial or operational CSVs.",
      "Pinpoint anomalous transactions, latency spikes, or corrupted rows.",
      "Discover strongly correlated numeric KPIs before modeling.",
    ],
    inputs: [
      "CSV, TSV, Markdown table, or JSON array payload",
      "Purely local statistical computation",
    ],
    outputs: [
      "Per-column type, null rate, cardinality, and quantile profiles",
      "Exact outlier row indices with median and Z-score evidence",
      "Strong numeric correlation pairs (|r| >= 0.70)",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "Analyst review to distinguish true anomalies from valid business spikes",
    ],
  },
  "a2a-sql-schema-analyzer": {
    tagline: "Audit SQL queries, EXPLAIN plans, and DDL migrations offline for lock hazards and Seq Scans.",
    overview:
      "SQL Query & Schema Analyzer inspects PostgreSQL/MySQL DDL scripts, application SQL queries, and EXPLAIN ANALYZE plans offline to flag blocking index creation, unsafe NOT NULL column additions, table-rewrite ALTER statements, leading-wildcard LIKE patterns, and large sequential scans.",
    useCases: [
      "Verify database migrations for zero-downtime safety before release.",
      "Diagnose Seq Scan and disk-spill Sort bottlenecks from EXPLAIN output.",
      "Catch destructive DROP/TRUNCATE or missing-WHERE mutations early.",
    ],
    inputs: [
      "SQL queries, DDL migration scripts, or EXPLAIN ANALYZE output",
      "Purely offline static & plan analysis",
    ],
    outputs: [
      "Risk rating (HIGH / MEDIUM / LOW) and rule-indexed findings",
      "Zero-downtime expand-and-contract and indexing recommendations",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "DBA or service-owner review for high-impact schema changes",
    ],
  },
  "a2a-log-rca-analyzer": {
    tagline: "Cluster internal application and Kubernetes logs offline to isolate root exceptions and 5xx bursts.",
    overview:
      "Production Log & Stacktrace RCA Analyzer normalizes dynamic timestamps, UUIDs, and IP addresses inside raw logs completely offline to deduplicate noisy error storms into ranked clusters, extract top exception classes, identify the first-seen failure timestamp, and summarize HTTP 5xx impact.",
    useCases: [
      "Triage noisy production Java, Node.js, Python, or Nginx error logs.",
      "Identify the first-seen error timestamp and primary exception class.",
      "Produce concise, token-normalized incident briefs for SRE handoff.",
    ],
    inputs: [
      "Raw application logs, Kubernetes pod logs, or HTTP access logs",
      "Purely local log clustering with zero external egress",
    ],
    outputs: [
      "Severity rating, error/warning counts, HTTP 5xx count, and first-error time",
      "Deduplicated error clusters ranked by frequency and top exception classes",
    ],
    requirements: [
      "Purely internal execution — zero external API calls",
      "On-call engineer verification before executing production mitigations",
    ],
  },
  "adk-customer-service": {
    tagline: "Turn multimodal support evidence into a reviewable resolution.",
    overview:
      "Customer Service is a blueprint for support teams that receive a mixture of messages, product photos, and streamed evidence. It organizes the issue, identifies customer impact, recommends a bounded next action, and keeps account-changing decisions behind a human approval step.",
    useCases: [
      "Triage damaged-product and delivery cases with image evidence.",
      "Prepare consistent replacement, refund, or escalation recommendations.",
      "Create a concise handoff when a case requires specialist review.",
    ],
    inputs: [
      "Customer message or conversation summary",
      "Product images or streamed visual evidence",
      "Order, policy, and account context",
    ],
    outputs: [
      "Structured issue and impact summary",
      "Recommended resolution with policy rationale",
      "Explicit human-approval and escalation checklist",
    ],
    requirements: [
      "A READY Hermes Coordinator for delegation",
      "Approved access to customer and order context",
      "Human approval policy for credits, refunds, or account changes",
    ],
  },
  "adk-global-kyc-agent": {
    tagline: "Assemble traceable KYC evidence across jurisdictions.",
    overview:
      "Global KYC Agent coordinates entity resolution, registry lookup, filing comparison, and risk review into one evidence-backed onboarding brief. It is designed to surface inconsistencies and missing ownership information instead of hiding uncertainty behind a single score.",
    useCases: [
      "Review an international supplier before onboarding.",
      "Compare company identity and ownership evidence across registries.",
      "Prepare an enhanced-review packet for a compliance analyst.",
    ],
    inputs: [
      "Company name, jurisdiction, and known identifiers",
      "Registry extracts and regulatory filings",
      "Organization-specific onboarding policy",
    ],
    outputs: [
      "Entity identity and ownership evidence map",
      "Conflicts, missing records, and manual-review flags",
      "Review disposition with cited rationale",
    ],
    requirements: [
      "Authorized registry or filing data sources",
      "Current KYC policy and jurisdiction rules",
      "Compliance reviewer for final disposition",
    ],
  },
  "adk-nurse-handover": {
    tagline: "Convert shift records into a concise, structured clinical handover.",
    overview:
      "Nurse Handover is a human-supervised summarization blueprint for turning detailed shift notes into a consistent handover. It organizes situation, background, assessment, and recommendations while highlighting incomplete observations that a clinician must verify.",
    useCases: [
      "Prepare an ISBAR-style end-of-shift handover.",
      "Surface incomplete observations and medication follow-ups.",
      "Standardize handover structure across wards or teams.",
    ],
    inputs: [
      "Shift notes and observation records",
      "Medication and treatment timeline",
      "Local handover schema and clinical instructions",
    ],
    outputs: [
      "Structured handover summary",
      "Watch items and missing-information flags",
      "Next-shift follow-up checklist",
    ],
    requirements: [
      "Approved access to relevant clinical records",
      "Organization-specific privacy and retention controls",
      "Clinician verification before operational use",
    ],
  },
  "adk-deep-search": {
    tagline: "Plan, evaluate, and synthesize evidence for complex questions.",
    overview:
      "Deep Search breaks an open-ended question into bounded research threads, evaluates candidate sources, and produces a synthesis that preserves uncertainty. It is suited to work where source quality and disagreement matter as much as the final answer.",
    useCases: [
      "Compare technical or market approaches before a decision.",
      "Build an evidence brief from multiple source types.",
      "Identify consensus, disagreement, and unanswered questions.",
    ],
    inputs: [
      "Research question and scope constraints",
      "Approved search and Vector Databases",
      "Source-quality and freshness criteria",
    ],
    outputs: [
      "Research plan and evidence inventory",
      "Source-quality and uncertainty notes",
      "Concise synthesis with recommended follow-ups",
    ],
    requirements: [
      "Approved search or knowledge integrations",
      "A clearly bounded research question",
      "Human review for high-impact conclusions",
    ],
  },
  "adk-cyber-guardian": {
    tagline: "Coordinate alert triage into an auditable response plan.",
    overview:
      "Cyber Guardian is a multi-agent security-response blueprint that correlates alert evidence, assigns a bounded severity, and prepares containment and investigation steps. High-impact actions remain visible and subject to existing access and approval policies.",
    useCases: [
      "Triage suspicious authentication and identity alerts.",
      "Correlate related alerts into a single incident timeline.",
      "Prepare containment steps for analyst approval.",
    ],
    inputs: [
      "Security alerts and identity events",
      "Asset, account, and recent-change context",
      "Incident severity and containment policies",
    ],
    outputs: [
      "Severity assessment with evidence",
      "Containment and investigation plan",
      "Approval-gated action checklist",
    ],
    requirements: [
      "Read access to approved security telemetry",
      "Current incident-response and access policies",
      "Security analyst approval for containment actions",
    ],
  },
  "adk-academic-research": {
    tagline: "Map recent literature and surface emerging research areas.",
    overview:
      "Academic Research helps researchers discover publications, cluster related work, and explain how a field is changing. The blueprint focuses on transparent grouping and citation-ready notes rather than presenting an opaque literature ranking.",
    useCases: [
      "Prepare a literature scan for a new research question.",
      "Cluster publications by method, dataset, or finding.",
      "Identify emerging topics and underexplored gaps.",
    ],
    inputs: [
      "Research topic, timeframe, and discipline",
      "Publication metadata and abstracts",
      "Inclusion, exclusion, and quality criteria",
    ],
    outputs: [
      "Grouped literature map",
      "Citation-ready publication summaries",
      "Emerging themes and research-gap brief",
    ],
    requirements: [
      "Approved scholarly search sources",
      "Defined review timeframe and inclusion criteria",
      "Researcher validation of citations and claims",
    ],
  },
  "adk-small-business-loans": {
    tagline: "Coordinate document intake into a reviewable lending recommendation.",
    overview:
      "Small Business Loans organizes application intake, document extraction, policy checks, and underwriting evidence into one review packet. The Agent recommends a disposition but leaves regulated lending decisions and exceptions with an authorized reviewer.",
    useCases: [
      "Check an application package for missing evidence.",
      "Summarize financial and business signals for underwriting.",
      "Route exceptions to the correct lending reviewer.",
    ],
    inputs: [
      "Application form and business documents",
      "Structured financial and identity data",
      "Current lending policy and exception rules",
    ],
    outputs: [
      "Document completeness report",
      "Underwriting evidence summary",
      "Recommendation and manual-review flags",
    ],
    requirements: [
      "Approved document and financial-data access",
      "Current lending and fair-decision policies",
      "Authorized underwriter for final decisions",
    ],
  },
  "adk-software-bug-assistant": {
    tagline: "Turn fragmented engineering evidence into a focused remediation plan.",
    overview:
      "Software Bug Assistant combines issue reports, logs, recent changes, and runbook context to form a testable diagnosis. It is designed to reduce investigation overhead while keeping code changes, ticket updates, and deployments under normal engineering controls.",
    useCases: [
      "Triage a production issue before assigning an owner.",
      "Correlate symptoms with recent changes and known incidents.",
      "Prepare a reproduction and remediation checklist.",
    ],
    inputs: [
      "Issue or ticket description",
      "Logs, traces, and recent-change context",
      "Runbooks and service ownership metadata",
    ],
    outputs: [
      "Ranked root-cause hypotheses",
      "Reproduction and validation plan",
      "Remediation checklist with owner handoff",
    ],
    requirements: [
      "Read access to approved engineering systems",
      "Service ownership and runbook context",
      "Normal review policy for code or deployment changes",
    ],
  },
  "adk-travel-concierge": {
    tagline: "Orchestrate a personalized itinerary that can adapt in real time.",
    overview:
      "Travel Concierge combines traveler preferences, inventory context, and live itinerary changes into a coordinated journey plan. Recommendations remain explainable, and booking or payment actions can be separated behind explicit user confirmation.",
    useCases: [
      "Build an itinerary from preferences and constraints.",
      "Re-plan a journey after a delay or cancellation.",
      "Prepare contextual alerts and next-best travel options.",
    ],
    inputs: [
      "Traveler preferences, dates, and budget",
      "Destination and inventory context",
      "Live itinerary or disruption events",
    ],
    outputs: [
      "Personalized itinerary with rationale",
      "Alternative options and trade-offs",
      "Real-time change and confirmation checklist",
    ],
    requirements: [
      "Approved travel search or inventory integrations",
      "User confirmation for bookings and payments",
      "Current traveler preferences and constraints",
    ],
  },
  "adk-time-series-forecasting": {
    tagline: "Build an explainable forecast from structured historical signals.",
    overview:
      "Time Series Forecasting prepares a repeatable forecasting workflow from validated historical data. It reports uncertainty, notable drivers, and operational follow-ups so teams can judge the forecast rather than treating it as a single unquestionable number.",
    useCases: [
      "Forecast demand, volume, or capacity from historical data.",
      "Compare baseline and event-adjusted scenarios.",
      "Explain uncertainty and operational thresholds.",
    ],
    inputs: [
      "Timestamped historical observations",
      "Known events and explanatory features",
      "Forecast horizon and evaluation metric",
    ],
    outputs: [
      "Forecast series and confidence interval",
      "Driver and anomaly explanation",
      "Threshold-based operational follow-ups",
    ],
    requirements: [
      "Validated historical data with stable timestamps",
      "Defined horizon and evaluation criteria",
      "Domain review before operational decisions",
    ],
  },
  "adk-llm-auditor": {
    tagline: "Evaluate model behavior against reviewable quality and policy criteria.",
    overview:
      "LLM Auditor applies a structured evaluation rubric to model responses, records evidence for each finding, and recommends bounded guardrail changes. It supports governance review without claiming that an automated score replaces accountable human judgment.",
    useCases: [
      "Review a response set before a model or prompt release.",
      "Compare quality and safety behavior across versions.",
      "Prepare policy and guardrail improvement recommendations.",
    ],
    inputs: [
      "Model responses and evaluation prompts",
      "Quality, safety, and policy rubric",
      "Expected behavior and severity definitions",
    ],
    outputs: [
      "Criterion-level findings with evidence",
      "Severity and confidence summary",
      "Reviewable guardrail recommendations",
    ],
    requirements: [
      "Approved response datasets",
      "Versioned evaluation and policy rubric",
      "Governance reviewer for policy changes",
    ],
  },
  "adk-personalized-shopping": {
    tagline: "Create transparent recommendations from preferences and product evidence.",
    overview:
      "Personalized Shopping combines stated preferences, product attributes, and multimodal context into a ranked recommendation brief. It explains trade-offs and keeps purchase or account actions separate from the recommendation step.",
    useCases: [
      "Compare products against explicit preferences and budget.",
      "Use images or descriptions to find similar items.",
      "Explain why one option is a better fit than another.",
    ],
    inputs: [
      "Preferences, constraints, and budget",
      "Product catalog and availability context",
      "Optional image or multimodal reference",
    ],
    outputs: [
      "Ranked product recommendations",
      "Feature, price, and preference trade-offs",
      "Questions or missing context that could change the ranking",
    ],
    requirements: [
      "Approved product and inventory sources",
      "Current user preferences and consent",
      "Explicit confirmation before purchase actions",
    ],
  },
};

export function marketplaceMetadataFor(
  definition: MarketplaceDefinition,
): AgentMarketplaceBrief {
  const explicit = marketplaceBriefs[definition.id];
  if (explicit) return explicit;
  return {
    tagline: definition.description,
    overview:
      `${definition.name} is a ${definition.platformLabel} sample for ` +
      `${definition.category.toLowerCase()} workflows. It publishes bounded ` +
      "skills through an Agent Card and is designed to demonstrate discovery, Instance materialization, and delegation.",
    useCases: definition.examplePrompts.slice(0, 3),
    inputs: [
      "Natural-language task and scope",
      "Coordinator-provided context",
      "Applicable Project policies",
    ],
    outputs: definition.skills.map((skill) => skill.description),
    requirements: [
      "A READY Hermes Coordinator for delegation",
      "Network access to the advertised A2A endpoint",
      "Applicable Project access and approval policies",
    ],
  };
}
