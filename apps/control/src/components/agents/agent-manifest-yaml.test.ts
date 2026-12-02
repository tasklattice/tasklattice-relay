import { describe, expect, it } from "vitest";
import {
  parseAgentManifestYaml,
  serializeAgentManifestYaml,
} from "./agent-manifest-yaml";
import { BLANK_PERSONA_ID } from "./specializations";

describe("agent-manifest-yaml", () => {
  it("round-trips a full Agent manifest YAML with name lookup resolution", () => {
    const lookup = {
      accessPolicyNameById: new Map([["ap-1", "default-access"]]),
      accessPolicyIdByName: new Map([["default-access", "ap-1"]]),
      modelRoutingNameById: new Map([["mr-1", "prod-routing"]]),
      modelRoutingIdByName: new Map([["prod-routing", "mr-1"]]),
    };

    const yaml = serializeAgentManifestYaml(
      {
        name: "devops-engineer-hermes-swift-otter-a4f2",
        personaId: "devops-engineer",
        systemPrompt: "## Role & Context\nYou are a DevOps specialist.",
        agentPlatform: "hermes",
        servingMode: "interactive",
        memoryId: "",
        skillIds: ["incident-triage", "kubernetes-expert"],
        mcpServerIds: ["github"],
        vectorDatabaseIds: [],
        runtimePolicyId: "managed-runtime",
        accessPolicyIds: ["ap-1"],
        modelRoutingId: "mr-1",
        budget: {
          preset: "standard",
          windowBudgetUsd: 20,
          windowDuration: "5h",
          totalBudgetUsd: 150,
          rpmLimit: 120,
          tpmLimit: null,
          alertThresholdPercent: 80,
        },
      },
      lookup,
    );

    expect(yaml).toContain("apiVersion: tali.tasklattice.io/v1alpha1");
    expect(yaml).toContain("kind: Agent");
    expect(yaml).toContain("routing: prod-routing");
    expect(yaml).toContain("windowDuration: 5h");

    const parsed = parseAgentManifestYaml(yaml, lookup);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.patch.personaId).toBe("devops-engineer");
      expect(parsed.patch.agentPlatform).toBe("hermes");
      expect(parsed.patch.modelRoutingId).toBe("mr-1");
      expect(parsed.patch.accessPolicyIds).toEqual(["ap-1"]);
      expect(parsed.patch.budget?.windowBudgetUsd).toBe(20);
      expect(parsed.patch.budget?.totalBudgetUsd).toBe(150);
    }
  });

  it("handles blank Persona and rejects invalid harness platform", () => {
    const parsedBlank = parseAgentManifestYaml(`
apiVersion: tali.tasklattice.io/v1alpha1
kind: Agent
spec:
  persona: null
  harness:
    platform: codex
`);
    expect(parsedBlank.ok).toBe(true);
    if (parsedBlank.ok) {
      expect(parsedBlank.patch.personaId).toBe(BLANK_PERSONA_ID);
      expect(parsedBlank.patch.agentPlatform).toBe("codex");
    }

    const bad = parseAgentManifestYaml(`
kind: Agent
spec:
  harness:
    platform: unknown-bot
`);
    expect(bad.ok).toBe(false);
  });
});
