import type { ExpertAgentVersionSnapshot } from "@tali/contracts";
import { describe, expect, it, vi } from "vitest";
import { ExpertAgentRuntime } from "../expert-agent-runtime.js";
import { createTestRuntimeEnvelope } from "../test-runtime-envelope.js";
import { ControlledOffboardingEngine } from "./controlled-offboarding-engine.js";
import { DeterministicCustomerSupportEngine } from "./deterministic-customer-support-engine.js";
import { GenericAgenticEngine } from "./generic-agentic-engine.js";
import { GenericWorkflowEngine } from "./generic-workflow-engine.js";
import { GitHubWeeklyCommitEngine } from "./github-weekly-commit-engine.js";
import { WorkTextEngine } from "./work-text-engine.js";

function baseSnapshot(
  execution: ExpertAgentVersionSnapshot["execution"],
  resources: ExpertAgentVersionSnapshot["resources"],
): ExpertAgentVersionSnapshot {
  return {
    schemaVersion: "agent-version/v1",
    agentId: "00000000-0000-4000-8000-000000000010",
    product: {
      name: "Custom Ops Agent",
      purpose: "Inspect cluster status and answer questions with grounded evidence.",
      targetUsers: ["Operators"],
      capabilities: ["Search docs", "Run read-only MCP diagnostics"],
      outOfScope: ["Mutate production state"],
      inputContract: { type: "object" },
      outputContract: { type: "object" },
    },
    policy: {
      preset: "FLEXIBLE",
      groundingPolicy: "REQUIRED",
      outputMode: "STRUCTURED",
      actionPolicy: "ALLOWLIST",
    },
    safety: {
      guardrails: [
        {
          id: "cite-evidence",
          category: "GROUNDING",
          rule: "Cite retrieved sources.",
          violationBehavior: "UNKNOWN",
          required: true,
        },
      ],
      prohibitedBehaviors: ["Fabricate facts"],
      noEvidenceBehavior: "UNKNOWN",
      allowGeneralModelFallback: false,
    },
    resources,
    delegations: [],
    execution,
    acceptance: {
      cases: [
        {
          id: "smoke-case",
          title: "Smoke test",
          kind: "HAPPY_PATH",
          given: "Cluster is reachable",
          when: "Check status",
          then: ["Returns a grounded answer"],
          assertions: [{ type: "STATUS", expected: "ANSWER" }],
          required: true,
        },
      ],
      suites: [
        {
          id: "release",
          name: "Release",
          description: "Release gate",
          required: true,
          caseIds: ["smoke-case"],
        },
      ],
    },
  };
}

function makeEnvelope(snapshot: ExpertAgentVersionSnapshot) {
  return createTestRuntimeEnvelope(snapshot, "00000000-0000-4000-8000-000000000011", 1);
}

const allEngines = () => [
  new GitHubWeeklyCommitEngine(),
  new WorkTextEngine(),
  new GenericAgenticEngine(),
  new DeterministicCustomerSupportEngine(),
  new ControlledOffboardingEngine(),
  new GenericWorkflowEngine(),
];

describe("GenericAgenticEngine", () => {
  it("retrieves bound knowledge, invokes MCP tools, and produces a grounded answer", async () => {
    const snapshot = baseSnapshot(
      {
        mode: "AGENTIC",
        engine: { framework: "tali-agentic", version: "1.0.0" },
        modelRoutingId: "routing-chat",
        instruction: "Use bound knowledge and MCP tools to answer accurately.",
        configuration: {},
        maxSteps: 4,
        timeoutMs: 30_000,
      },
      [
        { kind: "MODEL_ROUTING", resourceId: "routing-chat", revision: "1", access: "INVOKE", required: true },
        { kind: "KNOWLEDGE_VECTOR_DATABASE", resourceId: "kb-ops", revision: "1", access: "READ", required: true },
        { kind: "MCP_SERVER", resourceId: "mcp-k8s", revision: "1", access: "INVOKE", required: true },
      ],
    );

    const callMcpTool = vi.fn(async () => ({ healthyPods: 4 }));
    const searchKnowledge = vi.fn(async () => [
      { id: "doc-1", title: "Runbook", text: "Check pod readiness first.", uri: null, score: 0.95, metadata: {} },
    ]);
    const completeModel = vi.fn()
      .mockResolvedValueOnce({
        action: "CALL_TOOL",
        outcome: "COMPLETED",
        answer: "",
        toolCall: { serverId: "mcp-k8s", toolName: "get_pods", arguments: { ns: "tali" } },
      })
      .mockResolvedValueOnce({
        action: "RESPOND",
        outcome: "COMPLETED",
        answer: "4 pods are healthy per the runbook.",
        data: { healthyPods: 4 },
      });

    const runtime = new ExpertAgentRuntime({
      envelope: makeEnvelope(snapshot),
      engines: allEngines(),
      resources: { callMcpTool, searchKnowledge, completeModel },
    });

    const result = await runtime.execute({
      messageId: "m1",
      contextId: "c1",
      text: "Check cluster health",
      metadata: {},
    });

    expect(result.outcome).toBe("COMPLETED");
    expect(result.text).toBe("4 pods are healthy per the runbook.");
    expect(searchKnowledge).toHaveBeenCalledTimes(1);
    expect(callMcpTool).toHaveBeenCalledWith({
      serverId: "mcp-k8s",
      toolName: "get_pods",
      arguments: { ns: "tali" },
    });
    expect(result.citations).toHaveLength(2);
  });
});

describe("GenericWorkflowEngine", () => {
  it("compiles arbitrary Studio workflow DAGs onto LangGraph and executes nodes deterministically", async () => {
    const snapshot = baseSnapshot(
      {
        mode: "WORKFLOW",
        engine: { framework: "langgraph", version: "1.4.13" },
        entrypoint: "normalize",
        configuration: {},
        timeoutMs: 30_000,
        nodes: [
          { id: "normalize", type: "NORMALIZE_INPUT", configuration: {} },
          { id: "lookup", type: "KNOWLEDGE", configuration: { vectorDatabaseId: "kb-ops" } },
          { id: "summarize", type: "REASON", configuration: { instruction: "Summarize findings." } },
          { id: "reply", type: "RENDER_TEMPLATE", configuration: { template: "Summary: {{lastOutput}}" } },
          { id: "done", type: "END", configuration: {} },
        ],
        transitions: [
          { from: "normalize", outcome: "NEXT", to: "lookup" },
          { from: "lookup", outcome: "FOUND", to: "summarize" },
          { from: "summarize", outcome: "COMPLETED", to: "reply" },
          { from: "reply", outcome: "COMPLETED", to: "done" },
        ],
      },
      [
        { kind: "MODEL_ROUTING", resourceId: "routing-chat", revision: "1", access: "INVOKE", required: true },
        { kind: "KNOWLEDGE_VECTOR_DATABASE", resourceId: "kb-ops", revision: "1", access: "READ", required: true },
      ],
    );

    const runtime = new ExpertAgentRuntime({
      envelope: makeEnvelope(snapshot),
      engines: allEngines(),
      resources: {
        callMcpTool: vi.fn(async () => ({})),
        searchKnowledge: vi.fn(async () => [
          { id: "doc-1", title: "SLA", text: "99.9% uptime target.", uri: null, score: 0.9, metadata: {} },
        ]),
        completeModel: vi.fn(async () => ({
          outcome: "COMPLETED",
          text: "SLA target is 99.9%.",
        })),
      },
    });

    const result = await runtime.execute({
      messageId: "m2",
      contextId: "c2",
      text: "  What is our SLA?  ",
      metadata: {},
    });

    expect(result.outcome).toBe("COMPLETED");
    expect(result.text).toBe("Summary: SLA target is 99.9%.");
    expect(result.citations).toHaveLength(1);
    expect(result.data.terminalNodeId).toBe("done");
  });
});
