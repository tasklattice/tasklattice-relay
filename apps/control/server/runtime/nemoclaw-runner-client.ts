import type {
  AgentPlatformId,
  HarnessServingMode,
  HttpEndpoint,
  RunnerHealth,
  RunnerRuntimeTarget,
  RunnerSandbox,
  SandboxAuditEvent,
} from "@tali/contracts";
import { getLocalOpenShellRunner } from "@tali/runner";
import { loadPlatformRuntimeConfiguration } from "../platform/platform-runtime-config";

export const EMBEDDED_RUNNER_URL = "http://embedded.tali.local";

export function isEmbeddedRunnerUrl(url?: string | null): boolean {
  if (!url) return true;
  const normalized = url.trim().replace(/\/+$/, "");
  return (
    normalized === "" ||
    normalized === EMBEDDED_RUNNER_URL ||
    normalized.startsWith("embedded://")
  );
}

export interface CreateSandboxInput {
  name: string;
  agentPlatform: AgentPlatformId;
  servingMode?: HarnessServingMode;
  instanceName?: string;
  providerName: string;
  model: string;
  inferenceEndpoint: string;
  policyYaml: string;
  systemPrompt: string;
  apiKey?: string;
  instanceId: string;
  operationId?: string;
  projectRuntimeBridgeToken?: string;
  durableMemoryEnabled?: boolean;
  mcpGatewayEnabled?: boolean;
  sandboxImage?: string;
  sandboxResources?: { cpu?: string; memory?: string };
  runTelemetry: { endpoint: string; token: string };
  memory?: { mode: "native"; citations: "auto" | "on" | "off" };
}

export type { RunnerRuntimeTarget } from "@tali/contracts";

export interface RunnerClient {
  createSandbox(
    input: CreateSandboxInput,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<RunnerSandbox>;
  listObservedSandboxes?(
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<Map<string, { name: string; phase: string }>>;
  getSandbox(
    name: string,
    agentPlatform: AgentPlatformId,
    runtimeTarget?: RunnerRuntimeTarget,
    servingMode?: HarnessServingMode,
    preObserved?: { name: string; phase: string } | null,
  ): Promise<RunnerSandbox>;
  getSandboxInteraction(
    name: string,
    agentPlatform: AgentPlatformId,
    subject: string,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<HttpEndpoint>;
  getSandboxAudit(
    name: string,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<SandboxAuditEvent[]>;
  destroySandbox(
    name: string,
    agentPlatform: AgentPlatformId,
    runtimeTarget?: RunnerRuntimeTarget,
    context?: { instanceId?: string; operationId?: string },
  ): Promise<RunnerSandbox>;
  reloadSandboxSkills?(
    name: string,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<{ status: string; platform?: string; skills: string[]; restarted: boolean }>;
  getHealth(): Promise<RunnerHealth>;
  terminalWebSocketUrl(
    name: string,
    agentPlatform: AgentPlatformId,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<string>;
  authorizationHeaders(): Promise<Record<string, string>>;
}

export class NemoClawRunnerClient implements RunnerClient {
  constructor(
    private readonly baseUrlOverride?: string,
    private readonly tokenOverride?: string,
  ) {}

  private useRemoteProbe(): boolean {
    return (
      this.baseUrlOverride !== undefined &&
      !isEmbeddedRunnerUrl(this.baseUrlOverride)
    );
  }

  private async requestRemote<T>(
    path: string,
    init?: RequestInit,
    timeoutMs = 15_000,
  ): Promise<T> {
    const baseUrl = (this.baseUrlOverride ?? "").replace(/\/$/, "");
    const token =
      this.tokenOverride ??
      (await loadPlatformRuntimeConfiguration()).runner.token;
    if (!baseUrl || !token) {
      throw new Error(
        "Runner is not configured. Validate and save Runtime Connections in Platform Setting.",
      );
    }
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        ...init?.headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const payload = (await response.json()) as T | { error: string };
    if (!response.ok) {
      throw new Error(
        "error" in (payload as object)
          ? (payload as { error: string }).error
          : `Runner returned ${response.status}`,
      );
    }
    return payload as T;
  }

  createSandbox(
    input: CreateSandboxInput,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<RunnerSandbox> {
    if (this.useRemoteProbe()) {
      return this.requestRemote<RunnerSandbox>("/v1/sandboxes", {
        method: "POST",
        body: JSON.stringify({
          ...input,
          ...(runtimeTarget ? { runtimeTarget } : {}),
        }),
      });
    }
    return getLocalOpenShellRunner().createSandbox(input, runtimeTarget);
  }

  listObservedSandboxes(
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<Map<string, { name: string; phase: string }>> {
    if (this.useRemoteProbe()) {
      return Promise.resolve(new Map());
    }
    return getLocalOpenShellRunner().listObservedSandboxes(runtimeTarget);
  }

  getSandbox(
    name: string,
    agentPlatform: AgentPlatformId,
    runtimeTarget?: RunnerRuntimeTarget,
    servingMode?: HarnessServingMode,
    preObserved?: { name: string; phase: string } | null,
  ): Promise<RunnerSandbox> {
    if (this.useRemoteProbe()) {
      const query = new URLSearchParams({ agentPlatform });
      if (runtimeTarget) query.set("runtimeTarget", runtimeTarget.namespace);
      if (servingMode) query.set("servingMode", servingMode);
      return this.requestRemote<RunnerSandbox>(
        `/v1/sandboxes/${encodeURIComponent(name)}?${query}`,
      );
    }
    return getLocalOpenShellRunner().getSandbox(
      name,
      agentPlatform,
      runtimeTarget,
      servingMode,
      preObserved,
    );
  }

  getSandboxInteraction(
    name: string,
    agentPlatform: AgentPlatformId,
    subject: string,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<HttpEndpoint> {
    if (this.useRemoteProbe()) {
      const query = new URLSearchParams({ agentPlatform, subject });
      if (runtimeTarget) query.set("runtimeTarget", runtimeTarget.namespace);
      return this.requestRemote<HttpEndpoint>(
        `/v1/sandboxes/${encodeURIComponent(name)}/interaction?${query}`,
      );
    }
    return getLocalOpenShellRunner().getSandboxInteraction(
      name,
      agentPlatform,
      subject,
      runtimeTarget,
    );
  }

  async getSandboxAudit(
    name: string,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<SandboxAuditEvent[]> {
    if (this.useRemoteProbe()) {
      const query = new URLSearchParams();
      if (runtimeTarget) query.set("runtimeTarget", runtimeTarget.namespace);
      return (
        await this.requestRemote<{ data: SandboxAuditEvent[] }>(
          `/v1/sandboxes/${encodeURIComponent(name)}/audit${query.size ? `?${query}` : ""}`,
        )
      ).data;
    }
    return getLocalOpenShellRunner().getSandboxAudit(name, runtimeTarget);
  }

  reloadSandboxSkills(
    name: string,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<{ status: string; platform?: string; skills: string[]; restarted: boolean }> {
    return getLocalOpenShellRunner().reloadSandboxSkills(name, runtimeTarget);
  }

  destroySandbox(
    name: string,
    agentPlatform: AgentPlatformId,
    runtimeTarget?: RunnerRuntimeTarget,
    context?: { instanceId?: string; operationId?: string },
  ): Promise<RunnerSandbox> {
    if (this.useRemoteProbe()) {
      const query = new URLSearchParams({ agentPlatform });
      if (runtimeTarget) query.set("runtimeTarget", runtimeTarget.namespace);
      return this.requestRemote<RunnerSandbox>(
        `/v1/sandboxes/${encodeURIComponent(name)}?${query}`,
        { method: "DELETE" },
        90_000,
      );
    }
    return getLocalOpenShellRunner().destroySandbox(
      name,
      agentPlatform,
      runtimeTarget,
      context,
    );
  }

  getHealth(): Promise<RunnerHealth> {
    if (this.useRemoteProbe()) {
      return this.requestRemote<RunnerHealth>("/health");
    }
    return getLocalOpenShellRunner().getHealth();
  }

  async terminalWebSocketUrl(
    name: string,
    agentPlatform: AgentPlatformId,
    runtimeTarget?: RunnerRuntimeTarget,
  ): Promise<string> {
    const url = new URL(EMBEDDED_RUNNER_URL);
    url.protocol = "ws:";
    url.pathname = `/v1/sandboxes/${encodeURIComponent(name)}/terminal`;
    url.searchParams.set("agentPlatform", agentPlatform);
    if (runtimeTarget) {
      url.searchParams.set("runtimeTarget", runtimeTarget.namespace);
    }
    return url.toString();
  }

  async authorizationHeaders(): Promise<Record<string, string>> {
    return {};
  }
}
