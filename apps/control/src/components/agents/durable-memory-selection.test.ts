import type { MemoryResourceView } from "@tali/contracts";
import { describe, expect, it } from "vitest";
import { createInstanceSchema, getAgentPlatformDefinition } from "@tali/contracts";
import {
  bindableDurableMemories,
  supportsDurableMemoryPlatform,
  supportsNativeMemoryPlatform,
  instanceMemoryInput,
  nativeMemorySelection,
} from "./durable-memory-selection";

function memory(
  id: string,
  status: MemoryResourceView["status"],
  activeBinding: MemoryResourceView["activeBinding"] = null,
): MemoryResourceView {
  return {
    id,
    displayName: id,
    status,
    lastActivityAt: null,
    createdAt: "2026-08-28T00:00:00.000Z",
    updatedAt: "2026-08-28T00:00:00.000Z",
    activeBinding,
    counts: { conversations: 0, facts: 0, experiences: 0, insights: 0 },
  };
}

describe("Durable Memory selection for Agent creation", () => {
  it("submits Codex through the existing Instance contract with honest tool capabilities", () => {
    const draft = {
      name: "codex-project", runtime: "openshell", agentPlatform: "codex",
      accessPolicyIds: ["11111111-1111-4111-8111-111111111111"],
      modelRoutingId: "coding-routing", systemPrompt: "Implement the requested project changes.",
      memory: { mode: "native", citations: "auto" },
    };
    expect(createInstanceSchema.parse(draft).agentPlatform).toBe("codex");
    expect(getAgentPlatformDefinition("codex").interactionSurface).toBe("terminal");
    expect(createInstanceSchema.safeParse({ ...draft, mcpServerIds: ["external-mcp"] }).success).toBe(false);
    expect(createInstanceSchema.safeParse({ ...draft, knowledgeSourceIds: ["project-vector-db"] }).success).toBe(false);
  });
  it.each(["hermes", "pi", "codex"] as const)(
    "creates %s with Native Memory independently of embedding readiness",
    (platform) => {
      for (const available of [false, true]) {
        expect(instanceMemoryInput(platform, available, nativeMemorySelection))
          .toEqual({ memory: { mode: "native", citations: "auto" } });
      }
      expect(instanceMemoryInput(platform, false, "old-memory-selection"))
        .toEqual({ memory: { mode: "native", citations: "auto" } });
    },
  );

  it("keeps explicitly selected Durable Memory separate from Native Memory", () => {
    expect(instanceMemoryInput("hermes", true, "memory-a"))
      .toEqual({ durableMemoryId: "memory-a" });
    expect(instanceMemoryInput("hermes", true, "")).toEqual({});
    expect(instanceMemoryInput("pi", true, "memory-a")).toEqual({ durableMemoryId: "memory-a" });
  });
  it("supports all three native Memory integrations", () => {
    expect(supportsDurableMemoryPlatform("hermes")).toBe(true);
    expect(supportsDurableMemoryPlatform("codex")).toBe(true);
    expect(supportsDurableMemoryPlatform("pi")).toBe(true);
  });

  it("uses Native text Memory as the fallback only for supported runtimes", () => {
    expect(supportsNativeMemoryPlatform("hermes")).toBe(true);
    expect(supportsNativeMemoryPlatform("codex")).toBe(true);
  });

  it("offers only ready or unbound Memories without an active binding", () => {
    const activeBinding = {
      id: "binding-1",
      instanceId: "agent-1",
      runtimeType: "hermes" as const,
      status: "active" as const,
      attachedAt: "2026-08-28T00:00:00.000Z",
      detachedAt: null,
    };
    expect(bindableDurableMemories([
      memory("ready-free", "ready"),
      memory("unbound-free", "unbound"),
      memory("ready-bound", "ready", activeBinding),
      memory("provisioning", "provisioning"),
      memory("degraded", "degraded"),
      memory("deleting", "deleting"),
    ]).map(({ id }) => id)).toEqual(["ready-free", "unbound-free"]);
  });
});
