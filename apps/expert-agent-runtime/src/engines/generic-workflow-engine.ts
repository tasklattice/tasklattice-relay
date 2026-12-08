import type { ExpertAgentVersionSnapshot } from "@tali/contracts";
import { z } from "zod";
import { LangGraphPlaybookRuntime } from "../langgraph-playbook-runtime.js";
import type { Playbook, PlaybookNode, PlaybookOperator, PlaybookOperatorResult } from "../playbook-contract.js";
import type {
  ExpertAgentCitation,
  ExpertAgentEngine,
  ExpertAgentExecutionOutcome,
  ExpertAgentExecutionResult,
} from "../runtime-types.js";

const SUPPORTED_GENERIC_WORKFLOW_ENGINE_TYPES = new Set([
  "",
  "GENERIC_WORKFLOW",
  "DELEGATED_WORKFLOW_DESIGN",
]);

interface GenericWorkflowState {
  input: string;
  normalizedInput: string;
  lastOutput: string;
  outcome: ExpertAgentExecutionOutcome;
  outputs: Record<string, unknown>;
  citations: ExpertAgentCitation[];
}

const reasonOutputSchema = z.object({
  outcome: z.string().min(1),
  text: z.string().default(""),
  data: z.record(z.string(), z.unknown()).optional(),
});

function resolveTransitionOutcome(
  playbook: Playbook,
  nodeId: string,
  preferred: readonly string[],
): string {
  const available = playbook.transitions
    .filter((t) => t.from === nodeId)
    .map((t) => t.outcome);
  for (const candidate of preferred) {
    if (available.includes(candidate)) return candidate;
  }
  return available[0] ?? "COMPLETED";
}

function interpolateTemplate(template: string, state: GenericWorkflowState): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, key: string) => {
    if (key === "input") return state.normalizedInput || state.input;
    if (key === "lastOutput") return state.lastOutput;
    const value = state.outputs[key];
    if (typeof value === "string") return value;
    if (value !== undefined) return JSON.stringify(value);
    return "";
  });
}

function defaultModelRoutingId(
  snapshot: ExpertAgentVersionSnapshot,
  node: PlaybookNode,
): string | null {
  const fromNode = node.configuration.modelRoutingId;
  if (typeof fromNode === "string" && fromNode.trim()) return fromNode.trim();
  const fromExecution = snapshot.execution.configuration.modelRoutingId;
  if (typeof fromExecution === "string" && fromExecution.trim()) return fromExecution.trim();
  const binding = snapshot.resources.find((r) => r.kind === "MODEL_ROUTING" && r.access === "INVOKE");
  return binding?.resourceId ?? null;
}

/**
 * General-purpose LangGraph Workflow engine for user-authored Playbook DAGs
 * in Agent Studio. Compiles arbitrary Studio nodes & transitions into a real
 * `@langchain/langgraph` StateGraph and executes bound Knowledge, MCP, and
 * LiteLLM model nodes deterministically.
 */
export class GenericWorkflowEngine implements ExpertAgentEngine {
  readonly mode = "WORKFLOW" as const;

  supports(snapshot: ExpertAgentVersionSnapshot): boolean {
    if (snapshot.execution.mode !== "WORKFLOW") return false;
    const engineType = snapshot.execution.configuration.engineType;
    return engineType === undefined
      || (typeof engineType === "string" && SUPPORTED_GENERIC_WORKFLOW_ENGINE_TYPES.has(engineType));
  }

  async execute({
    envelope,
    request,
    resources,
  }: Parameters<ExpertAgentEngine["execute"]>[0]): Promise<ExpertAgentExecutionResult> {
    const { snapshot } = envelope;
    if (snapshot.execution.mode !== "WORKFLOW") {
      throw new Error("GenericWorkflowEngine requires a WORKFLOW execution specification.");
    }
    const playbook = snapshot.execution;

    const handleNode: PlaybookOperator<GenericWorkflowState> = async ({
      node,
      state,
    }): Promise<PlaybookOperatorResult<GenericWorkflowState>> => {
        const outgoing = playbook.transitions
          .filter((t) => t.from === node.id)
          .map((t) => t.outcome);

        switch (node.type) {
          case "NORMALIZE_INPUT": {
            const normalized = state.input.trim().replace(/\s+/g, " ");
            return {
              outcome: resolveTransitionOutcome(playbook, node.id, ["NORMALIZED", "NEXT", "COMPLETED", "OK"]),
              state: {
                ...state,
                normalizedInput: normalized,
                outputs: { ...state.outputs, [node.id]: normalized },
              },
            };
          }

          case "KNOWLEDGE":
          case "RETRIEVE_EVIDENCE": {
            const configuredDb = typeof node.configuration.vectorDatabaseId === "string"
              ? node.configuration.vectorDatabaseId
              : snapshot.resources.find((r) => r.kind === "KNOWLEDGE_VECTOR_DATABASE")?.resourceId;
            if (!configuredDb) {
              return {
                outcome: resolveTransitionOutcome(playbook, node.id, ["EMPTY", "NO_EVIDENCE", "NEXT"]),
                state: { ...state, outputs: { ...state.outputs, [node.id]: [] } },
                attributes: { evidenceCount: 0 },
              };
            }
            const limit = typeof node.configuration.limit === "number" ? node.configuration.limit : 5;
            const hits = await resources.searchKnowledge({
              vectorDatabaseId: configuredDb,
              query: state.normalizedInput || state.input,
              limit,
            });
            const binding = snapshot.resources.find(
              (r) => r.kind === "KNOWLEDGE_VECTOR_DATABASE" && r.resourceId === configuredDb,
            );
            const newCitations: ExpertAgentCitation[] = hits.map((hit) => ({
              sourceId: configuredDb,
              title: hit.title,
              uri: hit.uri,
              excerpt: hit.text.slice(0, 320),
              revision: binding?.revision ?? null,
            }));
            const summaryText = hits.map((h) => `[${h.title}] ${h.text}`).join("\n");
            return {
              outcome: resolveTransitionOutcome(
                playbook,
                node.id,
                hits.length > 0 ? ["FOUND", "EVIDENCE_FOUND", "NEXT", "COMPLETED"] : ["EMPTY", "NO_EVIDENCE", "NEXT"],
              ),
              state: {
                ...state,
                lastOutput: summaryText || state.lastOutput,
                citations: [...state.citations, ...newCitations],
                outputs: { ...state.outputs, [node.id]: hits },
              },
              attributes: { evidenceCount: hits.length },
            };
          }

          case "TOOL": {
            const serverId = typeof node.configuration.serverId === "string"
              ? node.configuration.serverId
              : snapshot.resources.find((r) => r.kind === "MCP_SERVER")?.resourceId;
            const toolName = typeof node.configuration.toolName === "string"
              ? node.configuration.toolName
              : node.id;
            if (!serverId) {
              throw new Error(`TOOL node "${node.id}" has no bound MCP_SERVER.`);
            }
            const rawArgs = (node.configuration.arguments && typeof node.configuration.arguments === "object")
              ? (node.configuration.arguments as Record<string, unknown>)
              : { query: state.normalizedInput || state.input };
            const output = await resources.callMcpTool({
              serverId,
              toolName,
              arguments: rawArgs,
            });
            const textOutput = typeof output === "string" ? output : JSON.stringify(output);
            const binding = snapshot.resources.find(
              (r) => r.kind === "MCP_SERVER" && r.resourceId === serverId,
            );
            return {
              outcome: resolveTransitionOutcome(playbook, node.id, ["COMPLETED", "SUCCESS", "NEXT", "OK"]),
              state: {
                ...state,
                lastOutput: textOutput,
                citations: [
                  ...state.citations,
                  {
                    sourceId: serverId,
                    title: `${serverId}:${toolName}`,
                    uri: null,
                    excerpt: textOutput.slice(0, 320),
                    revision: binding?.revision ?? null,
                  },
                ],
                outputs: { ...state.outputs, [node.id]: output },
              },
            };
          }

          case "TRANSFORM":
          case "RENDER_TEMPLATE":
          case "RESPONSE": {
            const template = typeof node.configuration.template === "string"
              ? node.configuration.template
              : "{{lastOutput}}";
            const rendered = interpolateTemplate(template, state) || state.lastOutput || state.normalizedInput;
            return {
              outcome: resolveTransitionOutcome(playbook, node.id, ["COMPLETED", "RENDERED", "NEXT", "OK"]),
              state: {
                ...state,
                lastOutput: rendered,
                outputs: { ...state.outputs, [node.id]: rendered },
              },
            };
          }

          case "APPROVAL":
          case "ESCALATE": {
            const reason = typeof node.configuration.reason === "string"
              ? interpolateTemplate(node.configuration.reason, state)
              : `Workflow paused at ${node.id} for human review.`;
            return {
              outcome: resolveTransitionOutcome(playbook, node.id, ["ESCALATED", "PENDING_APPROVAL", "NEXT", "COMPLETED"]),
              state: {
                ...state,
                outcome: "ESCALATED",
                lastOutput: reason,
                outputs: { ...state.outputs, [node.id]: { escalated: true, reason } },
              },
              attributes: { approvalRequired: node.type === "APPROVAL" },
            };
          }

          case "END": {
            return {
              outcome: "END",
              state,
            };
          }

          case "REASON":
          case "CLASSIFY_INTENT":
          case "VERIFY":
          case "DECISION":
          case "DELEGATE":
          default: {
            const routingId = defaultModelRoutingId(snapshot, node);
            const allowedOutcomes = outgoing.length > 0 ? outgoing : ["COMPLETED"];
            if (!routingId) {
              return {
                outcome: allowedOutcomes[0]!,
                state: {
                  ...state,
                  outputs: { ...state.outputs, [node.id]: state.lastOutput || state.normalizedInput },
                },
              };
            }
            const instruction = typeof node.configuration.instruction === "string"
              ? node.configuration.instruction
              : `Execute workflow step "${node.id}" (${node.type}) for ${snapshot.product.name}.`;
            const responseJsonSchema: Record<string, unknown> = {
              type: "object",
              additionalProperties: false,
              required: ["outcome", "text"],
              properties: {
                outcome: { type: "string", enum: allowedOutcomes },
                text: { type: "string" },
                data: { type: "object" },
              },
            };
            const raw = await resources.completeModel({
              modelRoutingId: routingId,
              system: [
                `Agent: ${snapshot.product.name} — ${snapshot.product.purpose}`,
                instruction,
                `Allowed outcomes: ${allowedOutcomes.join(", ")}.`,
                `Return JSON matching the schema.`,
              ].join("\n\n"),
              user: JSON.stringify({
                input: state.normalizedInput || state.input,
                previousOutputs: state.outputs,
                citations: state.citations,
              }),
              responseJsonSchema,
              temperature: 0,
            });
            const parsed = reasonOutputSchema.safeParse(raw);
            const chosenOutcome = parsed.success && allowedOutcomes.includes(parsed.data.outcome)
              ? parsed.data.outcome
              : allowedOutcomes[0]!;
            const nextText = parsed.success
              ? (parsed.data.text || state.lastOutput)
              : (typeof raw === "string" ? raw : JSON.stringify(raw));
            return {
              outcome: chosenOutcome,
              state: {
                ...state,
                lastOutput: nextText,
                outputs: {
                  ...state.outputs,
                  [node.id]: parsed.success ? (parsed.data.data ?? parsed.data.text) : raw,
                },
              },
              attributes: { outcome: chosenOutcome },
            };
          }
        }
    };

    const nodeTypes: PlaybookNode["type"][] = [
      "NORMALIZE_INPUT",
      "KNOWLEDGE",
      "RETRIEVE_EVIDENCE",
      "TOOL",
      "TRANSFORM",
      "RENDER_TEMPLATE",
      "RESPONSE",
      "APPROVAL",
      "ESCALATE",
      "REASON",
      "CLASSIFY_INTENT",
      "VERIFY",
      "DECISION",
      "DELEGATE",
      "END",
    ];
    const operators: Partial<Record<PlaybookNode["type"], PlaybookOperator<GenericWorkflowState>>> =
      Object.fromEntries(nodeTypes.map((type) => [type, handleNode]));

    const langgraph = new LangGraphPlaybookRuntime<GenericWorkflowState>(operators);
    const runResult = await langgraph.execute({
      execution: playbook,
      initialState: {
        input: request.text,
        normalizedInput: request.text.trim(),
        lastOutput: "",
        outcome: "COMPLETED",
        outputs: {},
        citations: [],
      },
    });

    return {
      outcome: runResult.state.outcome,
      text: runResult.state.lastOutput || runResult.state.normalizedInput,
      data: {
        terminalNodeId: runResult.terminalNodeId,
        outputs: runResult.state.outputs,
        ...(runResult.state.citations.length > 0
          ? { grounding: { verified: true, citationCount: runResult.state.citations.length } }
          : {}),
      },
      citations: runResult.state.citations,
      trace: runResult.trace,
    };
  }
}
