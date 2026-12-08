import { randomUUID } from "node:crypto";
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
import express, { type Request, type Response } from "express";
import { z } from "zod";

interface DemoA2aAgent {
  id: string;
  name: string;
  description: string;
  executionRuntime: "GIT_CLI_ENGINE" | "LOCAL_ANALYSIS_ENGINE";
  framework: string;
  skills: Array<{
    id: string;
    name: string;
    description: string;
    tags: string[];
  }>;
  examples: string[];
  execute(prompt: string): Promise<GitAgentRunResult>;
}

const legacyAliases: Record<string, string> = {
  "a2a-github-daily-triage": "a2a-git-activity-digest",
};

const demoA2aAgents: DemoA2aAgent[] = [
  {
    id: "a2a-git-activity-digest",
    name: "Git Activity Digest",
    description: "Summarizes recent commits, active contributors, and code hotspots across any Git repository.",
    executionRuntime: "GIT_CLI_ENGINE",
    framework: "Git CLI / A2A",
    skills: [
      { id: "git-activity-digest", name: "Git activity digest", description: "Summarizes commits, contributors, branches, and file churn.", tags: ["Git", "Activity"] },
      { id: "prepare-engineering-handoff", name: "Prepare engineering handoff", description: "Highlights active code areas and recent tags.", tags: ["Summary", "Handoff"] },
    ],
    examples: ["Summarize recent activity for https://github.com/octocat/Hello-World"],
    execute: (prompt) => runGitActivityDigest(prompt),
  },
  {
    id: "a2a-pull-request-risk-scanner",
    name: "Pull Request Risk Scanner",
    description: "Scans a pull request, branch diff, or unified patch for security, migration, and test-coverage risks.",
    executionRuntime: "GIT_CLI_ENGINE",
    framework: "Git CLI / A2A",
    skills: [
      { id: "scan-pull-request-risk", name: "Scan pull request risk", description: "Evaluates PR URLs, branch ranges, or unified diffs for risk signals.", tags: ["Git", "Risk"] },
      { id: "recommend-merge-gates", name: "Recommend merge gates", description: "Returns required reviews, migration checks, and test gates.", tags: ["Governance", "Approval"] },
    ],
    examples: ["Scan https://github.com/octocat/Hello-World HEAD~1..HEAD for merge risks"],
    execute: (prompt) => runPullRequestRiskScanner(prompt),
  },
  {
    id: "a2a-release-notes-composer",
    name: "Release Notes Composer",
    description: "Generates structured customer and operator release notes from Git tags or commit ranges.",
    executionRuntime: "GIT_CLI_ENGINE",
    framework: "Git CLI / A2A",
    skills: [
      { id: "compose-release-notes", name: "Compose release notes", description: "Groups commits by breaking changes, features, and fixes.", tags: ["Git", "Release"] },
      { id: "flag-release-followups", name: "Flag release follow-ups", description: "Detects migrations and deployment config updates.", tags: ["Operations", "Documentation"] },
    ],
    examples: ["Generate release notes for https://github.com/octocat/Hello-World"],
    execute: (prompt) => runReleaseNotesComposer(prompt),
  },
  {
    id: "a2a-financial-compliance-screener",
    name: "Financial Risk & Compliance Screener",
    description: "Screens internal transaction ledgers offline for AML structuring, velocity spikes, round-tripping, and FATF risks.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal Policy Engine / A2A",
    skills: [{ id: "screen-aml-transactions", name: "Screen AML/KYC transactions", description: "Offline structuring, round-tripping, and FATF checks.", tags: ["Finance", "Compliance"] }],
    examples: ["tx_id,account,counterparty,amount,country\nTX1,ACC-1,V-1,9800,US\nTX2,ACC-1,V-1,9700,US"],
    execute: (prompt) => runFinancialComplianceScreener(prompt),
  },
  {
    id: "a2a-financial-reconciliation-analyst",
    name: "Financial Statement & Reconciliation Analyst",
    description: "Reconciles dual internal ledgers or computes financial statement ratios offline.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal Finance Engine / A2A",
    skills: [{ id: "reconcile-financial-ledgers", name: "Reconcile financial ledgers", description: "Matches two CSV/JSON ledgers and flags variance and duplicates.", tags: ["Finance", "Audit"] }],
    examples: ["ref,amount\nINV-1,1000\n---\nref,amount\nINV-1,950"],
    execute: (prompt) => runFinancialReconciliationAnalyst(prompt),
  },
  {
    id: "a2a-pii-financial-redactor",
    name: "PII & Financial Data Redactor",
    description: "Classifies L1-L4 financial sensitivity and redacts Luhn-verified cards, national IDs, and PII offline.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal DLP Engine / A2A",
    skills: [{ id: "classify-financial-pii", name: "Classify & redact financial PII", description: "L1-L4 classification with Luhn and CN ID checksum verification.", tags: ["Privacy", "DLP"] }],
    examples: ["Card 4532-0151-1283-0366, mobile 13800138000"],
    execute: (prompt) => runPiiFinancialRedactor(prompt),
  },
  {
    id: "a2a-secret-leak-scanner",
    name: "Secret & Credential Leak Scanner",
    description: "Scans code, configs, diffs, and logs offline with precision rules and Shannon entropy detection.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal AppSec Engine / A2A",
    skills: [{ id: "scan-leaked-secrets", name: "Scan leaked secrets", description: "Detects keys, private keys, DB passwords, and high-entropy secrets.", tags: ["Security", "AppSec"] }],
    examples: ["AWS_KEY=AKIAIOSFODNN7EXAMPLE"],
    execute: (prompt) => runSecretLeakScanner(prompt),
  },
  {
    id: "a2a-k8s-iac-security-auditor",
    name: "K8s & IaC Security Auditor",
    description: "Audits Kubernetes YAML, Dockerfiles, and Terraform HCL offline against security baselines.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal CloudSec Engine / A2A",
    skills: [{ id: "audit-k8s-iac-baseline", name: "Audit K8s & IaC security baseline", description: "Checks privileged pods, RBAC, Dockerfiles, and Terraform exposure.", tags: ["Security", "CloudSec"] }],
    examples: ["apiVersion: apps/v1\nkind: Deployment"],
    execute: (prompt) => runK8sIacSecurityAuditor(prompt),
  },
  {
    id: "a2a-openapi-contract-linter",
    name: "API Contract & OpenAPI Linter",
    description: "Lints OpenAPI 3.x and Swagger 2.0 specs offline for auth, HTTPS, pagination, and error contracts.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal API Governance / A2A",
    skills: [{ id: "lint-openapi-contract", name: "Lint OpenAPI contract", description: "Grades API security, error models, and REST conventions.", tags: ["Coding", "OpenAPI"] }],
    examples: ["{\"openapi\":\"3.0.3\",\"paths\":{\"/users\":{\"get\":{\"responses\":{\"200\":{\"description\":\"ok\"}}}}}}"],
    execute: (prompt) => runOpenApiContractLinter(prompt),
  },
  {
    id: "a2a-dependency-license-auditor",
    name: "Dependency & License Compliance Auditor",
    description: "Audits package manifests and SBOMs offline for known high-risk CVEs, floating versions, and copyleft licenses.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal Supply-Chain Engine / A2A",
    skills: [{ id: "audit-dependencies-licenses", name: "Audit dependencies & licenses", description: "Checks offline CVE baselines, pinning, and copyleft licenses.", tags: ["Coding", "SBOM"] }],
    examples: ["{\"dependencies\":{\"lodash\":\"4.17.15\"}}"],
    execute: (prompt) => runDependencyLicenseAuditor(prompt),
  },
  {
    id: "a2a-dataset-profiler",
    name: "Dataset Profiler & Anomaly Analyst",
    description: "Profiles CSV/JSON datasets offline with quantiles, null rates, IQR/Z-Score outliers, and correlations.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal Analytics Engine / A2A",
    skills: [{ id: "profile-dataset-anomalies", name: "Profile dataset & detect outliers", description: "Column statistics, IQR/Z-score outliers, and correlations.", tags: ["Data", "Analytics"] }],
    examples: ["id,amount\n1,100\n2,102\n3,98\n4,9500"],
    execute: (prompt) => runDatasetProfiler(prompt),
  },
  {
    id: "a2a-sql-schema-analyzer",
    name: "SQL Query & Schema Analyzer",
    description: "Audits SQL queries, EXPLAIN plans, and DDL migrations offline for Seq Scans and lock hazards.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal SQL Engine / A2A",
    skills: [{ id: "analyze-sql-ddl", name: "Analyze SQL & zero-downtime DDL", description: "Detects blocking index builds, lock hazards, and query bottlenecks.", tags: ["Data", "SQL"] }],
    examples: ["CREATE INDEX idx_u ON users(email);"],
    execute: (prompt) => runSqlSchemaAnalyzer(prompt),
  },
  {
    id: "a2a-log-rca-analyzer",
    name: "Production Log & Stacktrace RCA Analyzer",
    description: "Clusters internal production logs offline to deduplicate exceptions, pinpoint first-error times, and draft RCA briefs.",
    executionRuntime: "LOCAL_ANALYSIS_ENGINE",
    framework: "Internal Diagnostics Engine / A2A",
    skills: [{ id: "cluster-production-logs", name: "Cluster production logs & stacktraces", description: "Deduplicates error signatures and extracts root exceptions.", tags: ["Data", "Logs"] }],
    examples: ["2026-12-01T08:01:12Z ERROR TimeoutException upstream status=504"],
    execute: (prompt) => runLogRcaAnalyzer(prompt),
  },
];

const sendMessageSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]),
  method: z.literal("SendMessage"),
  params: z.object({
    message: z.object({
      messageId: z.string().min(1),
      role: z.literal("ROLE_USER"),
      parts: z.array(z.object({
        text: z.string().trim().min(1).max(4_000),
      }).passthrough()).min(1).max(16),
    }).passthrough(),
  }).passthrough(),
}).passthrough();

export function getDemoA2aAgent(id: string): DemoA2aAgent {
  const canonical = legacyAliases[id] ?? id;
  const agent = demoA2aAgents.find((candidate) => candidate.id === canonical);
  if (!agent) {
    throw new Error(`Unknown demo A2A Agent: ${id}`);
  }
  return agent;
}

export function createDemoAgentCard(id: string, baseUrl: string) {
  const agent = getDemoA2aAgent(id);
  return {
    name: agent.name,
    description: agent.description,
    version: "1.0.0",
    supportedInterfaces: [
      {
        url: baseUrl.replace(/\/$/, ""),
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
    skills: agent.skills.map((skill) => ({
      ...skill,
      examples: agent.examples,
    })),
  };
}

export async function runDemoA2aMessage(
  id: string,
  rawInput: unknown,
  logSink: (line: string) => void = () => undefined,
) {
  const agent = getDemoA2aAgent(id);
  const input = sendMessageSchema.parse(rawInput);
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
      component: "tali-builtin-agent-a2a",
      agentId: agent.id,
      runId,
      messageId: input.params.message.messageId,
      ...fields,
    });
    runtimeLogs.push(line);
    logSink(line);
  };
  emit("info", "agent.demo.run.started", { promptLength: prompt.length });
  try {
    const run = await agent.execute(prompt);
    for (const traceEvent of run.traceEvents) {
      emit(traceEvent.status === "FAILED" ? "error" : "info", "agent.demo.trace", {
        step: traceEvent.step,
        status: traceEvent.status,
        simulated: false,
      });
    }
    emit("info", "agent.demo.run.finished", {
      status: "SUCCEEDED",
      durationMs: Date.now() - startedAt,
      executionRuntime: agent.executionRuntime,
      traceEventCount: run.traceEvents.length,
    });
    return {
      jsonrpc: "2.0",
      id: input.id,
      result: {
        message: {
          messageId: randomUUID(),
          role: "ROLE_AGENT",
          parts: [{ text: run.text }],
          metadata: {
            demo: false,
            agentId: agent.id,
            protocol: "A2A 1.0",
            framework: agent.framework,
            executionRuntime: agent.executionRuntime,
            simulatedBehavior: false,
            trace: run.traceEvents
              .filter((event) => event.status === "COMPLETED")
              .map((event) => event.step),
            traceEvents: run.traceEvents,
            runtimeLogs,
            data: run.data,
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

export function startA2aServer(agentId: string): void {
  const agent = getDemoA2aAgent(agentId);
  const host = process.env.HOST?.trim() || "0.0.0.0";
  const port = parsePort(process.env.PORT);
  const configuredBaseUrl = process.env.TALI_A2A_BASE_URL?.trim().replace(/\/$/, "");
  const app = express();

  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb", type: ["application/json", "application/a2a+json"] }));
  app.get("/healthz", (_request, response) => {
    response.status(200).json({ agentId: agent.id, service: "tali-builtin-agent-a2a", status: "ok" });
  });
  const serveCard = (request: Request, response: Response) => {
    const baseUrl = configuredBaseUrl || `${request.protocol}://${request.get("host")}`;
    response.status(200).json(createDemoAgentCard(agent.id, baseUrl));
  };
  app.get("/.well-known/agent-card.json", serveCard);
  app.get("/agent-card", serveCard);
  app.post(["/", "/a2a"], async (request, response) => {
    const parsed = sendMessageSchema.safeParse(request.body);
    if (!parsed.success) {
      console.warn(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: "warn",
        event: "agent.demo.request.rejected",
        component: "tali-builtin-agent-a2a",
        agentId: agent.id,
        errorType: "INVALID_A2A_REQUEST",
      }));
      response.status(400).json({
        jsonrpc: "2.0",
        id: request.body?.id ?? null,
        error: {
          code: -32602,
          message: "Invalid A2A SendMessage request.",
        },
      });
      return;
    }
    try {
      response.status(200).json(await runDemoA2aMessage(
        agent.id,
        parsed.data,
        (line) => console.log(line),
      ));
    } catch (error) {
      response.status(422).json({
        jsonrpc: "2.0",
        id: parsed.data.id,
        error: {
          code: -32000,
          message: error instanceof Error ? error.message : "Agent execution failed.",
        },
      });
    }
  });

  const httpServer = app.listen(port, host, () => {
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "info",
      event: "agent.demo.server.listening",
      component: "tali-builtin-agent-a2a",
      agentId: agent.id,
      agentName: agent.name,
      host,
      port,
    }));
  });
  installShutdownHandlers(httpServer);
}

function installShutdownHandlers(httpServer: ReturnType<express.Express["listen"]>): void {
  const shutdown = (signal: string) => {
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "info",
      event: "agent.demo.server.stopping",
      component: "tali-builtin-agent-a2a",
      signal,
    }));
    httpServer.close((error) => {
      if (error) {
        console.error(JSON.stringify({
          timestamp: new Date().toISOString(),
          level: "error",
          event: "agent.demo.server.stop_failed",
          component: "tali-builtin-agent-a2a",
          errorType: error.name,
        }));
        process.exitCode = 1;
      }
    });
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

function parsePort(value: string | undefined): number {
  const parsed = Number(value ?? "3000");
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
    throw new Error(`PORT must be an integer between 1 and 65535; received ${value ?? ""}.`);
  }
  return parsed;
}
