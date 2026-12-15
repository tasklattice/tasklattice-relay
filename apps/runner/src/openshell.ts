import { getRunnerConfig } from "./runner-config.js";
import { createHmac, randomUUID } from "node:crypto";
import { kubernetesResourceName } from "@tali/contracts/resource-identity";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  getAgentPlatformDefinition,
  type AgentPlatformId,
  type HarnessServingMode,
  type ProvisioningStage,
  type SandboxAuditEvent,
} from "@tali/contracts";
import { parse, stringify } from "yaml";
import { endpointKindForPlatform, getAgentPlatformRuntime } from "./agent-platform.js";
import {
  agentMemoryInstructions,
  runCommand,
  type ProvisionInput,
} from "./nemoclaw.js";
import {
  logRunnerEvent,
  serializeRunnerError,
  type RunnerLogContext,
} from "./runner-log.js";

const nemoClawGatewayPort = getRunnerConfig().openshell.dashboardPort ?? "18789";
const hermesDashboardUpstreamPort =
  nemoClawGatewayPort === "18790" ? "18791" : "18790";
const nemoClawWebUiService = "webui";
const hermesWebUiSecretFile = "/tmp/tali-hermes-webui-secret";
const hermesWebUiTokenTtlSeconds = 5 * 60;
const kubernetesServiceDnsSuffix = "svc.cluster.local";
export function openShellKubernetesServiceCidrs(): string[] {
  return getRunnerConfig().openshell.kubernetesServiceCidrs;
}

export interface OpenShellSandbox {
  name: string;
  phase: string;
}

export interface OpenShellTarget {
  gatewayEndpoint: string;
  serviceBaseUrl: string;
  workspace: string;
}

export interface ProvisioningObserver {
  onLog?: (lines: string[]) => void;
  onStage?: (stage: ProvisioningStage, message: string) => void;
}

export const taliLiteLlmProviderProfileId = "tali-litellm";
export const taliRuntimeBridgeProviderProfileId = "tali-runtime-bridge";

function telemetryProviderEndpoint(value: string) {
  const endpoint = new URL(value);
  if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") {
    throw new Error("The Run telemetry endpoint must use HTTP or HTTPS.");
  }
  return {
    host: endpoint.hostname,
    port: Number(endpoint.port || (endpoint.protocol === "https:" ? 443 : 80)),
    protocol: "rest", access: "full", enforcement: "enforce",
    ...(endpoint.hostname.endsWith(`.${kubernetesServiceDnsSuffix}`)
      ? { allowed_ips: openShellKubernetesServiceCidrs() } : {}),
  };
}

export function taliLiteLlmProviderProfile(
  inferenceEndpoint: string,
  routingId = taliLiteLlmProviderProfileId,
  resourceVersion?: number,
  telemetryEndpoint?: string,
): string {
  const endpoint = new URL(inferenceEndpoint);
  if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:")
    throw new Error("The Instance inference endpoint must use HTTP or HTTPS.");
  const port = endpoint.port
    ? Number(endpoint.port)
    : endpoint.protocol === "https:"
      ? 443
      : 80;
  const isKubernetesService =
    endpoint.hostname === kubernetesServiceDnsSuffix ||
    endpoint.hostname.endsWith(`.${kubernetesServiceDnsSuffix}`);
  return stringify(
    {
      id: routingId,
      ...(resourceVersion !== undefined
        ? { resource_version: resourceVersion }
        : {}),
      display_name: "TaskLattice Relay LiteLLM",
      description:
        "TaskLattice Relay instance-scoped inference through the LiteLLM gateway",
      category: "inference",
      credentials: [
        {
          name: "api_key",
          description: "TaskLattice Relay Instance virtual key",
          env_vars: ["OPENAI_API_KEY"],
          required: true,
          auth_style: "bearer",
          header_name: "authorization",
          query_param: "",
        },
        {
          name: "anthropic_api_key",
          description: "TaskLattice Relay Instance virtual key for Anthropic Messages",
          env_vars: ["ANTHROPIC_API_KEY"],
          required: false,
          auth_style: "header",
          header_name: "x-api-key",
          query_param: "",
        },
        {
          name: "run_telemetry_token",
          description: "TaskLattice Relay Instance Run telemetry token",
          env_vars: ["TALI_RUN_TELEMETRY_TOKEN"],
          required: true,
          auth_style: "bearer",
          header_name: "authorization",
          query_param: "",
        },
      ],
      endpoints: [
        {
          host: endpoint.hostname,
          port,
          protocol: "rest",
          // Use the explicit full method set for this provider-composed
          // endpoint before enforcing the tunneled POST.
          // The virtual key remains model-scoped; full only affects methods
          // sent to this one exact LiteLLM host and port.
          access: "full",
          enforcement: "enforce",
          ...(isKubernetesService
            ? { allowed_ips: openShellKubernetesServiceCidrs() }
            : {}),
        },
        ...(telemetryEndpoint ? [telemetryProviderEndpoint(telemetryEndpoint)] : []),
      ],
      binaries: [
        "/usr/local/bin/node",
        "/usr/bin/node",
        "/usr/local/bin/openclaw",
        "/app/**",
        "/opt/fabric/lib/**/codex_cli_bin/**",
        "/opt/fabric/lib/**/claude_agent_sdk/_bundled/**",
        "/usr/local/bin/hermes",
        "/usr/local/bin/python",
        "/usr/local/bin/python3",
        "/usr/local/bin/python3.*",
        "/opt/fabric/bin/python",
        "/opt/fabric/**",
        "/opt/fabric-source/**",
        "/usr/bin/python3.*",
      ],
      inference_capable: true,
      discovery: { credentials: ["api_key", "anthropic_api_key", "run_telemetry_token"] },
    },
    { lineWidth: 0 },
  ).trimEnd() + "\n";
}

export function taliRuntimeBridgeProviderProfile(
  runtimeBridgeUrl: string,
  resourceVersion?: number,
): string {
  const endpoint = new URL(runtimeBridgeUrl);
  if (
    endpoint.protocol !== "http:"
    || !endpoint.hostname.endsWith(`.${kubernetesServiceDnsSuffix}`)
  ) {
    throw new Error(
      "The Project Runtime Bridge must use an in-cluster HTTP Service URL.",
    );
  }
  return stringify(
    {
      id: taliRuntimeBridgeProviderProfileId,
      ...(resourceVersion !== undefined
        ? { resource_version: resourceVersion }
        : {}),
      display_name: "TaskLattice Relay Runtime Bridge",
      description:
        "Instance-scoped Project orchestration, Vector Database, and durable Memory access",
      category: "other",
      credentials: [
        {
          name: "runtime_bridge_token",
          description: "TaskLattice Relay Instance Runtime Bridge token",
          env_vars: ["TALI_PROJECT_RUNTIME_BRIDGE_TOKEN"],
          required: true,
          auth_style: "bearer",
          header_name: "authorization",
          query_param: "",
        },
      ],
      endpoints: [
        {
          host: endpoint.hostname,
          port: endpoint.port ? Number(endpoint.port) : 80,
          protocol: "rest",
          access: "full",
          enforcement: "enforce",
          allowed_ips: openShellKubernetesServiceCidrs(),
        },
      ],
      binaries: [
        "/usr/local/bin/hermes",
        "/usr/local/bin/python",
        "/usr/local/bin/python3",
        "/usr/local/bin/python3.*",
        "/opt/fabric/bin/python",
        "/opt/fabric/**",
        "/opt/fabric-source/**",
        "/usr/bin/python3.*",
        "/usr/local/bin/node",
        "/usr/bin/node",
      ],
      inference_capable: false,
      discovery: { credentials: ["runtime_bridge_token"] },
    },
    { lineWidth: 0 },
  ).trimEnd() + "\n";
}

export function openShellBinary(): string {
  return getRunnerConfig().openshell.binary ?? "openshell";
}

export function openShellGatewayEndpoint(target?: OpenShellTarget): string {
  return target?.gatewayEndpoint ?? getRunnerConfig().openshell.gatewayEndpoint
    ?? "http://openshell.openshell.svc.cluster.local:8080";
}

export function openShellArguments(
  args: string[],
  target?: OpenShellTarget,
): string[] {
  return [
    "--gateway-endpoint",
    openShellGatewayEndpoint(target),
    "--workspace",
    openShellWorkspace(target),
    ...args,
  ];
}

export function openShellWorkspaceAdminArguments(
  args: string[],
  target?: OpenShellTarget,
): string[] {
  return [
    "--gateway-endpoint",
    openShellGatewayEndpoint(target),
    // Every OpenShell Gateway bootstraps this workspace. Workspace creation
    // must be issued from a scope that already exists on 0.1.10.
    "--workspace",
    "default",
    ...args,
  ];
}

export function openShellAuditArguments(
  name: string,
  target?: OpenShellTarget,
): string[] {
  return openShellArguments([
    "logs",
    name,
    "--source",
    "sandbox",
    "--since",
    "24h",
  ], target);
}

function auditTimestamp(value: string): string {
  const epochSeconds = Number(value);
  if (Number.isFinite(epochSeconds))
    return new Date(epochSeconds * 1_000).toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? new Date(0).toISOString()
    : parsed.toISOString();
}

export function parseOpenShellAuditLog(output: string): SandboxAuditEvent[] {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((raw, index) => {
      const match = raw.match(
        /^\[([^\]]+)\]\s+\[([^\]]+)\]\s+\[([^\]]+)\]\s+\[([^\]]+)\]\s+(\S+)\s+\[([^\]]+)\]\s+(.*)$/,
      );
      if (!match || match[3]?.trim() !== "OCSF") return [];
      const body = match[7] ?? "";
      const decision =
        (["ALLOWED", "DENIED", "BLOCKED", "APPROVED", "REJECTED"] as const).find(
          (value) => new RegExp(`\\b${value}\\b`).test(body),
        ) ?? "OBSERVED";
      const severity = match[6]?.trim().toUpperCase();
      const normalizedSeverity = (
        ["INFO", "LOW", "MED", "HIGH", "CRIT"] as const
      ).find((value) => value === severity) ?? "UNKNOWN";
      const source = match[2]?.trim();
      const timestamp = auditTimestamp(match[1] ?? "");
      const policy = body.match(/\[policy:([^\s\]]+)/)?.[1];
      return [
        {
          id: `${timestamp}-${index}`,
          timestamp,
          source:
            source === "gateway" || source === "sandbox" ? source : "unknown",
          category: match[5] ?? "OCSF",
          severity: normalizedSeverity,
          decision,
          summary: body,
          ...(policy && policy !== "-" ? { policy } : {}),
          raw,
        } satisfies SandboxAuditEvent,
      ];
    })
    .reverse();
}

export async function getOpenShellAuditEvents(
  name: string,
  target?: OpenShellTarget,
): Promise<SandboxAuditEvent[]> {
  const result = await runCommand(
    openShellBinary(),
    openShellAuditArguments(name, target),
  );
  if (result.exitCode !== 0)
    throw new Error(
      result.stderr.trim() || "Unable to read OpenShell sandbox audit logs.",
    );
  return parseOpenShellAuditLog(result.stdout);
}

export function inferenceProviderCreateCommand(
  input: ProvisionInput,
  target?: OpenShellTarget,
): {
  args: string[];
  env: NodeJS.ProcessEnv;
} {
  const apiKey = input.apiKey;
  return {
    args: openShellArguments([
      "provider",
      "create",
      "--name",
      openShellProviderName(input.name),
      "--type",
      taliLiteLlmProviderProfileId,
      "--global-profile",
      "--credential",
      "OPENAI_API_KEY",
      "--credential",
      "ANTHROPIC_API_KEY",
      "--credential",
      "TALI_RUN_TELEMETRY_TOKEN",
      "--config",
      `OPENAI_BASE_URL=${input.inferenceEndpoint}`,
    ], target),
    env: {
      ...process.env,
      ...(apiKey
        ? {
            OPENAI_API_KEY: apiKey,
            ANTHROPIC_API_KEY: apiKey,
            TALI_RUN_TELEMETRY_TOKEN: input.runTelemetry.token,
          }
        : {}),
    },
  };
}

export function runtimeBridgeProviderCreateCommand(
  input: ProvisionInput,
  runtimeBridgeUrl: string,
  target?: OpenShellTarget,
): {
  args: string[];
  env: NodeJS.ProcessEnv;
} {
  const runtimeBridgeToken = input.projectRuntimeBridgeToken;
  return {
    args: openShellArguments([
      "provider",
      "create",
      "--name",
      openShellRuntimeBridgeProviderName(input.name),
      "--type",
      taliRuntimeBridgeProviderProfileId,
      "--global-profile",
      "--credential",
      "TALI_PROJECT_RUNTIME_BRIDGE_TOKEN",
      "--config",
      `TALI_PROJECT_RUNTIME_BRIDGE_URL=${runtimeBridgeUrl}`,
    ], target),
    env: {
      ...process.env,
      ...(runtimeBridgeToken
        ? {
            TALI_PROJECT_RUNTIME_BRIDGE_TOKEN: runtimeBridgeToken,
          }
        : {}),
    },
  };
}

export function openShellLiteLlmProfileExportArguments(
  target?: OpenShellTarget,
): string[] {
  return openShellArguments([
    "provider",
    "profile",
    "export",
    "--global",
    taliLiteLlmProviderProfileId,
  ], target);
}

export function openShellLiteLlmProfileApplyArguments(
  profileFile: string,
  resourceVersion?: number,
  target?: OpenShellTarget,
): string[] {
  return openShellArguments(
    resourceVersion !== undefined
      ? [
          "provider",
          "profile",
          "update",
          "--global",
          taliLiteLlmProviderProfileId,
          "--file",
          profileFile,
        ]
      : [
          "provider",
          "profile",
          "import",
          "--global",
          "--file",
          profileFile,
    ],
    target,
  );
}

async function ensureLiteLlmProviderProfile(
  inferenceEndpoint: string,
  target?: OpenShellTarget,
  telemetryEndpoint?: string,
): Promise<void> {
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), "tali-openshell-profile-"),
  );
  const profileFile = join(temporaryDirectory, "tali-litellm.yaml");
  try {
    const existing = await runCommand(
      openShellBinary(),
      openShellLiteLlmProfileExportArguments(target),
    );
    let resourceVersion: number | undefined;
    const desiredProfile = parse(
      taliLiteLlmProviderProfile(inferenceEndpoint, taliLiteLlmProviderProfileId, undefined, telemetryEndpoint),
    ) as unknown;
    if (existing.exitCode === 0) {
      const exported = parse(existing.stdout) as unknown;
      if (!isRecord(exported) || !Number.isInteger(exported.resource_version))
        throw new Error(
          "OpenShell exported the TaskLattice Relay LiteLLM Provider profile without a resource version.",
        );
      resourceVersion = exported.resource_version as number;
      const currentProfile = { ...exported };
      delete currentProfile.resource_version;
      // OpenShell exports read-only resolution metadata with the profile.
      // Neither field belongs in an imported profile document.
      delete currentProfile.source;
      delete currentProfile.scope;
      if (isDeepStrictEqual(currentProfile, desiredProfile)) return;
    }
    await writeFile(
      profileFile,
      taliLiteLlmProviderProfile(
        inferenceEndpoint,
        taliLiteLlmProviderProfileId,
        resourceVersion,
        telemetryEndpoint,
      ),
      { mode: 0o600 },
    );
    if (existing.exitCode !== 0) {
      const linted = await runCommand(
        openShellBinary(),
        openShellArguments([
          "provider",
          "profile",
          "lint",
          "--file",
          profileFile,
        ], target),
      );
      if (linted.exitCode !== 0)
        throw new Error(
          linted.stderr.trim() ||
            "OpenShell rejected the TaskLattice Relay LiteLLM Provider profile.",
        );
    }
    let applied = await runCommand(
      openShellBinary(),
      openShellLiteLlmProfileApplyArguments(
        profileFile,
        resourceVersion,
        target,
      ),
    );
    if (applied.exitCode !== 0 && existing.exitCode !== 0) {
      // A concurrent Instance may have imported the shared profile after the
      // export probe. Re-enter once so its resource_version is preserved.
      await ensureLiteLlmProviderProfile(inferenceEndpoint, target, telemetryEndpoint);
      return;
    }
    if (applied.exitCode !== 0)
      throw new Error(
        applied.stderr.trim() ||
          "Unable to register the TaskLattice Relay LiteLLM Provider profile.",
      );
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

export function openShellRuntimeBridgeProfileExportArguments(
  target?: OpenShellTarget,
): string[] {
  return openShellArguments([
    "provider",
    "profile",
    "export",
    "--global",
    taliRuntimeBridgeProviderProfileId,
  ], target);
}

export function openShellRuntimeBridgeProfileApplyArguments(
  profileFile: string,
  resourceVersion?: number,
  target?: OpenShellTarget,
): string[] {
  return openShellArguments(
    resourceVersion !== undefined
      ? [
          "provider",
          "profile",
          "update",
          "--global",
          taliRuntimeBridgeProviderProfileId,
          "--file",
          profileFile,
        ]
      : [
          "provider",
          "profile",
          "import",
          "--global",
          "--file",
          profileFile,
        ],
    target,
  );
}

async function ensureRuntimeBridgeProviderProfile(
  runtimeBridgeUrl: string,
  target?: OpenShellTarget,
): Promise<void> {
  const temporaryDirectory = await mkdtemp(
    join(tmpdir(), "tali-runtime-bridge-profile-"),
  );
  const profileFile = join(temporaryDirectory, "tali-runtime-bridge.yaml");
  try {
    const existing = await runCommand(
      openShellBinary(),
      openShellRuntimeBridgeProfileExportArguments(target),
    );
    let resourceVersion: number | undefined;
    const desiredProfile = parse(
      taliRuntimeBridgeProviderProfile(runtimeBridgeUrl),
    ) as unknown;
    if (existing.exitCode === 0) {
      const exported = parse(existing.stdout) as unknown;
      if (!isRecord(exported) || !Number.isInteger(exported.resource_version))
        throw new Error(
          "OpenShell exported the Runtime Bridge Provider profile without a resource version.",
        );
      resourceVersion = exported.resource_version as number;
      const currentProfile = { ...exported };
      delete currentProfile.resource_version;
      delete currentProfile.source;
      delete currentProfile.scope;
      if (isDeepStrictEqual(currentProfile, desiredProfile)) return;
    }
    await writeFile(
      profileFile,
      taliRuntimeBridgeProviderProfile(runtimeBridgeUrl, resourceVersion),
      { mode: 0o600 },
    );
    if (existing.exitCode !== 0) {
      const linted = await runCommand(
        openShellBinary(),
        openShellArguments([
          "provider",
          "profile",
          "lint",
          "--file",
          profileFile,
        ], target),
      );
      if (linted.exitCode !== 0)
        throw new Error(
          linted.stderr.trim()
            || "OpenShell rejected the Runtime Bridge Provider profile.",
        );
    }
    const applied = await runCommand(
      openShellBinary(),
      openShellRuntimeBridgeProfileApplyArguments(
        profileFile,
        resourceVersion,
        target,
      ),
    );
    if (applied.exitCode !== 0 && existing.exitCode !== 0) {
      await ensureRuntimeBridgeProviderProfile(runtimeBridgeUrl, target);
      return;
    }
    if (applied.exitCode !== 0)
      throw new Error(
        applied.stderr.trim()
          || "Unable to register the Runtime Bridge Provider profile.",
      );
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

export function openShellProviderName(sandboxName: string): string {
  return kubernetesResourceName("credential", JSON.stringify([sandboxName, "inference"]));
}

export function openShellRuntimeBridgeProviderName(sandboxName: string): string {
  return kubernetesResourceName("credential", JSON.stringify([sandboxName, "runtime-bridge"]));
}

export function isOpenShellProviderAttachedError(output: string): boolean {
  const normalized = output.toLowerCase();
  return normalized.includes("provider")
    && normalized.includes("attached to")
    && normalized.includes("sandbox");
}

export function isOpenShellWorkspaceNotFoundError(output: string): boolean {
  const normalized = output.toLowerCase();
  return normalized.includes("workspace '") && normalized.includes("not found");
}

export function isOpenShellNotFoundError(output: string): boolean {
  if (isOpenShellWorkspaceNotFoundError(output)) return true;
  return /\b(not[\s_-]?found|does not exist|no such|unknown (?:sandbox|provider|service|endpoint))\b/i.test(
    output,
  );
}

function openShellDeletionTiming(): { pollMs: number; timeoutMs: number } {
  return {
    pollMs: Math.max(
      100,
      Number(getRunnerConfig().openshell.deletePollIntervalMs) || 500,
    ),
    timeoutMs: Math.max(
      1_000,
      Number(getRunnerConfig().openshell.deleteTimeoutMs) || 60_000,
    ),
  };
}

function waitForDeletionPoll(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

async function waitForOpenShellGateway(
  target: OpenShellTarget | undefined,
  observer?: ProvisioningObserver,
): Promise<void> {
  const timeoutMs = Number(
    getRunnerConfig().openshell.gatewayReadyTimeoutMs ?? "180000",
  );
  const deadline = Date.now() + timeoutMs;
  let lastError = "Gateway is not ready.";
  observer?.onLog?.([
    `Waiting for Project OpenShell Gateway ${openShellGatewayEndpoint(target)}.`,
  ]);
  while (Date.now() < deadline) {
    const result = await runCommand(
      openShellBinary(),
      openShellArguments(["status"], target),
    );
    if (result.exitCode === 0) return;
    lastError = result.stderr.trim() || result.stdout.trim() || lastError;
    await waitForDeletionPoll(1_000);
  }
  throw new Error(
    `Project OpenShell Gateway did not become ready within ${timeoutMs}ms: ${lastError.slice(-2_000)}`,
  );
}

async function ensureOpenShellWorkspace(
  target: OpenShellTarget | undefined,
  observer?: ProvisioningObserver,
): Promise<void> {
  if (!target || target.workspace === "default") return;
  const workspace = openShellWorkspace(target);
  const existing = await runCommand(
    openShellBinary(),
    openShellWorkspaceAdminArguments(["workspace", "get", workspace], target),
  );
  if (existing.exitCode === 0) return;

  observer?.onLog?.([
    `Initializing OpenShell workspace ${workspace} for the Project Runtime Target.`,
  ]);
  const created = await runCommand(
    openShellBinary(),
    openShellWorkspaceAdminArguments([
      "workspace",
      "create",
      "--name",
      workspace,
      "--label",
      "tali.io/managed=true",
      "--label",
      `tali.io/project-namespace=${workspace}`,
    ], target),
  );
  if (created.exitCode === 0) return;

  // A concurrent first Agent may have created the same Project workspace.
  const retry = await runCommand(
    openShellBinary(),
    openShellWorkspaceAdminArguments(["workspace", "get", workspace], target),
  );
  if (retry.exitCode !== 0)
    throw new Error(
      created.stderr.trim()
        || created.stdout.trim()
        || `Unable to initialize OpenShell workspace ${workspace}.`,
    );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function composeOpenShellInferencePolicy(
  policyYaml: string,
  _inferenceEndpoint: string,
  agentPlatform: AgentPlatformId,
  telemetryEndpoint?: string,
  projectRuntimeBridgeUrl?: string,
): string {
  const document = parse(policyYaml) as unknown;
  if (!isRecord(document) || document.version !== 1)
    throw new Error("OpenShell Policy YAML must be an object with version: 1.");

  // The v1 images and Kubernetes runtime share a numeric non-root identity.
  const processPolicy = isRecord(document.process) ? { ...document.process } : {};
  for (const field of ["run_as_user", "run_as_group"]) {
    if (processPolicy[field] === undefined) processPolicy[field] = "10001";
  }
  document.process = processPolicy;
  const filesystem = isRecord(document.filesystem_policy) ? { ...document.filesystem_policy } : {};
  const readOnly = Array.isArray(filesystem.read_only) ? [...filesystem.read_only] : [];
  for (const path of ["/usr", "/opt", "/app", "/etc", "/bin", "/lib", "/proc"]) {
    if (!readOnly.includes(path)) readOnly.push(path);
  }
  filesystem.read_only = readOnly;
  document.filesystem_policy = filesystem;

  if (agentPlatform === "hermes" || agentPlatform === "openclaw" || agentPlatform === "codex" || agentPlatform === "claude") {
    const filesystemPolicy = isRecord(document.filesystem_policy)
      ? { ...document.filesystem_policy }
      : {};
    if (
      filesystemPolicy.read_write !== undefined
      && !Array.isArray(filesystemPolicy.read_write)
    ) {
      throw new Error("OpenShell Policy filesystem_policy.read_write must be an array.");
    }
    const readWrite = Array.isArray(filesystemPolicy.read_write)
      ? [...filesystemPolicy.read_write]
      : [];
    // Hermes' browser Chat launches its TUI in a nested PTY. OpenShell 0.1.10
    // can safely prepare the existing devpts mount, while adding /dev/ptmx
    // itself would fail because that path is a symlink. Landlock authorizes
    // the resolved /dev/pts/ptmx device through this mount-level rule.
    if (!readWrite.includes("/dev/pts")) readWrite.push("/dev/pts");
    // Allow connecting to the SPIFFE Workload API Unix domain socket injected
    // by the SPIFFE CSI driver (/run/spire/sockets/spire-agent.sock).
    if (!readWrite.includes("/run/spire/sockets")) readWrite.push("/run/spire/sockets");
    filesystemPolicy.read_write = readWrite;
    document.filesystem_policy = filesystemPolicy;
  }

  const networkPolicies = isRecord(document.network_policies)
    ? { ...document.network_policies }
    : {};
  // Provider v2 composes the inference endpoint as an isolated `_provider_*`
  // rule. Keeping the legacy direct rule in a business policy can match first
  // and bypass credential resolution, so remove only TaskLattice Relay's old entry.
  delete networkPolicies.tali_inference_gateway;
  delete networkPolicies.tali_project_runtime_bridge;
  // Telemetry uses a Provider-managed credential too. A direct rule would
  // match before the Provider rule and forward the unresolved placeholder.
  delete networkPolicies.tali_run_telemetry;
  if (projectRuntimeBridgeUrl) new URL(projectRuntimeBridgeUrl);
  if (Object.keys(networkPolicies).length > 0)
    document.network_policies = networkPolicies;
  else
    delete document.network_policies;

  return stringify(document, { lineWidth: 0 }).trimEnd() + "\n";
}

// OpenShell 0.1.10 persists the canonical command and rejects --upload with it.
// Carry only non-secret bootstrap data; Provider references arrive at runtime.
export function openShellSandboxMainCommand(
  instructionsPath: string,
  instructions: string,
  bootstrap: string,
  telemetry?: string,
): string[] {
  if (!/^\/[a-zA-Z0-9_./-]+$/.test(instructionsPath))
    throw new Error("Invalid Agent instructions path.");
  const encode = (value: string) => Buffer.from(value, "utf8").toString("base64");
  const script = [
    "#!/bin/bash",
    "set -euo pipefail",
    "umask 077",
    'rm -f -- "$0"',
    // Seed once, so restarting the canonical process preserves Agent edits.
    `if [ ! -e '${instructionsPath}.relay-initialized' ]; then`,
    `  mkdir -p -- '${instructionsPath.slice(0, instructionsPath.lastIndexOf("/"))}'`,
    `  instructions_tmp=$(mktemp '${instructionsPath}.XXXXXX')`,
    `  printf '%s' '${encode(instructions)}' | base64 -d >"$instructions_tmp"`,
    `  mv -f -- "$instructions_tmp" '${instructionsPath}'`,
    `  touch -- '${instructionsPath}.relay-initialized'`,
    "fi",
    ...(telemetry === undefined ? [] : [
      "telemetry_tmp=$(mktemp /tmp/tali-run-telemetry.XXXXXX)",
      `printf '%s' '${encode(telemetry)}' | base64 -d >"$telemetry_tmp"`,
      'mv -f -- "$telemetry_tmp" /tmp/tali-run-telemetry.env',
    ]),
    bootstrap,
  ].join("\n");
  // Bound each argv entry below OpenShell's 32 KiB limit, including CJK prompts.
  const payload = encode(script);
  const command = [
    "/bin/bash", "-c",
    'set -euo pipefail; umask 077; startup=$(mktemp /tmp/tali-start.XXXXXX); '
      + 'printf \'%s\' "$@" | base64 -d >"$startup"; exec /bin/bash "$startup"',
    "tali-nemoclaw-start",
    ...payload.match(/.{1,16384}/g)!,
  ];
  if (command.reduce((size, value) => size + Buffer.byteLength(value), 0) > 256 * 1024)
    throw new Error("Agent bootstrap exceeds the OpenShell command size limit.");
  return command;
}

export function openShellSandboxCreateArguments(
  input: ProvisionInput,
  instructions: string,
  bootstrap: string,
  policyFile: string,
  telemetry?: string,
  target?: OpenShellTarget,
): string[] {
  const runtime = getAgentPlatformRuntime(input.agentPlatform);
  const capabilities = getAgentPlatformDefinition(input.agentPlatform)
    .capabilities;
  const nemoClawVersion = (getRunnerConfig().openshell.nemoclawVersion ?? "0.1.0-rc.7")
    .replace(/^v/, "");
  const cpuLimit = input.sandboxResources?.cpu
    ?? getRunnerConfig().openshell.sandbox.cpu
    ?? "1";
  const cpuRequest = getRunnerConfig().openshell.sandbox.cpuRequest?.trim();
  const memoryLimit = input.sandboxResources?.memory
    ?? getRunnerConfig().openshell.sandbox.memory
    ?? "2Gi";
  const memoryRequest = getRunnerConfig().openshell.sandbox.memoryRequest?.trim();
  const separateCpu = Boolean(cpuRequest && cpuRequest !== cpuLimit);
  const separateMemory = Boolean(memoryRequest && memoryRequest !== memoryLimit);
  const resourceArguments = [
    ...(separateCpu ? [] : ["--cpu", cpuLimit]),
    ...(separateMemory ? [] : ["--memory", memoryLimit]),
    ...(separateCpu || separateMemory ? [
        "--driver-config-json",
        JSON.stringify({
          kubernetes: {
            containers: {
              agent: {
                resources: {
                  limits: {
                    ...(separateCpu ? { cpu: cpuLimit } : {}),
                    ...(separateMemory ? { memory: memoryLimit } : {}),
                  },
                  requests: {
                    ...(separateCpu ? { cpu: cpuRequest } : {}),
                    ...(separateMemory ? { memory: memoryRequest } : {}),
                  },
                },
              },
            },
          },
        }),
      ] : []),
  ];
  return openShellArguments([
    "sandbox",
    "create",
    "--name",
    input.name,
    "--from",
    input.sandboxImage ?? runtime.sandboxImage(),
    ...resourceArguments,
    "--provider",
    openShellProviderName(input.name),
    ...(input.projectRuntimeBridgeToken && target
      ? ["--provider", openShellRuntimeBridgeProviderName(input.name)]
      : []),
    "--policy",
    policyFile,
    "--label",
    "tali.ai/managed=true",
    "--label",
    `tali.io/instance-id=${input.instanceId}`,
    "--label",
    "tali.io/runtime-provider=nemoclaw",
    "--label",
    `tali.io/nemoclaw-version=${nemoClawVersion}`,
    "--env",
    `TALI_AGENT_INSTANCE_ID=${input.instanceId}`,

    "--no-tty",
    "--",
    ...openShellSandboxMainCommand(
      runtime.instructionsPath,
      instructions,
      bootstrap,
      capabilities.embeddedRunTelemetry ? telemetry : undefined,
    ),
  ], target);
}

export function runTelemetryEnvironmentFile(input: ProvisionInput): string {
  return [
    `TALI_RUN_TELEMETRY_ENDPOINT_B64=${Buffer.from(input.runTelemetry.endpoint, "utf8").toString("base64")}`,
    "",
  ].join("\n");
}

export function openShellNemoClawProbeArguments(
  name: string,
  agentPlatform: AgentPlatformId,
  target?: OpenShellTarget,
): string[] {
  const runtime = getAgentPlatformRuntime(agentPlatform);
  return openShellArguments([
    "sandbox",
    "exec",
    "--name",
    name,
    "--timeout",
    "25",
    "--",
    runtime.healthProbeShell ?? "/bin/sh",
    "-lc",
    runtime.healthProbe(nemoClawGatewayPort),
  ], target);
}

export async function isOpenShellAgentRuntimeReady(
  name: string,
  agentPlatform: AgentPlatformId,
  target?: OpenShellTarget,
): Promise<boolean> {
  const result = await runCommand(
    openShellBinary(),
    openShellNemoClawProbeArguments(name, agentPlatform, target),
  );
  return result.exitCode === 0;
}

export interface ReloadSandboxSkillsResult {
  status: string;
  platform?: string;
  skills: string[];
  restarted: boolean;
}

export async function reloadOpenShellSandboxSkills(
  name: string,
  target?: OpenShellTarget,
): Promise<ReloadSandboxSkillsResult> {
  const result = await runCommand(
    openShellBinary(),
    openShellArguments(
      [
        "sandbox",
        "exec",
        "--name",
        name,
        "--",
        "/usr/local/bin/tali-fabric",
        "reload-skills",
      ],
      target,
    ),
  );
  if (result.exitCode !== 0) {
    throw new Error(
      result.stderr.trim() ||
        result.stdout.trim() ||
        "Failed to reload Agent Skills in Sandbox.",
    );
  }
  const lastLine = result.stdout.trim().split("\n").at(-1) ?? "";
  try {
    return JSON.parse(lastLine) as ReloadSandboxSkillsResult;
  } catch {
    return { status: "reloaded", skills: [], restarted: false };
  }
}

export async function execOpenShellSandboxCommand(
  name: string,
  command: string[],
  target?: OpenShellTarget,
  options: { timeoutSeconds?: number } = {},
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return runCommand(
    openShellBinary(),
    openShellArguments(
      [
        "sandbox", "exec", "--name", name,
        ...(options.timeoutSeconds === undefined ? [] : ["--timeout", String(options.timeoutSeconds)]),
        "--", ...command,
      ],
      target,
    ),
  );
}

export function streamOpenShellSandboxCommand(
  name: string,
  command: string[],
  target: OpenShellTarget | undefined,
) {
  return spawn(openShellBinary(), openShellArguments([
    "sandbox", "exec", "--name", name, "--no-tty", "--no-login-shell",
    "--timeout", "300", "--", ...command,
  ], target), { stdio: ["pipe", "pipe", "ignore"] });
}

export function openShellTerminalArguments(
  name: string,
  agentPlatform: AgentPlatformId,
  target?: OpenShellTarget,
): string[] {
  const runtime = getAgentPlatformRuntime(agentPlatform);
  return openShellArguments([
    "sandbox",
    "exec",
    "--name",
    name,
    "--tty",
    "--timeout",
    "0",
    "--env",
    "TERM=xterm-256color",
    "--env",
    "COLORTERM=truecolor",
    "--",
    "/bin/bash",
    "-lc",
    runtime.terminalCommand,
  ], target);
}

export function openShellWebUiServiceArguments(
  name: string,
  action: "delete" | "expose" | "get",
  target?: OpenShellTarget,
): string[] {
  return openShellArguments([
    "service",
    action,
    name,
    ...(action === "expose" ? [nemoClawGatewayPort] : []),
    nemoClawWebUiService,
  ], target);
}

export function openShellWorkspace(target?: OpenShellTarget): string {
  const workspace = target?.workspace
    ?? getRunnerConfig().openshell.workspace?.trim()
    ?? "default";
  if (
    workspace.length > 19 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(workspace) ||
    workspace.includes("--")
  )
    throw new Error(
      "OPENSHELL_WORKSPACE must be a DNS-1123 label without consecutive hyphens and no longer than 19 characters.",
    );
  return workspace;
}

export function openShellServiceBaseUrl(target?: OpenShellTarget): string {
  return target?.serviceBaseUrl ?? getRunnerConfig().openshell.serviceBaseUrl
    ?? "http://openshell.localhost:8080";
}

export function openShellWebUiOrigin(
  name: string,
  target?: OpenShellTarget,
): string {
  const base = new URL(openShellServiceBaseUrl(target));
  base.hostname = `${openShellWorkspace(target)}--${name}--${nemoClawWebUiService}.${base.hostname}`;
  return base.origin;
}

const openClawWebUiTokenFile =
  "/sandbox/artifacts/.fabric/state/nvidia.fabric.openclaw/main/interfaces/dashboard.token";

export function openShellOpenClawWebUiTokenArguments(
  name: string,
  target?: OpenShellTarget,
): string[] {
  return openShellArguments([
    "sandbox",
    "exec",
    "--name",
    name,
    "--",
    "/bin/sh",
    "-lc",
    `test -s ${openClawWebUiTokenFile} && cat ${openClawWebUiTokenFile}`,
  ], target);
}

export function openShellOpenClawWebUiProbeArguments(
  name: string,
  target?: OpenShellTarget,
): string[] {
  return openShellArguments([
    "sandbox",
    "exec",
    "--name",
    name,
    "--",
    "/bin/sh",
    "-lc",
    `dashboard_status="$(curl -sS --max-time 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:${nemoClawGatewayPort}/)" && test "$dashboard_status" -ge 200 && test "$dashboard_status" -lt 500 && test -s ${openClawWebUiTokenFile}`,
  ], target);
}

export function tokenizedOpenClawUrl(endpointUrl: string, token: string): string {
  const url = new URL(endpointUrl);
  url.hash = new URLSearchParams({ token: token.trim() }).toString();
  return url.toString();
}

export function openShellHermesWebUiSecretArguments(
  name: string,
  target?: OpenShellTarget,
): string[] {
  return openShellArguments([
    "sandbox",
    "exec",
    "--name",
    name,
    "--",
    "/bin/sh",
    "-lc",
    `test -s ${hermesWebUiSecretFile} && cat ${hermesWebUiSecretFile}`,
  ], target);
}

export function openShellHermesWebUiProbeArguments(
  name: string,
  target?: OpenShellTarget,
): string[] {
  return openShellArguments([
    "sandbox",
    "exec",
    "--name",
    name,
    "--",
    "/bin/sh",
    "-lc",
    `curl -fsS --max-time 3 http://127.0.0.1:${nemoClawGatewayPort}/__tali/health >/dev/null && dashboard_status="$(curl -sS --max-time 3 -o /dev/null -w '%{http_code}' http://127.0.0.1:${hermesDashboardUpstreamPort}/)" && test "$dashboard_status" -ge 200 && test "$dashboard_status" -lt 500 && test -s ${hermesWebUiSecretFile}`,
  ], target);
}

export function tokenizedHermesDashboardUrl(
  endpointUrl: string,
  secret: string,
  subject: string,
  now = Date.now(),
  nonce = randomUUID(),
): string {
  const key = secret.trim();
  if (key.length < 32)
    throw new Error("Hermes Web UI authentication secret is invalid.");
  const issuedAt = Math.floor(now / 1_000);
  const subjectBinding = createHmac("sha256", key)
    .update(`subject\0${subject}`)
    .digest("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      aud: "tali-hermes-dashboard",
      exp: issuedAt + hermesWebUiTokenTtlSeconds,
      iat: issuedAt,
      jti: nonce,
      sub: subjectBinding,
      typ: "access",
    }),
    "utf8",
  ).toString("base64url");
  const signature = createHmac("sha256", key)
    .update(payload)
    .digest("base64url");
  const url = new URL(endpointUrl);
  url.searchParams.set("access_token", `${payload}.${signature}`);
  return url.toString();
}

export async function deleteOpenShellWebUiEndpoint(
  name: string,
  target?: OpenShellTarget,
  logContext?: RunnerLogContext,
): Promise<boolean> {
  const startedAt = Date.now();
  const baseFields = {
    ...logContext,
    sandboxName: name,
    namespace: target?.workspace ?? logContext?.namespace,
    step: "webui_endpoint",
  };
  const existing = await runCommand(
    openShellBinary(),
    openShellWebUiServiceArguments(name, "get", target),
  );
  const existingOutput = `${existing.stdout}\n${existing.stderr}`;
  if (existing.exitCode !== 0 && isOpenShellNotFoundError(existingOutput)) {
    logRunnerEvent("info", "sandbox.delete.step", {
      ...baseFields,
      status: "skipped_not_found",
      durationMs: Date.now() - startedAt,
    });
    return false;
  }
  const result = await runCommand(
    openShellBinary(),
    openShellWebUiServiceArguments(name, "delete", target),
  );
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.exitCode !== 0 && !isOpenShellNotFoundError(output)) {
    const error = new Error(
      result.stderr.trim() ||
        result.stdout.trim() ||
        "Unable to delete the Web UI endpoint.",
    );
    logRunnerEvent("error", "sandbox.delete.step", {
      ...baseFields,
      status: "failed",
      durationMs: Date.now() - startedAt,
      ...serializeRunnerError(error),
    });
    throw error;
  }
  const skipped = result.exitCode !== 0;
  logRunnerEvent("info", "sandbox.delete.step", {
    ...baseFields,
    status: skipped ? "skipped_not_found" : "deleted",
    durationMs: Date.now() - startedAt,
  });
  return !skipped;
}

export function parseOpenShellServiceUrl(output: string): string | undefined {
  const plain = output.replace(/\u001b\[[0-9;]*m/g, "");
  const candidate = plain.match(/https?:\/\/[^\s]+/g)?.at(-1);
  if (!candidate) return undefined;
  try {
    const url = new URL(candidate);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function openShellCodexServiceProbeArguments(
  name: string,
  target?: OpenShellTarget,
): string[] {
  return openShellArguments([
    "sandbox",
    "exec",
    "--name",
    name,
    "--",
    "/bin/sh",
    "-lc",
    `curl -fsS --max-time 3 http://127.0.0.1:${nemoClawGatewayPort}/health >/dev/null`,
  ], target);
}

export async function ensureOpenShellWebUiEndpoint(
  name: string,
  agentPlatform: AgentPlatformId,
  target?: OpenShellTarget,
  servingMode?: HarnessServingMode,
): Promise<string> {
  const endpointKind = endpointKindForPlatform(agentPlatform, servingMode);
  if (!endpointKind) {
    throw new Error(
      `${agentPlatform} is a terminal-only Agent and does not publish an HTTP endpoint.`,
    );
  }
  const existing = await runCommand(
    openShellBinary(),
    openShellWebUiServiceArguments(name, "get", target),
  );
  let endpointUrl = parseOpenShellServiceUrl(existing.stdout);
  if (existing.exitCode !== 0 || !endpointUrl) {
    const exposed = await runCommand(
      openShellBinary(),
      openShellWebUiServiceArguments(name, "expose", target),
    );
    endpointUrl = parseOpenShellServiceUrl(exposed.stdout);
    if (exposed.exitCode !== 0 || !endpointUrl)
      throw new Error(
        exposed.stderr.trim() ||
          exposed.stdout.trim() ||
          "OpenShell did not return a NemoClaw Web UI endpoint.",
      );
  }

  const expectedOrigin = openShellWebUiOrigin(name, target);
  if (new URL(endpointUrl).origin !== expectedOrigin) {
    await deleteOpenShellWebUiEndpoint(name, target);
    throw new Error(
      "The OpenShell service URL does not match OPENSHELL_SERVICE_BASE_URL and OPENSHELL_WORKSPACE; endpoint access was not issued.",
    );
  }

  if (agentPlatform === "hermes") {
    const proxyProbe = await runCommand(
      openShellBinary(),
      openShellHermesWebUiProbeArguments(name, target),
    );
    if (proxyProbe.exitCode !== 0) {
      // An older Hermes image may still have the unauthenticated Dashboard on
      // this port. Never leave the predictable route published when the
      // authentication boundary cannot prove it owns the listener.
      await deleteOpenShellWebUiEndpoint(name, target);
      throw new Error(
        "The Hermes Dashboard authentication proxy is not ready; the unauthenticated endpoint remains unavailable.",
      );
    }
    return endpointUrl;
  }

  if (agentPlatform === "openclaw") {
    const probe = await runCommand(
      openShellBinary(),
      openShellOpenClawWebUiProbeArguments(name, target),
    );
    if (probe.exitCode !== 0) {
      await deleteOpenShellWebUiEndpoint(name, target);
      throw new Error(
        "The OpenClaw Control Web UI is not ready; Web UI access was not issued.",
      );
    }
    return endpointUrl;
  }

  if (endpointKind === "codex-app-server") {
    const probe = await runCommand(
      openShellBinary(),
      openShellCodexServiceProbeArguments(name, target),
    );
    if (probe.exitCode !== 0) {
      await deleteOpenShellWebUiEndpoint(name, target);
      throw new Error(
        "The Codex App-Server bridge is not ready; service endpoint was not issued.",
      );
    }
    return endpointUrl;
  }

  throw new Error("This Agent does not publish an HTTP endpoint.");
}

export async function issueOpenShellWebUiEndpoint(
  name: string,
  agentPlatform: AgentPlatformId,
  subject: string,
  target?: OpenShellTarget,
): Promise<string> {
  const endpointUrl = await ensureOpenShellWebUiEndpoint(
    name,
    agentPlatform,
    target,
  );
  if (agentPlatform === "openclaw") {
    const token = await runCommand(
      openShellBinary(),
      openShellOpenClawWebUiTokenArguments(name, target),
    );
    if (token.exitCode !== 0 || !token.stdout.trim())
      throw new Error("Unable to issue OpenClaw Web UI access.");
    return tokenizedOpenClawUrl(endpointUrl, token.stdout);
  }
  if (agentPlatform !== "hermes") return endpointUrl;
  const secret = await runCommand(
    openShellBinary(),
    openShellHermesWebUiSecretArguments(name, target),
  );
  if (secret.exitCode !== 0 || !secret.stdout.trim())
    throw new Error("Unable to issue Hermes Web UI access.");
  return tokenizedHermesDashboardUrl(endpointUrl, secret.stdout, subject);
}

async function createOpenShellNemoClawSandbox(
  input: ProvisionInput,
  instructionsFile: string,
  bootstrapFile: string,
  policyFile: string,
  telemetryFile: string | undefined,
  target: OpenShellTarget | undefined,
  observer?: ProvisioningObserver,
): Promise<string[]> {
  const timeoutMs = Number(getRunnerConfig().openshell.startTimeoutMs ?? "180000");
  const [instructions, bootstrap, telemetry] = await Promise.all([
    readFile(instructionsFile, "utf8"),
    readFile(bootstrapFile, "utf8"),
    telemetryFile ? readFile(telemetryFile, "utf8") : undefined,
  ]);
  return new Promise((resolve, reject) => {
    const child = spawn(
      openShellBinary(),
      openShellSandboxCreateArguments(
        input,
        instructions,
        bootstrap,
        policyFile,
        telemetry,
        target,
      ),
      { env: process.env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    let pendingLine = "";
    let settled = false;
    let probing = false;
    const append = (data: Buffer) => {
      const chunk = data.toString();
      output = (output + chunk).slice(-64_000);
      const parts = `${pendingLine}${chunk}`.split(/\r?\n/);
      pendingLine = parts.pop() ?? "";
      const lines = parts.filter(Boolean);
      if (lines.length) observer?.onLog?.(lines);
    };
    child.stdout.on("data", append);
    child.stderr.on("data", append);

    const flushPendingLine = () => {
      if (!pendingLine) return;
      observer?.onLog?.([pendingLine]);
      pendingLine = "";
    };

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearInterval(probeTimer);
      clearTimeout(timeoutTimer);
      flushPendingLine();
      if (error) reject(error);
      else resolve(output.split("\n").filter(Boolean).slice(-100));
    };

    const probeTimer = setInterval(async () => {
      if (settled || probing) return;
      probing = true;
      try {
        const ready = await isOpenShellAgentRuntimeReady(
          input.name,
          input.agentPlatform,
          target,
        );
        if (ready) {
          // OpenShell 0.1.10 keeps the startup command attached to the create
          // stream. Once health is proven, detach the local CLI; the sandbox
          // runtime keeps the long-lived NemoClaw process running.
          settled = true;
          clearInterval(probeTimer);
          clearTimeout(timeoutTimer);
          flushPendingLine();
          child.kill("SIGTERM");
          resolve(output.split("\n").filter(Boolean).slice(-100));
        } else {
          // A detached create stream can outlive a failed main process. Surface
          // that terminal state instead of waiting for the full startup timeout.
          const observed = await observeOpenShellSandbox(input.name, target).catch(() => undefined);
          if (observed && ["error", "failed"].includes(String(observed.phase).toLowerCase())) {
            child.kill("SIGTERM");
            finish(new Error(`NemoClaw sandbox startup failed (${observed.phase}). ${output.trim().slice(-4_000)}`));
          }
        }
      } catch (error) {
        child.kill("SIGTERM");
        finish(error instanceof Error ? error : new Error("Unable to probe the Agent runtime."));
      } finally {
        probing = false;
      }
    }, 1_000);

    const timeoutTimer = setTimeout(() => {
      child.kill("SIGTERM");
      finish(
        new Error(
          `NemoClaw gateway startup timed out. ${output.trim().slice(-4_000)}`,
        ),
      );
    }, timeoutMs);

    child.on("error", (error) => finish(error));
    child.on("close", (code) => {
      // The v0.1.10 client can detach on stdin EOF before services are ready.
      // A successful create still needs the application health gate below.
      if (settled || code === 0) return;
      finish(
        new Error(
          output.trim() || `OpenShell sandbox creation exited ${code ?? 1}.`,
        ),
      );
    });
  });
}

async function ensureInstanceProvider(
  input: ProvisionInput,
  target?: OpenShellTarget,
): Promise<void> {
  await ensureLiteLlmProviderProfile(input.inferenceEndpoint, target, input.runTelemetry.endpoint);
  const providerName = openShellProviderName(input.name);
  const existing = await runCommand(
    openShellBinary(),
    openShellArguments(["provider", "get", providerName], target),
  );
  if (existing.exitCode === 0) {
    const plain = existing.stdout.replace(/\u001b\[[0-9;]*m/g, "");
    const providerType = plain.match(/^\s*Type:\s*(\S+)/m)?.[1];
    if (providerType === taliLiteLlmProviderProfileId) return;
    throw new Error(
      `Existing OpenShell Provider ${providerName} uses unsupported type ${providerType ?? "unknown"}; remove it before reprovisioning this Instance.`,
    );
  }

  const apiKey = input.apiKey;
  if (!apiKey)
    throw new Error(
      "A LiteLLM virtual key is required to create the OpenShell provider.",
    );

  const command = inferenceProviderCreateCommand(input, target);
  const created = await runCommand(
    openShellBinary(),
    command.args,
    command.env,
  );
  if (created.exitCode !== 0) {
    // Another concurrent request may have created the shared provider.
    const retry = await runCommand(
      openShellBinary(),
      openShellArguments(["provider", "get", providerName], target),
    );
    if (retry.exitCode !== 0)
      throw new Error(
        created.stderr.trim() || "Unable to configure the Instance Provider.",
      );
  }
}

async function ensureRuntimeBridgeProvider(
  input: ProvisionInput,
  runtimeBridgeUrl: string,
  target?: OpenShellTarget,
): Promise<void> {
  await ensureRuntimeBridgeProviderProfile(runtimeBridgeUrl, target);
  const providerName = openShellRuntimeBridgeProviderName(input.name);
  const existing = await runCommand(
    openShellBinary(),
    openShellArguments(["provider", "get", providerName], target),
  );
  if (existing.exitCode === 0) {
    const plain = existing.stdout.replace(/\u001b\[[0-9;]*m/g, "");
    const providerType = plain.match(/^\s*Type:\s*(\S+)/m)?.[1];
    if (providerType === taliRuntimeBridgeProviderProfileId) return;
    throw new Error(
      `Existing OpenShell Provider ${providerName} uses type ${providerType ?? "unknown"}; remove it before reprovisioning this Instance.`,
    );
  }
  if (!input.projectRuntimeBridgeToken)
    throw new Error(
      "An Instance-scoped Runtime Bridge token is required to attach Project runtime capabilities.",
    );
  const command = runtimeBridgeProviderCreateCommand(
    input,
    runtimeBridgeUrl,
    target,
  );
  const created = await runCommand(
    openShellBinary(),
    command.args,
    command.env,
  );
  if (created.exitCode !== 0) {
    const retry = await runCommand(
      openShellBinary(),
      openShellArguments(["provider", "get", providerName], target),
    );
    if (retry.exitCode !== 0)
      throw new Error(
        created.stderr.trim()
          || "Unable to configure the Runtime Bridge Provider.",
      );
  }
}

export async function provisionOpenShellSandbox(
  input: ProvisionInput,
  target?: OpenShellTarget,
  observer?: ProvisioningObserver,
): Promise<string[]> {
  const logContext: RunnerLogContext = {
    instanceId: input.instanceId,
    ...(input.operationId ? { operationId: input.operationId } : {}),
    sandboxName: input.name,
    agentPlatform: input.agentPlatform,
    ...(target?.workspace ? { namespace: target.workspace } : {}),
  };
  const runStep = async <T>(
    stage: ProvisioningStage,
    step: string,
    fn: () => Promise<T>,
  ): Promise<T> => {
    const startedAt = Date.now();
    logRunnerEvent("info", "sandbox.provision.step", {
      ...logContext,
      stage,
      step,
      status: "started",
    });
    try {
      const value = await fn();
      logRunnerEvent("info", "sandbox.provision.step", {
        ...logContext,
        stage,
        step,
        status: "completed",
        durationMs: Date.now() - startedAt,
      });
      return value;
    } catch (error) {
      logRunnerEvent("error", "sandbox.provision.step", {
        ...logContext,
        stage,
        step,
        status: "failed",
        durationMs: Date.now() - startedAt,
        ...serializeRunnerError(error),
      });
      throw error;
    }
  };

  await runStep("QUEUED", "gateway_wait", () =>
    waitForOpenShellGateway(target, observer),
  );
  await runStep("QUEUED", "workspace_ensure", () =>
    ensureOpenShellWorkspace(target, observer),
  );
  observer?.onStage?.("PROVIDER", "Creating isolated LiteLLM and Runtime Bridge Providers for this Instance.");
  await runStep("PROVIDER", "provider_litellm", () =>
    ensureInstanceProvider(input, target),
  );

  const projectRuntimeBridgeUrl = target && input.projectRuntimeBridgeToken
    ? `http://tali-agent-runtime-bridge.${target.workspace}.svc.cluster.local:8080`
    : undefined;
  if (projectRuntimeBridgeUrl) {
    await runStep("PROVIDER", "provider_runtime_bridge", () =>
      ensureRuntimeBridgeProvider(input, projectRuntimeBridgeUrl, target),
    );
  }

  observer?.onStage?.("SANDBOX", "Applying the OpenShell policy and scoped Provider attachment.");

  const temporaryDirectory = await mkdtemp(join(tmpdir(), "tali-openshell-"));
  const runtime = getAgentPlatformRuntime(input.agentPlatform);
  const capabilities = getAgentPlatformDefinition(input.agentPlatform)
    .capabilities;
  const instructionsFile = join(temporaryDirectory, "AGENTS.md");
  const bootstrapFile = join(temporaryDirectory, "tali-nemoclaw-start");
  const policyFile = join(temporaryDirectory, "openshell-policy.yaml");
  const telemetryFile = capabilities.embeddedRunTelemetry
    ? join(temporaryDirectory, "tali-run-telemetry.env")
    : undefined;
  const vectorDatabaseInstructions = projectRuntimeBridgeUrl
    ? [
        "",
        "## Project Vector Databases",
        "Project Vector Databases are shared, live Project resources rather than Instance memory.",
        "Use vector_database_list to discover the current Project databases and vector_database_search for questions about uploaded documents or Project-specific knowledge.",
        "Ground answers in the returned chunks and cite filename, page, and section when available. Never claim that a document says something when the search results do not support it.",
      ].join("\n")
    : "";
  const hermesRuntimeInstructions = (input.agentPlatform === "hermes"
    ? [
        "",
        "## Project orchestration",
        "For multi-step requests, create and maintain a Hermes Kanban plan before dispatching work.",
        "Use a2a_list and a2a_discover to inspect Project-enabled remote specialists.",
        "Before every a2a_call, create a Kanban card with assignee 'tali-a2a' and initial_status 'blocked'; pass that card's task_id to a2a_call.",
        "The A2A tool claims that reserved card as running and records dispatch events. Add returned evidence, then complete or block the card explicitly.",
      ].join("\n")
    : input.agentPlatform === "openclaw"
      ? [
          "", "## Project A2A delegation",
          "Use a2a_list to discover callable Project agents and a2a_discover to read their capabilities.",
          "Delegate self-contained tasks with a2a_call using only ids returned by a2a_list.",
          "If a remote task is still working, use a2a_get_task with its returned task id. Report returned evidence; never claim success before the task completes.",
        ].join("\n")
      : "") + vectorDatabaseInstructions;
  try {
    await runStep("SANDBOX", "prepare_bootstrap_files", async () => {
      await writeFile(
        instructionsFile,
        `## TaskLattice Relay Agent Instructions\n\n${input.systemPrompt.trim()}${agentMemoryInstructions(input.memory, input.agentPlatform, input.durableMemoryEnabled)}${hermesRuntimeInstructions}\n`,
        { mode: 0o600 },
      );
      await writeFile(
        bootstrapFile,
        runtime.bootstrapScript(
          openShellWebUiOrigin(input.name, target),
          nemoClawGatewayPort,
          input.inferenceEndpoint,
          input.model,
          input.memory,
          projectRuntimeBridgeUrl,
          input.instanceId,
          Boolean(projectRuntimeBridgeUrl),
          Boolean(input.durableMemoryEnabled),
          input.servingMode,
          input.instanceName,
          Boolean(input.mcpGatewayEnabled),
        ),
        { mode: 0o600 },
      );
      await writeFile(
        policyFile,
        composeOpenShellInferencePolicy(
          input.policyYaml ?? "version: 1\n",
          input.inferenceEndpoint,
          input.agentPlatform,
          capabilities.embeddedRunTelemetry ? input.runTelemetry.endpoint : undefined,
          projectRuntimeBridgeUrl,
        ),
        { mode: 0o600 },
      );
      if (telemetryFile) {
        await writeFile(telemetryFile, runTelemetryEnvironmentFile(input), {
          mode: 0o600,
        });
      }
    });
    observer?.onStage?.("POD", "Creating the OpenShell Sandbox and starting its Kubernetes Pod.");
    return await runStep("POD", "sandbox_create", () =>
      createOpenShellNemoClawSandbox(
        input,
        instructionsFile,
        bootstrapFile,
        policyFile,
        telemetryFile,
        target,
        observer,
      ),
    );
  } catch (error) {
    logRunnerEvent("warning", "sandbox.provision.rollback", {
      ...logContext,
      stage: "POD",
      step: "rollback_start",
      ...serializeRunnerError(error),
    });
    await deleteOpenShellSandbox(input.name, target, logContext).catch(() => undefined);
    await deleteOpenShellProvider(input.name, target, logContext).catch(() => undefined);
    throw error;
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

export async function deleteOpenShellProvider(
  name: string,
  target?: OpenShellTarget,
  logContext?: RunnerLogContext,
): Promise<void> {
  const timing = openShellDeletionTiming();
  for (const [providerKind, providerName] of [
    ["provider_runtime_bridge", openShellRuntimeBridgeProviderName(name)],
    ["provider_inference", openShellProviderName(name)],
  ] as const) {
    const startedAt = Date.now();
    const baseFields = {
      ...logContext,
      sandboxName: name,
      namespace: target?.workspace ?? logContext?.namespace,
      step: providerKind,
      providerName,
    };
    const existing = await runCommand(
      openShellBinary(),
      openShellArguments(["provider", "get", providerName], target),
    );
    const existingOutput = `${existing.stdout}\n${existing.stderr}`;
    if (existing.exitCode !== 0 && isOpenShellNotFoundError(existingOutput)) {
      logRunnerEvent("info", "sandbox.delete.step", {
        ...baseFields,
        status: "skipped_not_found",
        durationMs: Date.now() - startedAt,
      });
      continue;
    }
    const deadline = Date.now() + timing.timeoutMs;
    while (true) {
      const result = await runCommand(
        openShellBinary(),
        openShellArguments(["provider", "delete", providerName], target),
      );
      const output = `${result.stdout}\n${result.stderr}`;
      if (result.exitCode === 0 || isOpenShellNotFoundError(output)) {
        logRunnerEvent("info", "sandbox.delete.step", {
          ...baseFields,
          status: result.exitCode === 0 ? "deleted" : "skipped_not_found",
          durationMs: Date.now() - startedAt,
        });
        break;
      }
      if (!isOpenShellProviderAttachedError(output) || Date.now() >= deadline) {
        const error = new Error(
          result.stderr.trim() || "OpenShell Provider deletion failed.",
        );
        logRunnerEvent("error", "sandbox.delete.step", {
          ...baseFields,
          status: "failed",
          durationMs: Date.now() - startedAt,
          ...serializeRunnerError(error),
        });
        throw error;
      }
      await waitForDeletionPoll(timing.pollMs);
    }
  }
}

export async function observeOpenShellSandbox(
  name: string,
  target?: OpenShellTarget,
): Promise<OpenShellSandbox | undefined> {
  const result = await runCommand(
    openShellBinary(),
    openShellArguments(["sandbox", "get", name, "-o", "json"], target),
  );
  if (result.exitCode !== 0) {
    const output = `${result.stdout}\n${result.stderr}`;
    // A fresh Project Gateway only contains OpenShell's bootstrapped default
    // workspace. Treat the routed workspace as empty so provisioning can reach
    // ensureOpenShellWorkspace() and initialize it on the first Agent.
    if (target && isOpenShellWorkspaceNotFoundError(output)) return undefined;
    if (isOpenShellNotFoundError(output)) return undefined;
    throw new Error(
      result.stderr.trim() || "Unable to read OpenShell sandbox.",
    );
  }
  const sandbox = JSON.parse(result.stdout) as OpenShellSandbox;
  if (sandbox.name !== name || typeof sandbox.phase !== "string") {
    throw new Error("OpenShell returned an invalid sandbox status.");
  }
  return sandbox;
}

export async function startOpenShellSandbox(
  name: string,
  target?: OpenShellTarget,
): Promise<void> {
  const result = await runCommand(
    openShellBinary(),
    openShellArguments(["sandbox", "start", name], target),
  );
  if (result.exitCode !== 0) {
    throw new Error(
      result.stderr.trim() || result.stdout.trim() || "OpenShell sandbox start failed.",
    );
  }
}

export async function deleteOpenShellSandbox(
  name: string,
  target?: OpenShellTarget,
  logContext?: RunnerLogContext,
): Promise<boolean> {
  const startedAt = Date.now();
  const baseFields = {
    ...logContext,
    sandboxName: name,
    namespace: target?.workspace ?? logContext?.namespace,
    step: "sandbox",
  };
  const existing = await observeOpenShellSandbox(name, target);
  if (!existing) {
    logRunnerEvent("info", "sandbox.delete.step", {
      ...baseFields,
      status: "skipped_not_found",
      durationMs: Date.now() - startedAt,
    });
    return false;
  }
  const result = await runCommand(
    openShellBinary(),
    openShellArguments(["sandbox", "delete", name], target),
  );
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.exitCode !== 0 && !isOpenShellNotFoundError(output)) {
    const error = new Error(
      result.stderr.trim() || "OpenShell sandbox deletion failed.",
    );
    logRunnerEvent("error", "sandbox.delete.step", {
      ...baseFields,
      status: "failed",
      durationMs: Date.now() - startedAt,
      ...serializeRunnerError(error),
    });
    throw error;
  }
  if (result.exitCode !== 0) {
    logRunnerEvent("info", "sandbox.delete.step", {
      ...baseFields,
      status: "skipped_not_found",
      durationMs: Date.now() - startedAt,
    });
    return false;
  }
  const timing = openShellDeletionTiming();
  const deadline = Date.now() + timing.timeoutMs;
  while (await observeOpenShellSandbox(name, target)) {
    if (Date.now() >= deadline) {
      const error = new Error(
        `OpenShell sandbox ${name} is still present after the deletion timeout.`,
      );
      logRunnerEvent("error", "sandbox.delete.step", {
        ...baseFields,
        status: "failed",
        durationMs: Date.now() - startedAt,
        ...serializeRunnerError(error),
      });
      throw error;
    }
    await waitForDeletionPoll(timing.pollMs);
  }
  logRunnerEvent("info", "sandbox.delete.step", {
    ...baseFields,
    status: "deleted",
    durationMs: Date.now() - startedAt,
  });
  return true;
}
