import { K8S_DNS_LABEL_MAX_LENGTH, K8S_DNS_LABEL_PATTERN } from "@tali/contracts";
import { describe, expect, it } from "vitest";
import { blueprintInstanceName, buildAgentName, generateAgentNameSuffix } from "./agent-name-generator";
import { createInstanceDraftStorageKey } from "./create-instance-draft";
import { BLANK_PERSONA_ID } from "./specializations";

describe("agent-name-generator", () => {
  it("inherits the inspector card name and isolates it from blank Codex drafts", () => {
    const card = "sre-k8s-readonly-codex";
    expect(blueprintInstanceName(card)).toBe(card);
    expect(blueprintInstanceName(card, "1234")).toBe(card + "-1234");
    expect(createInstanceDraftStorageKey("project", "codex", BLANK_PERSONA_ID, card))
      .not.toEqual(createInstanceDraftStorageKey("project", "codex", BLANK_PERSONA_ID));
  });
  it("formats <persona>-<harness>-<adjective>-<animal>-<hash>", () => {
    const name = buildAgentName("hermes", "devops-engineer", {
      adjective: "swift",
      animal: "otter",
      hash: "a4f2",
    });
    expect(name).toBe("devops-engineer-hermes-swift-otter-a4f2");
    expect(name).toMatch(K8S_DNS_LABEL_PATTERN);
    expect(name.length).toBeLessThanOrEqual(K8S_DNS_LABEL_MAX_LENGTH);
  });

  it("uses blank when no Persona is selected", () => {
    const name = buildAgentName("codex", BLANK_PERSONA_ID, {
      adjective: "calm",
      animal: "fox",
      hash: "9c3d",
    });
    expect(name).toBe("blank-codex-calm-fox-9c3d");
    expect(name).toMatch(K8S_DNS_LABEL_PATTERN);
  });

  it("prefers Persona display name over opaque Persona ID and falls back to ID for non-ASCII names", () => {
    const suffix = { adjective: "swift", animal: "otter", hash: "a4f2" };
    expect(buildAgentName("hermes", "persona-uuid-1234", suffix, "Security Auditor")).toBe(
      "security-auditor-hermes-swift-otter-a4f2",
    );
    expect(buildAgentName("hermes", "devops-engineer", suffix, "运维专家")).toBe(
      "devops-engineer-hermes-swift-otter-a4f2",
    );
  });

  it("normalizes uppercase/special chars and stays within Kubernetes 63-char RFC 1123 limit without truncating suffix", () => {
    const suffix = generateAgentNameSuffix();
    const name = buildAgentName(
      "openclaw",
      "Enterprise Data_Platform / Governance Specialist v2!!!",
      suffix,
    );
    expect(name.length).toBeLessThanOrEqual(K8S_DNS_LABEL_MAX_LENGTH);
    expect(name).toMatch(K8S_DNS_LABEL_PATTERN);
    expect(name).toContain(`-openclaw-${suffix.adjective}-${suffix.animal}-${suffix.hash}`);
  });
});
