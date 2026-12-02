import { describe, expect, it } from "vitest";
import {
  runDatasetProfiler,
  runDependencyLicenseAuditor,
  runFinancialComplianceScreener,
  runFinancialReconciliationAnalyst,
  runK8sIacSecurityAuditor,
  runLogRcaAnalyzer,
  runOpenApiContractLinter,
  runPiiFinancialRedactor,
  runSecretLeakScanner,
  runSqlSchemaAnalyzer,
} from "./enterprise-agents.js";

describe("Pure-internal enterprise A2A agents", () => {
  it("detects AML structuring, round-tripping, and FATF jurisdiction risks", async () => {
    const csv = [
      "tx_id,account,counterparty,amount,country,timestamp",
      "TX1,ACC-1,VEND-A,9800,US,2026-12-01T09:00:00Z",
      "TX2,ACC-1,VEND-A,9600,US,2026-12-01T09:15:00Z",
      "TX3,VEND-A,ACC-1,9500,US,2026-12-01T09:30:00Z",
      "TX4,ACC-9,OFF-1,12500,IR,2026-12-01T10:00:00Z",
    ].join("\n");
    const res = await runFinancialComplianceScreener(csv);
    expect(res.data).toMatchObject({ risk: "HIGH", transactionCount: 4 });
    expect(res.text).toContain("Structuring");
    expect(res.text).toContain("Round-Tripping");
    expect(res.text).toContain("High-Risk Jurisdiction");
  });

  it("reconciles dual financial ledgers and spots mismatches & missing entries", async () => {
    const input = [
      "ref,amount",
      "INV-01,1000",
      "INV-02,2500",
      "INV-03,500",
      "---",
      "ref,amount",
      "INV-01,1000",
      "INV-02,2400",
      "INV-04,300",
    ].join("\n");
    const res = await runFinancialReconciliationAnalyst(input);
    expect(res.data).toMatchObject({
      mode: "reconciliation",
      status: "EXCEPTIONS_FOUND",
      matchedCount: 1,
      mismatchCount: 1,
      unmatchedCount: 2,
    });
    expect(res.text).toContain("INV-02");
    expect(res.text).toContain("INV-03");
    expect(res.text).toContain("INV-04");
  });

  it("classifies L4 PII/financial fields with Luhn & CN ID validation and redacts them", async () => {
    const res = await runPiiFinancialRedactor(
      "Customer Zhang (ID 11010519491231002X) paid via card 4532-0151-1283-0366, mobile 13800138000, email zhang@bank.internal.",
    );
    expect(res.data).toMatchObject({ classification: "L4", totalHits: 4 });
    expect(res.text).toContain("[REDACTED_CARD_0366]");
    expect(res.text).toContain("[REDACTED_CN_ID_002X]");
    expect(res.text).toContain("[REDACTED_PHONE]");
    expect(res.text).toContain("[REDACTED_EMAIL]");
    expect(res.text).not.toContain("4532-0151-1283-0366");
  });

  it("detects leaked credentials and masks them without echoing full values", async () => {
    const sample = [
      "AWS_KEY=AKIAIOSFODNN7EXAMPLE",
      "DATABASE_URL=postgres://admin:SuperSecret99!@db.internal:5432/prod",
      "API_SECRET=xK9mP2vQ8rL4nW7zB3cF6jH1tY5uD0aE",
    ].join("\n");
    const res = await runSecretLeakScanner(sample);
    expect(res.data).toMatchObject({ verdict: "CRITICAL", findingCount: 3 });
    expect(res.text).toContain("AWS Access Key ID");
    expect(res.text).toContain("Database URL with Embedded Password");
    expect(res.text).not.toContain("SuperSecret99!");
  });

  it("audits Kubernetes YAML, Dockerfile, and Terraform security baseline violations", async () => {
    const manifest = [
      "apiVersion: apps/v1",
      "kind: Deployment",
      "spec:",
      "  template:",
      "    spec:",
      "      hostNetwork: true",
      "      containers:",
      "        - name: app",
      "          image: corp/app:latest",
      "          securityContext:",
      "            privileged: true",
    ].join("\n");
    const res = await runK8sIacSecurityAuditor(manifest);
    expect(res.data).toMatchObject({ verdict: "FAIL" });
    expect(res.text).toContain("K8S-001");
    expect(res.text).toContain("K8S-002");
    expect(res.text).toContain("K8S-007");
  });

  it("lints OpenAPI contracts for missing security, error responses, and pagination", async () => {
    const spec = JSON.stringify({
      openapi: "3.0.3",
      servers: [{ url: "http://api.corp.internal" }],
      paths: {
        "/getUsers": {
          get: { responses: { "200": { description: "ok" } } },
        },
      },
    });
    const res = await runOpenApiContractLinter(spec);
    expect(res.data).toMatchObject({ operationCount: 1 });
    expect(res.text).toContain("API-SEC-01");
    expect(res.text).toContain("API-SEC-02");
    expect(res.text).toContain("API-PERF-01");
  });

  it("audits dependencies for offline CVEs, unpinned versions, and copyleft licenses", async () => {
    const sbom = JSON.stringify({
      components: [
        { name: "lodash", version: "4.17.15", licenses: [{ license: { id: "MIT" } }] },
        { name: "custom-gpl-lib", version: "1.0.0", licenses: [{ license: { id: "AGPL-3.0" } }] },
      ],
    });
    const res = await runDependencyLicenseAuditor(sbom);
    expect(res.data).toMatchObject({ gate: "BLOCK", cveCount: 1, licenseAlertCount: 1 });
    expect(res.text).toContain("CVE-2021-23337");
    expect(res.text).toContain("AGPL-3.0");
  });

  it("profiles CSV datasets and locates IQR/Z-score outliers", async () => {
    const csv = [
      "order_id,amount,latency_ms",
      "1,100,20",
      "2,105,22",
      "3,98,19",
      "4,102,21",
      "5,101,20",
      "6,99,21",
      "7,9500,480",
    ].join("\n");
    const res = await runDatasetProfiler(csv);
    expect(res.data).toMatchObject({ rowCount: 7, columnCount: 3 });
    expect(res.text).toContain("Row 7");
    expect(res.text).toContain("amount");
  });

  it("identifies SQL performance anti-patterns and blocking PostgreSQL DDL", async () => {
    const sql = [
      "CREATE INDEX idx_orders_user ON orders(user_id);",
      "ALTER TABLE orders ADD COLUMN tenant_id TEXT NOT NULL;",
      "SELECT * FROM orders WHERE LOWER(email) LIKE '%@bank.com';",
    ].join("\n");
    const res = await runSqlSchemaAnalyzer(sql);
    expect(res.data).toMatchObject({ risk: "MEDIUM" });
    expect(res.text).toContain("DDL-002");
    expect(res.text).toContain("DDL-003");
    expect(res.text).toContain("SQL-003");
  });

  it("clusters production log errors and summarizes root exceptions", async () => {
    const logs = [
      "2026-12-01T08:00:01Z INFO Payment gateway started",
      "2026-12-01T08:01:12Z ERROR TimeoutException upstream 10.0.1.5 req 550e8400-e29b-41d4-a716-446655440000 status=504",
      "2026-12-01T08:01:14Z ERROR TimeoutException upstream 10.0.1.9 req 550e8400-e29b-41d4-a716-446655440001 status=504",
      "2026-12-01T08:01:15Z ERROR TimeoutException upstream 10.0.1.7 req 550e8400-e29b-41d4-a716-446655440002 status=504",
    ].join("\n");
    const res = await runLogRcaAnalyzer(logs);
    expect(res.data).toMatchObject({
      severity: "HIGH",
      errorLines: 3,
      http5xx: 3,
      clusterCount: 1,
    });
    expect(res.text).toContain("TimeoutException");
    expect(res.text).toContain("[3x]");
  });
});
