import YAML from "yaml";
import {
  agentBudgetConfigurationSchema,
  agentPlatformIds,
  harnessServingModes,
  isAgentPlatformId,
  type AgentBudgetConfiguration,
  type AgentPlatformId,
  type HarnessServingMode,
} from "@tali/contracts";
import { BLANK_PERSONA_ID } from "./specializations";
import { DEFAULT_AGENT_BUDGET } from "./agent-budget-step";

export const AGENT_MANIFEST_API_VERSION = "tali.tasklattice.io/v1alpha1";
export const AGENT_MANIFEST_KIND = "Agent";

export interface AgentManifestDraft {
  name: string;
  personaId: string;
  systemPrompt: string;
  agentPlatform: AgentPlatformId;
  servingMode: HarnessServingMode;
  memoryId: string;
  skillIds: string[];
  mcpServerIds: string[];
  vectorDatabaseIds: string[];
  runtimePolicyId: string;
  accessPolicyIds: string[];
  modelRoutingId: string;
  budget: AgentBudgetConfiguration;
}

export interface AgentManifestLookup {
  accessPolicyNameById?: ReadonlyMap<string, string>;
  accessPolicyIdByName?: ReadonlyMap<string, string>;
  modelRoutingNameById?: ReadonlyMap<string, string>;
  modelRoutingIdByName?: ReadonlyMap<string, string>;
  memoryNameById?: ReadonlyMap<string, string>;
  memoryIdByName?: ReadonlyMap<string, string>;
}

/**
 * Serializes the current Agent creation wizard state into a clean,
 * Kubernetes-style declarative YAML manifest (`kind: Agent`).
 */
export function serializeAgentManifestYaml(
  draft: AgentManifestDraft,
  lookup?: AgentManifestLookup,
): string {
  const manifest = {
    apiVersion: AGENT_MANIFEST_API_VERSION,
    kind: AGENT_MANIFEST_KIND,
    metadata: {
      name: draft.name,
    },
    spec: {
      persona:
        draft.personaId && draft.personaId !== BLANK_PERSONA_ID
          ? draft.personaId
          : null,
      ...(draft.systemPrompt.trim()
        ? { systemPrompt: draft.systemPrompt.trim() }
        : {}),
      harness: {
        platform: draft.agentPlatform,
        servingMode: draft.servingMode,
        memory: draft.memoryId
          ? (lookup?.memoryNameById?.get(draft.memoryId) ?? draft.memoryId)
          : "native",
      },
      capabilities: {
        skills: draft.skillIds,
        mcpServers: draft.mcpServerIds,
        vectorDatabases: draft.vectorDatabaseIds,
      },
      security: {
        runtimePolicy: draft.runtimePolicyId,
        accessPolicies: draft.accessPolicyIds.map(
          (id) => lookup?.accessPolicyNameById?.get(id) ?? id,
        ),
      },
      model: {
        routing:
          lookup?.modelRoutingNameById?.get(draft.modelRoutingId) ??
          draft.modelRoutingId,
      },
      budget:
        draft.budget.preset === "inherit"
          ? { preset: "inherit" }
          : {
              preset: draft.budget.preset,
              ...(draft.budget.windowBudgetUsd
                ? {
                    windowBudgetUsd: draft.budget.windowBudgetUsd,
                    windowDuration: draft.budget.windowDuration ?? "5h",
                  }
                : {}),
              ...(draft.budget.totalBudgetUsd
                ? { totalBudgetUsd: draft.budget.totalBudgetUsd }
                : {}),
              ...(draft.budget.rpmLimit
                ? { rpmLimit: draft.budget.rpmLimit }
                : {}),
              ...(draft.budget.tpmLimit
                ? { tpmLimit: draft.budget.tpmLimit }
                : {}),
            },
    },
  };

  return YAML.stringify(manifest, {
    indent: 2,
    lineWidth: 100,
  });
}

export interface ParsedAgentManifestResult {
  ok: true;
  patch: Partial<AgentManifestDraft>;
}

export interface ParsedAgentManifestError {
  ok: false;
  error: string;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
}

/**
 * Parses a pasted `kind: Agent` YAML manifest into wizard state fields.
 * Resolves human-readable names (Model Routing, Access Policies, Memory)
 * back to Project IDs when lookup maps are provided.
 */
export function parseAgentManifestYaml(
  yamlText: string,
  lookup?: AgentManifestLookup,
): ParsedAgentManifestResult | ParsedAgentManifestError {
  const trimmed = yamlText.trim();
  if (!trimmed) {
    return { ok: false, error: "Paste a valid Agent YAML manifest first." };
  }

  let doc: unknown;
  try {
    doc = YAML.parse(trimmed);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid YAML syntax: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
    return { ok: false, error: "YAML root must be an object with a `spec` section." };
  }

  const record = doc as Record<string, unknown>;
  if (record.kind && record.kind !== AGENT_MANIFEST_KIND) {
    return {
      ok: false,
      error: `Unsupported kind "${String(record.kind)}". Expected "${AGENT_MANIFEST_KIND}".`,
    };
  }

  const spec =
    record.spec && typeof record.spec === "object" && !Array.isArray(record.spec)
      ? (record.spec as Record<string, unknown>)
      : record;

  const patch: Partial<AgentManifestDraft> = {};

  if ("persona" in spec) {
    if (spec.persona === null || spec.persona === "" || spec.persona === "blank") {
      patch.personaId = BLANK_PERSONA_ID;
    } else if (typeof spec.persona === "string") {
      patch.personaId = spec.persona.trim();
    }
  }

  if (typeof spec.systemPrompt === "string") {
    patch.systemPrompt = spec.systemPrompt;
  }

  if (spec.harness && typeof spec.harness === "object" && !Array.isArray(spec.harness)) {
    const harness = spec.harness as Record<string, unknown>;
    if (typeof harness.platform === "string") {
      const platform = harness.platform.trim();
      if (!isAgentPlatformId(platform)) {
        return {
          ok: false,
          error: `Unsupported harness.platform "${platform}". Expected one of: ${agentPlatformIds.join(", ")}.`,
        };
      }
      patch.agentPlatform = platform;
    }
    if (typeof harness.servingMode === "string") {
      const mode = harness.servingMode.trim();
      if (!(harnessServingModes as readonly string[]).includes(mode)) {
        return {
          ok: false,
          error: `Unsupported harness.servingMode "${mode}". Expected one of: ${harnessServingModes.join(", ")}.`,
        };
      }
      patch.servingMode = mode as HarnessServingMode;
    }
    if (typeof harness.memory === "string") {
      const mem = harness.memory.trim();
      if (mem === "native" || mem === "") {
        patch.memoryId = "__native__";
      } else {
        patch.memoryId = lookup?.memoryIdByName?.get(mem) ?? mem;
      }
    }
  }

  if (
    spec.capabilities &&
    typeof spec.capabilities === "object" &&
    !Array.isArray(spec.capabilities)
  ) {
    const caps = spec.capabilities as Record<string, unknown>;
    const skills = asStringArray(caps.skills);
    if (skills) patch.skillIds = skills;
    const mcps = asStringArray(caps.mcpServers);
    if (mcps) patch.mcpServerIds = mcps;
    const vdbs = asStringArray(caps.vectorDatabases);
    if (vdbs) patch.vectorDatabaseIds = vdbs;
  }

  if (spec.security && typeof spec.security === "object" && !Array.isArray(spec.security)) {
    const security = spec.security as Record<string, unknown>;
    if (typeof security.runtimePolicy === "string" && security.runtimePolicy.trim()) {
      patch.runtimePolicyId = security.runtimePolicy.trim();
    }
    const accessPolicies = asStringArray(security.accessPolicies);
    if (accessPolicies) {
      patch.accessPolicyIds = accessPolicies.map(
        (item) => lookup?.accessPolicyIdByName?.get(item) ?? item,
      );
    }
  }

  if (spec.model && typeof spec.model === "object" && !Array.isArray(spec.model)) {
    const model = spec.model as Record<string, unknown>;
    if (typeof model.routing === "string" && model.routing.trim()) {
      const routingRef = model.routing.trim();
      patch.modelRoutingId = lookup?.modelRoutingIdByName?.get(routingRef) ?? routingRef;
    }
  }

  if (spec.budget && typeof spec.budget === "object" && !Array.isArray(spec.budget)) {
    const parsedBudget = agentBudgetConfigurationSchema.safeParse({
      ...DEFAULT_AGENT_BUDGET,
      ...(spec.budget as Record<string, unknown>),
    });
    if (!parsedBudget.success) {
      return {
        ok: false,
        error: `Invalid budget configuration: ${parsedBudget.error.issues[0]?.message ?? "check budget fields."}`,
      };
    }
    patch.budget = parsedBudget.data;
  }

  return { ok: true, patch };
}
