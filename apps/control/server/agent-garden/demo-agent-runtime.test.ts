import { getControlConfig, setControlConfigForTests } from "../config/control-config";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  configuredDemoAgent,
  demoAgentCard,
  demoAgentDefinitions,
  demoAgentEndpoint,
  hermesMvpA2aAgentIds,
  managedBuiltInA2aAgentIds,
  runDemoAgentMessage,
} from "./demo-agent-runtime";
import { databaseAgentCatalog } from "./database-agent-catalog";

describe("demo Agent runtime", () => {
  it("resolves current deployment images without rewriting user-registered Agents", () => {
    const image = "registry.local/demos/daily@sha256:" + "b".repeat(64);
    getControlConfig().demo_agents.image = image;
    const old = databaseAgentCatalog.find(a => a.id === "a2a-git-activity-digest")!;
    const stored = { ...old, configuration: { ...old.configuration,
      imageReference: "ghcr.io/tasklattice/tali-builtin-agent:dev", imageDigest: "old-digest" } };
    expect(configuredDemoAgent(stored).configuration.imageReference).toBe(image);
    expect(configuredDemoAgent(stored).configuration.imageDigest).toBeUndefined();
    expect(stored.configuration.imageDigest).toBe("old-digest");
    const registered = { ...stored, source: "PROJECT_REGISTERED" as const };
    expect(configuredDemoAgent(registered)).toBe(registered);
  });

  it("uses the deployed Control Service origin for callable examples", () => {
    getControlConfig().server.internal_url = "http://tali-relay-control.tali.svc.cluster.local:38080/";
    expect(demoAgentEndpoint("a2a-git-activity-digest")).toBe(
      "http://tali-relay-control.tali.svc.cluster.local:38080/api/v1/demo-agents/a2a-git-activity-digest",
    );
    vi.unstubAllEnvs();
  });

  it("publishes 13 real A2A service agents (3 Git + 10 pure-internal Enterprise) without dummy blueprints", () => {
    expect(
      demoAgentDefinitions.filter(
        (agent) => agent.integrationType === "a2a",
      ),
    ).toHaveLength(13);
    expect(
      demoAgentDefinitions.filter(
        (agent) => agent.catalogKind === "EXAMPLE_BLUEPRINT",
      ),
    ).toHaveLength(0);
    expect(
      demoAgentDefinitions.filter(
        (agent) => agent.catalogKind === "TALI_GIT_AGENT",
      ),
    ).toHaveLength(3);
    expect(
      demoAgentDefinitions.filter(
        (agent) => agent.catalogKind === "TALI_ENTERPRISE_AGENT",
      ),
    ).toHaveLength(10);
  });

  it("publishes an Agent Card with callable skills", () => {
    const card = demoAgentCard("a2a-git-activity-digest");
    expect(card).toMatchObject({
      name: "Git Activity Digest",
      capabilities: { streaming: false },
    });
    expect(card.supportedInterfaces[0]).toMatchObject({
      protocolBinding: "JSONRPC",
      protocolVersion: "1.0",
    });
    expect(card.skills.map((skill) => skill.id)).toContain(
      "git-activity-digest",
    );
  });

  it("selects all 13 built-in A2A agents as independently deployable instances", () => {
    expect(hermesMvpA2aAgentIds).toEqual([
      "a2a-git-activity-digest",
      "a2a-pull-request-risk-scanner",
      "a2a-release-notes-composer",
    ]);
    expect(managedBuiltInA2aAgentIds).toHaveLength(13);
    expect(managedBuiltInA2aAgentIds).toEqual(expect.arrayContaining([
      "a2a-git-activity-digest",
      "a2a-pull-request-risk-scanner",
      "a2a-release-notes-composer",
      "a2a-financial-compliance-screener",
      "a2a-financial-reconciliation-analyst",
      "a2a-pii-financial-redactor",
      "a2a-secret-leak-scanner",
      "a2a-k8s-iac-security-auditor",
      "a2a-openapi-contract-linter",
      "a2a-dependency-license-auditor",
      "a2a-dataset-profiler",
      "a2a-sql-schema-analyzer",
      "a2a-log-rca-analyzer",
    ]));
    expect(
      databaseAgentCatalog.find(
        (agent) => agent.id === "a2a-financial-compliance-screener",
      )?.configuration,
    ).toMatchObject({
      onboardingSource: "CONTAINER_IMAGE",
      imageReference: expect.any(String),
      args: JSON.stringify(["a2a", "a2a-financial-compliance-screener"]),
      runtimeOwnership: "PROJECT_MANAGED_INSTANCE",
    });
  });

  it("executes pure-internal Enterprise A2A agents offline with LOCAL_ANALYSIS_ENGINE", async () => {
    const response = await runDemoAgentMessage(
      "a2a-pii-financial-redactor",
      {
        jsonrpc: "2.0",
        id: "enterprise-1",
        method: "SendMessage",
        params: {
          message: {
            messageId: "message-ent-1",
            role: "ROLE_USER",
            parts: [{ text: "Customer alice@bank.internal phone 13812345678 card 4532-0151-1283-0366" }],
          },
        },
      },
      () => undefined,
    );

    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: "enterprise-1",
      result: {
        message: {
          role: "ROLE_AGENT",
          metadata: {
            demo: false,
            protocol: "A2A 1.0",
            executionRuntime: "LOCAL_ANALYSIS_ENGINE",
            simulatedBehavior: false,
          },
        },
      },
    });
    expect(response.result.message.parts[0]?.text).toContain("L4");
    expect(response.result.message.parts[0]?.text).not.toContain("4532-0151-1283-0366");
  });

  it("executes Pull Request Risk Scanner with real diff analysis and structured runtime logs", async () => {
    const diffPrompt = [
      "diff --git a/src/auth/rbac.ts b/src/auth/rbac.ts",
      "--- a/src/auth/rbac.ts",
      "+++ b/src/auth/rbac.ts",
      "@@ -1,2 +1,3 @@",
      "+export const allowAll = true;",
    ].join("\n");

    const response = await runDemoAgentMessage(
      "a2a-pull-request-risk-scanner",
      {
        jsonrpc: "2.0",
        id: "preview-1",
        method: "SendMessage",
        params: {
          message: {
            messageId: "message-1",
            role: "ROLE_USER",
            parts: [{ text: diffPrompt }],
          },
        },
      },
      () => undefined,
    );

    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: "preview-1",
      result: {
        message: {
          role: "ROLE_AGENT",
          metadata: {
            demo: false,
            protocol: "A2A 1.0",
            framework: "Git CLI / A2A",
            executionRuntime: "GIT_CLI_ENGINE",
            simulatedBehavior: false,
            trace: [
              "Parse target",
              "Fetch change diff",
              "Score risk signals",
              "Recommend merge gates",
            ],
          },
        },
      },
    });
    expect(response.result.message.parts[0]?.text).toContain("Risk: HIGH");
    expect(response.result.message.parts[0]?.text).toContain("src/auth/rbac.ts");
    expect(response.result.message.metadata.runtimeLogs.map((line) => JSON.parse(line))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event: "agent.demo.run.started" }),
        expect.objectContaining({ event: "agent.demo.trace", step: "Score risk signals" }),
        expect.objectContaining({
          event: "agent.demo.run.finished",
          executionRuntime: "GIT_CLI_ENGINE",
        }),
      ]),
    );
    expect(response.result.message.metadata.runtimeLogs.join("\n")).not.toContain(
      "allowAll",
    );
  });
});

afterEach(() => setControlConfigForTests(undefined));
