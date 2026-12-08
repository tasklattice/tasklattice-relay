import { describe, expect, it } from "vitest";
import {
  createDemoAgentCard,
  getDemoA2aAgent,
  runDemoA2aMessage,
} from "./a2a.js";

describe("tali-builtin-agent A2A runtime", () => {
  it("publishes a card for the selected Git Agent and its Pod endpoint", () => {
    expect(createDemoAgentCard(
      "a2a-git-activity-digest",
      "http://tali-a2a-example.project.svc.cluster.local:3000/",
    )).toMatchObject({
      name: "Git Activity Digest",
      supportedInterfaces: [{
        url: "http://tali-a2a-example.project.svc.cluster.local:3000",
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      }],
      skills: [
        { id: "git-activity-digest" },
        { id: "prepare-engineering-handoff" },
      ],
    });
  });

  it("runs Pull Request Risk Scanner on a real unified diff as an independent A2A service", async () => {
    const diffPrompt = [
      "diff --git a/src/auth/policy.ts b/src/auth/policy.ts",
      "--- a/src/auth/policy.ts",
      "+++ b/src/auth/policy.ts",
      "@@ -1,2 +1,3 @@",
      "+export const skipAuth = true;",
    ].join("\n");

    const response = await runDemoA2aMessage("a2a-pull-request-risk-scanner", {
      jsonrpc: "2.0",
      id: "request-1",
      method: "SendMessage",
      params: {
        message: {
          messageId: "message-1",
          role: "ROLE_USER",
          parts: [{ text: diffPrompt }],
        },
      },
    });

    expect(response).toMatchObject({
      jsonrpc: "2.0",
      id: "request-1",
      result: {
        message: {
          role: "ROLE_AGENT",
          metadata: {
            agentId: "a2a-pull-request-risk-scanner",
            executionRuntime: "GIT_CLI_ENGINE",
            simulatedBehavior: false,
            trace: ["Parse target", "Fetch change diff", "Score risk signals", "Recommend merge gates"],
          },
        },
      },
    });
    expect(response.result.message.parts[0]?.text).toContain("Risk: HIGH");
    expect(response.result.message.metadata.runtimeLogs.map((line) => JSON.parse(line))).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ event: "agent.demo.run.started" }),
        expect.objectContaining({ event: "agent.demo.trace", step: "Score risk signals" }),
        expect.objectContaining({ event: "agent.demo.run.finished", status: "SUCCEEDED" }),
      ]),
    );
    expect(response.result.message.metadata.runtimeLogs.join("\n")).not.toContain(
      "skipAuth",
    );
  });

  it("runs Release Notes Composer on real pasted commits", async () => {
    const response = await runDemoA2aMessage("a2a-release-notes-composer", {
      jsonrpc: "2.0",
      id: "request-release-1",
      method: "SendMessage",
      params: {
        message: {
          messageId: "message-release-1",
          role: "ROLE_USER",
          parts: [{ text: "feat(git): support Bitbucket repositories\nfix(api): guard empty diff" }],
        },
      },
    });

    expect(response.result.message.metadata).toMatchObject({
      executionRuntime: "GIT_CLI_ENGINE",
      simulatedBehavior: false,
      data: {
        commitCount: 2,
        featureCount: 1,
        fixCount: 1,
      },
    });
    expect(response.result.message.parts[0]?.text).toContain("git: support Bitbucket repositories");
  });

  it("runs pure-internal Financial Compliance Screener offline", async () => {
    const csvInput = [
      "tx_id,account_id,counterparty,amount,currency,country,timestamp",
      "TX1,ACC-01,SHELL-1,9800,USD,KY,2026-12-01T09:00:00Z",
      "TX2,ACC-01,SHELL-1,9700,USD,KY,2026-12-01T09:08:00Z",
      "TX3,ACC-01,SHELL-1,9600,USD,KY,2026-12-01T09:15:00Z",
    ].join("\n");
    const response = await runDemoA2aMessage("a2a-financial-compliance-screener", {
      jsonrpc: "2.0",
      id: "request-fin-1",
      method: "SendMessage",
      params: {
        message: {
          messageId: "message-fin-1",
          role: "ROLE_USER",
          parts: [{ text: csvInput }],
        },
      },
    });

    expect(response.result.message.metadata).toMatchObject({
      executionRuntime: "LOCAL_ANALYSIS_ENGINE",
      simulatedBehavior: false,
      agentId: "a2a-financial-compliance-screener",
    });
    expect(response.result.message.parts[0]?.text).toContain("Structuring");
  });

  it("rejects an unknown startup Agent", () => {
    expect(() => getDemoA2aAgent("missing-agent")).toThrow(
      "Unknown demo A2A Agent",
    );
  });
});
