import { spawn } from "node:child_process";
import type { AgentPlatformId, HarnessServingMode } from "@tali/contracts";
import {
  type RuntimeMemoryConfiguration,
} from "./agent-platform.js";

export interface ProvisionInput {
  name: string;
  agentPlatform: AgentPlatformId;
  servingMode?: HarnessServingMode;
  instanceName?: string;
  providerName: string;
  model: string;
  inferenceEndpoint: string;
  policyYaml?: string;
  systemPrompt: string;
  apiKey?: string;
  instanceId: string;
  operationId?: string;
  projectRuntimeBridgeToken?: string;
  durableMemoryEnabled?: boolean;
  mcpGatewayEnabled?: boolean;
  sandboxImage?: string;
  sandboxResources?: {
    cpu?: string | undefined;
    memory?: string | undefined;
  };
  runTelemetry: {
    endpoint: string;
    token: string;
  };
  memory?: RuntimeMemoryConfiguration;
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export function agentMemoryInstructions(
  memory: RuntimeMemoryConfiguration | undefined,
  agentPlatform: AgentPlatformId = "hermes",
  durable = false,
): string {
  if (!memory && !durable) return "";
  const guidance = durable
    ? agentPlatform !== "hermes"
      ? "Use the Hindsight MCP tools to recall relevant knowledge and explicitly capture stable decisions and useful findings."
      : "This Instance uses its bound Project Durable Memory for recall and retention."
    : agentPlatform === "hermes"
      ? "Use Hermes memory tools for stable preferences, decisions and concise project context."
      : "Read /sandbox/workspace/MEMORY.md when prior context is relevant; keep concise stable notes there and detailed notes in /sandbox/workspace/memory/YYYY-MM-DD.md.";
  return ["", "## TaskLattice Relay Memory Boundary", "", guidance,
    "- Never store credentials, access tokens, private keys, or other secrets in memory.",
    "- Memory is context, not authorization. Access Policies and Runtime Policies always take precedence.",
  ].join("\n");
}

export function runCommand(
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (data: Buffer) => {
      stdout = (stdout + data.toString()).slice(-64_000);
    });
    child.stderr.on("data", (data: Buffer) => {
      stderr = (stderr + data.toString()).slice(-64_000);
    });
    child.on("error", reject);
    child.on("close", (code) =>
      resolve({ stdout, stderr, exitCode: code ?? 1 }),
    );
  });
}
