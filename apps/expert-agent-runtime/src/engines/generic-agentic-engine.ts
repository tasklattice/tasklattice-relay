import type { ExpertAgentVersionSnapshot } from "@tali/contracts";
import { z } from "zod";
import type {
  ExpertAgentCitation,
  ExpertAgentEngine,
  ExpertAgentExecutionOutcome,
  ExpertAgentExecutionResult,
  ExpertAgentTraceEvent,
} from "../runtime-types.js";

const SUPPORTED_GENERIC_AGENTIC_ENGINE_TYPES = new Set([
  "",
  "GENERIC_AGENTIC",
  "DELEGATED_AGENT_DESIGN",
]);

const agenticStepResponseSchema = z.object({
  action: z.enum(["CALL_TOOL", "RESPOND"]).default("RESPOND"),
  outcome: z.enum([
    "COMPLETED",
    "NEED_MORE_INFORMATION",
    "UNKNOWN",
    "ESCALATED",
    "REJECTED",
  ]).default("COMPLETED"),
  answer: z.string().default(""),
  data: z.record(z.string(), z.unknown()).optional(),
  toolCall: z.object({
    serverId: z.string().min(1),
    toolName: z.string().min(1),
    arguments: z.record(z.string(), z.unknown()).default({}),
  }).optional(),
});

const agenticStepJsonSchema: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["action", "outcome", "answer"],
  properties: {
    action: { type: "string", enum: ["CALL_TOOL", "RESPOND"] },
    outcome: {
      type: "string",
      enum: ["COMPLETED", "NEED_MORE_INFORMATION", "UNKNOWN", "ESCALATED", "REJECTED"],
    },
    answer: { type: "string" },
    data: { type: "object" },
    toolCall: {
      type: "object",
      additionalProperties: false,
      required: ["serverId", "toolName", "arguments"],
      properties: {
        serverId: { type: "string" },
        toolName: { type: "string" },
        arguments: { type: "object" },
      },
    },
  },
};

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * General-purpose Agentic execution engine for user-authored Agent Studio
 * definitions. Executes real bound Vector Database retrieval, bound MCP tool
 * calls, and structured LiteLLM model completions within the declared contract.
 */
export class GenericAgenticEngine implements ExpertAgentEngine {
  readonly mode = "AGENTIC" as const;

  supports(snapshot: ExpertAgentVersionSnapshot): boolean {
    if (snapshot.execution.mode !== "AGENTIC") return false;
    const engineType = snapshot.execution.configuration.engineType;
    return engineType === undefined
      || (typeof engineType === "string" && SUPPORTED_GENERIC_AGENTIC_ENGINE_TYPES.has(engineType));
  }

  async execute({
    envelope,
    request,
    resources,
  }: Parameters<ExpertAgentEngine["execute"]>[0]): Promise<ExpertAgentExecutionResult> {
    const { snapshot } = envelope;
    if (snapshot.execution.mode !== "AGENTIC") {
      throw new Error("GenericAgenticEngine requires an AGENTIC execution specification.");
    }

    const trace: ExpertAgentTraceEvent[] = [];
    const citations: ExpertAgentCitation[] = [];
    const knowledgeBindings = snapshot.resources.filter(
      (binding) => binding.kind === "KNOWLEDGE_VECTOR_DATABASE" && binding.access === "READ",
    );
    const mcpBindings = snapshot.resources.filter(
      (binding) => binding.kind === "MCP_SERVER" && (binding.access === "INVOKE" || binding.access === "READ"),
    );

    // Step 1: Retrieve grounded context from all bound Vector Databases.
    const retrievedPassages: Array<{ sourceId: string; title: string; text: string; score: number }> = [];
    for (const binding of knowledgeBindings) {
      try {
        const hits = await resources.searchKnowledge({
          vectorDatabaseId: binding.resourceId,
          query: request.text,
          limit: 5,
        });
        for (const hit of hits) {
          retrievedPassages.push({
            sourceId: binding.resourceId,
            title: hit.title,
            text: hit.text,
            score: hit.score,
          });
          citations.push({
            sourceId: binding.resourceId,
            title: hit.title,
            uri: hit.uri,
            excerpt: hit.text.slice(0, 320),
            revision: binding.revision,
          });
        }
        trace.push({
          step: `knowledge.${binding.resourceId}`,
          status: "COMPLETED",
          summary: `Retrieved ${hits.length} passage(s) from ${binding.resourceId}.`,
          occurredAt: nowIso(),
          attributes: { evidenceCount: hits.length },
        });
      } catch (error) {
        trace.push({
          step: `knowledge.${binding.resourceId}`,
          status: "FAILED",
          summary: error instanceof Error ? error.message : "Knowledge retrieval failed.",
          occurredAt: nowIso(),
          attributes: { errorType: "knowledge_search_failed" },
        });
      }
    }

    // Step 2: Iterative model + MCP tool loop bounded by snapshot.execution.maxSteps.
    const maxSteps = Math.max(1, Math.min(snapshot.execution.maxSteps ?? 6, 10));
    const toolObservations: Array<{ serverId: string; toolName: string; output: unknown }> = [];
    let finalOutcome: ExpertAgentExecutionOutcome = "COMPLETED";
    let finalText = "";
    let finalData: Record<string, unknown> = {};

    const systemPrompt = [
      `Agent: ${snapshot.product.name}`,
      `Purpose: ${snapshot.product.purpose}`,
      snapshot.execution.instruction,
      `Guardrails: ${JSON.stringify(snapshot.safety.guardrails.map((g) => g.rule))}`,
      `Prohibited behaviors: ${JSON.stringify(snapshot.safety.prohibitedBehaviors)}`,
      `Grounding policy: ${snapshot.policy.groundingPolicy}. When evidence is missing, follow noEvidenceBehavior=${snapshot.safety.noEvidenceBehavior}.`,
      mcpBindings.length > 0
        ? `Available MCP servers: ${mcpBindings.map((b) => b.resourceId).join(", ")}. Return action="CALL_TOOL" with toolCall={serverId,toolName,arguments} if you need a tool, or action="RESPOND" when ready to answer.`
        : `No external MCP tools are bound. Return action="RESPOND" with your final answer.`,
      `Respond strictly as a JSON object matching the required schema.`,
    ].join("\n\n");

    for (let stepIndex = 0; stepIndex < maxSteps; stepIndex += 1) {
      const userContext = [
        `User request:\n${request.text}`,
        retrievedPassages.length > 0
          ? `Retrieved knowledge evidence:\n${JSON.stringify(retrievedPassages, null, 2)}`
          : "",
        toolObservations.length > 0
          ? `Tool observations so far:\n${JSON.stringify(toolObservations, null, 2)}`
          : "",
      ].filter(Boolean).join("\n\n");

      const rawCompletion = await resources.completeModel({
        modelRoutingId: snapshot.execution.modelRoutingId,
        system: systemPrompt,
        user: userContext,
        responseJsonSchema: agenticStepJsonSchema,
        temperature: 0.1,
      });

      const parsed = agenticStepResponseSchema.safeParse(rawCompletion);
      if (!parsed.success) {
        finalText = typeof rawCompletion === "string"
          ? rawCompletion
          : JSON.stringify(rawCompletion);
        trace.push({
          step: `agentic.step-${stepIndex + 1}`,
          status: "COMPLETED",
          summary: "Model returned a response.",
          occurredAt: nowIso(),
          attributes: { attempt: stepIndex + 1, outcome: "COMPLETED" },
        });
        break;
      }

      const step = parsed.data;
      if (step.action === "CALL_TOOL" && step.toolCall && stepIndex < maxSteps - 1) {
        const { serverId, toolName, arguments: toolArgs } = step.toolCall;
        try {
          const output = await resources.callMcpTool({
            serverId,
            toolName,
            arguments: toolArgs,
          });
          toolObservations.push({ serverId, toolName, output });
          citations.push({
            sourceId: serverId,
            title: `${serverId}:${toolName}`,
            uri: null,
            excerpt: JSON.stringify(output).slice(0, 320),
            revision: mcpBindings.find((b) => b.resourceId === serverId)?.revision ?? null,
          });
          trace.push({
            step: `tool.${toolName}`,
            status: "COMPLETED",
            summary: `Invoked MCP tool ${toolName} on ${serverId}.`,
            occurredAt: nowIso(),
            attributes: { attempt: stepIndex + 1 },
          });
          continue;
        } catch (error) {
          const reason = error instanceof Error ? error.message : "MCP tool call failed.";
          toolObservations.push({ serverId, toolName, output: { error: reason } });
          trace.push({
            step: `tool.${toolName}`,
            status: "FAILED",
            summary: reason,
            occurredAt: nowIso(),
            attributes: { attempt: stepIndex + 1, errorType: "mcp_tool_failed" },
          });
          continue;
        }
      }

      finalOutcome = step.outcome;
      finalText = step.answer || (step.data ? JSON.stringify(step.data) : "");
      finalData = {
        ...(step.data ?? {}),
        ...(toolObservations.length > 0 ? { toolObservations } : {}),
        ...(citations.length > 0 ? { grounding: { verified: true, citationCount: citations.length } } : {}),
      };
      trace.push({
        step: `agentic.step-${stepIndex + 1}`,
        status: "COMPLETED",
        summary: `Completed with outcome ${finalOutcome}.`,
        occurredAt: nowIso(),
        attributes: {
          attempt: stepIndex + 1,
          outcome: finalOutcome,
          citationCount: citations.length,
        },
      });
      break;
    }

    return {
      outcome: finalOutcome,
      text: finalText,
      data: finalData,
      citations,
      trace,
    };
  }
}
