import { getRunnerConfig, setRunnerConfigForTests } from "./runner-config.js";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  encodeTerminalResize,
  parseTerminalClientMessage,
} from "@tali/contracts";
import { getAgentPlatformRuntime } from "./agent-platform.js";
import {
  composeOpenShellInferencePolicy,
  inferenceProviderCreateCommand,
  isOpenShellProviderAttachedError,
  isOpenShellWorkspaceNotFoundError,
  openShellLiteLlmProfileApplyArguments,
  openShellLiteLlmProfileExportArguments,
  openShellRuntimeBridgeProfileApplyArguments,
  openShellRuntimeBridgeProfileExportArguments,
  openShellHermesWebUiProbeArguments,
  openShellHermesWebUiSecretArguments,
  openShellNemoClawProbeArguments,
  openShellAuditArguments,
  openShellSandboxCreateArguments,
  openShellSandboxMainCommand,
  openShellRuntimeBridgeProviderName,
  openShellTerminalArguments,
  openShellWebUiOrigin,
  openShellWebUiServiceArguments,
  openShellWorkspace,
  openShellWorkspaceAdminArguments,
  parseOpenShellServiceUrl,
  parseOpenShellAuditLog,
  runTelemetryEnvironmentFile,
  runtimeBridgeProviderCreateCommand,
  taliLiteLlmProviderProfile,
  taliLiteLlmProviderProfileId,
  taliRuntimeBridgeProviderProfile,
  taliRuntimeBridgeProviderProfileId,
  tokenizedHermesDashboardUrl,
} from "./openshell.js";

describe("OpenShell Kubernetes command contract", () => {
  const input = {
    name: "tali-research-a1b2c3d4",
    agentPlatform: "hermes" as const,
    providerName: "DeepSeek",
    model: "tali/provider/deepseek-chat",
    inferenceEndpoint: "http://tali-litellm:4000/v1",
    systemPrompt: "You are a research agent.",
    apiKey: "database-secret-value",
    instanceId: "11111111-1111-4111-8111-111111111111",
    runTelemetry: {
      endpoint: "http://tali-control:8080/api/internal/run-events",
      token: "test-run-telemetry-token-with-safe-length",
    },
  };

  it("passes the virtual key through the Provider environment only", () => {
    const command = inferenceProviderCreateCommand(input);
    expect(command.args.join(" ")).not.toContain("database-secret-value");
    expect(command.args).toContain(taliLiteLlmProviderProfileId);
    expect(command.args).toContain("OPENAI_API_KEY");
    expect(command.args).toContain("TALI_RUN_TELEMETRY_TOKEN");
    expect(command.args).toContain("OPENAI_BASE_URL=http://tali-litellm:4000/v1");
    expect(command.env.OPENAI_API_KEY).toBe("database-secret-value");
    expect(command.env.TALI_RUN_TELEMETRY_TOKEN).toBe(
      "test-run-telemetry-token-with-safe-length",
    );
  });

  it("keeps the shared LiteLLM Provider profile in platform scope", () => {
    expect(openShellLiteLlmProfileExportArguments().slice(-5)).toEqual([
      "provider",
      "profile",
      "export",
      "--global",
      taliLiteLlmProviderProfileId,
    ]);
    expect(
      openShellLiteLlmProfileApplyArguments("/tmp/tali-litellm.yaml"),
    ).toContain("--global");
    expect(
      openShellLiteLlmProfileApplyArguments(
        "/tmp/tali-litellm.yaml",
        1,
      ),
    ).toContain("--global");
  });

  it("defines a separate Runtime Bridge Provider without putting its token in argv", () => {
    const runtimeBridgeUrl =
      "http://tali-agent-runtime-bridge.tp-abcdefghijklm.svc.cluster.local:8080";
    const bridgeInput = {
      ...input,
      projectRuntimeBridgeToken: "tali_prc_v1.test-payload.test-signature",
    };
    const command = runtimeBridgeProviderCreateCommand(
      bridgeInput,
      runtimeBridgeUrl,
      { workspace: "tp-abcdefghijklm" },
    );
    const profile = taliRuntimeBridgeProviderProfile(runtimeBridgeUrl);

    expect(command.args).toContain(taliRuntimeBridgeProviderProfileId);
    expect(command.args).toContain("TALI_PROJECT_RUNTIME_BRIDGE_TOKEN");
    expect(command.args).not.toContain("TALI_DURABLE_MEMORY_TOKEN");
    expect(command.args.join(" ")).not.toContain(
      "tali_prc_v1.test-payload.test-signature",
    );
    expect(command.env.TALI_PROJECT_RUNTIME_BRIDGE_TOKEN).toBe(
      "tali_prc_v1.test-payload.test-signature",
    );
    expect(profile).toContain("id: tali-runtime-bridge");
    expect(profile).toContain("inference_capable: false");
    expect(profile).not.toContain("TALI_DURABLE_MEMORY_TOKEN");
    expect(openShellRuntimeBridgeProfileExportArguments()).toContain("--global");
    expect(openShellRuntimeBridgeProfileApplyArguments("/tmp/bridge.yaml"))
      .toContain("--global");
  });

  it("recognizes the transient Provider attachment conflict during deletion", () => {
    expect(
      isOpenShellProviderAttachedError(
        "provider 'tali-instance' is attached to sandbox(es): tali-instance",
      ),
    ).toBe(true);
    expect(
      isOpenShellProviderAttachedError("provider 'tali-instance' not found"),
    ).toBe(false);
  });

  it("recognizes a missing routed workspace during the first Agent lookup", () => {
    expect(
      isOpenShellWorkspaceNotFoundError(
        "code: 'Some requested entity was not found', message: \"workspace 'tp-abcdefghijklm' not found\"",
      ),
    ).toBe(true);
    expect(isOpenShellWorkspaceNotFoundError("sandbox not found")).toBe(false);
  });

  it("defines LiteLLM credential injection for every Agent runtime", () => {
    const profile = taliLiteLlmProviderProfile(
      "http://tali-litellm.tali-sandboxes.svc.cluster.local:4000/v1",
    );

    expect(profile).toContain("id: tali-litellm");
    expect(profile).toContain("env_vars:\n      - OPENAI_API_KEY");
    expect(profile).toContain("- TALI_RUN_TELEMETRY_TOKEN");
    expect(profile).toContain("auth_style: bearer");
    expect(profile).toContain("header_name: authorization");
    expect(profile).toContain(
      "host: tali-litellm.tali-sandboxes.svc.cluster.local",
    );
    expect(profile).toContain("port: 4000");
    expect(profile).toContain("access: full");
    expect(profile).toContain("allowed_ips:");
    expect(profile).toContain("- 192.168.0.0/16");
    expect(profile).toContain("- /usr/local/bin/node");
    expect(profile).toContain("- /opt/fabric/bin/python");
    expect(profile).toContain("- /usr/local/bin/python3.*");
  });

  it("creates a managed Pod-backed sandbox with a persistent canonical command", () => {
    const args = openShellSandboxCreateArguments(
      input,
      "/tmp/AGENTS.md",
      "/tmp/tali-nemoclaw-start",
      "/tmp/openshell-policy.yaml",
      "/tmp/tali-run-telemetry.env",
    );
    expect(args).toContain("ghcr.io/tasklattice/tali-agent-hermes:dev");
    expect(args).toContain("tali.ai/managed=true");
    expect(args).toContain("tali.io/runtime-provider=nemoclaw");
    expect(args).toContain("tali.io/nemoclaw-version=0.1.0-rc.7");
    const command = args.slice(args.indexOf("--") + 1);
    const startup = Buffer.from(command.slice(4).join(""), "base64").toString("utf8");
    expect(args).not.toContain("--upload");
    expect(startup).toContain("/sandbox/tali/AGENTS.md");
    expect(startup).toContain("/tmp/tali-nemoclaw-start");
    expect(args).toContain("tali-research-a1b2c3d4");
    expect(startup).toContain("/tmp/tali-run-telemetry.env");
    expect(args.join(" ")).not.toContain("test-run-telemetry-token-with-safe-length");
    expect(runTelemetryEnvironmentFile(input)).not.toContain(
      "test-run-telemetry-token-with-safe-length",
    );
    expect(runTelemetryEnvironmentFile(input)).not.toContain(
      "TALI_RUN_TELEMETRY_TOKEN",
    );
    expect(args).toContain("--policy");
    expect(args).toContain("/tmp/openshell-policy.yaml");
    expect(args).not.toContain(
      "HERMES_LAZY_INSTALL_TARGET=/sandbox/.hermes/lazy-packages",
    );
    expect(args).toContain("1");
    expect(args).toContain("2Gi");
    expect(command.slice(0, 2)).toEqual(["/bin/bash", "-c"]);
    expect(command[3]).toBe("tali-nemoclaw-start");
  });

  it("restarts the canonical bootstrap without re-seeding instructions", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tali-main-process-"));
    try {
      const path = join(directory, "AGENTS.md");
      const prompt = "中文🙂 $(exit 99) `exit 99`".repeat(800);
      const command = openShellSandboxMainCommand(path, prompt, "printf 'ready'");
      expect(command.every((arg) => Buffer.byteLength(arg) <= 32768)).toBe(true);
      expect(execFileSync(command[0]!, command.slice(1), { encoding: "utf8" })).toBe("ready");
      expect(await readFile(path, "utf8")).toBe(prompt);
      await writeFile(path, "Agent-edited instructions");
      expect(execFileSync(command[0]!, command.slice(1), { encoding: "utf8" })).toBe("ready");
      expect(await readFile(path, "utf8")).toBe("Agent-edited instructions");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("normalizes a release-tag NemoClaw version in the Sandbox label", () => {
    getRunnerConfig().openshell.nemoclawVersion = "v0.1.0-rc.7";
    try {
      const args = openShellSandboxCreateArguments(
        input,
        "/tmp/AGENTS.md",
        "/tmp/tali-nemoclaw-start",
        "/tmp/openshell-policy.yaml",
      );

      expect(args).toContain("tali.io/nemoclaw-version=0.1.0-rc.7");
      expect(args).not.toContain("tali.io/nemoclaw-version=v0.1.0-rc.7");
    } finally {
      vi.unstubAllEnvs();
    }
  });


  it("applies platform resource overrides only to newly created Sandboxes", () => {
    const args = openShellSandboxCreateArguments(
      {
        ...input,
        sandboxResources: { cpu: "1500m", memory: "4Gi" },
      },
      "/tmp/AGENTS.md",
      "/tmp/tali-nemoclaw-start",
      "/tmp/openshell-policy.yaml",
    );

    expect(args[args.indexOf("--cpu") + 1]).toBe("1500m");
    expect(args[args.indexOf("--memory") + 1]).toBe("4Gi");
  });

  it("uses the official Kubernetes driver config for separate CPU request and limit", () => {
    getRunnerConfig().openshell.sandbox.cpu = "1";
    getRunnerConfig().openshell.sandbox.cpuRequest = "500m";
    getRunnerConfig().openshell.sandbox.memory = "2Gi";
    getRunnerConfig().openshell.sandbox.memoryRequest = undefined;
    const args = openShellSandboxCreateArguments(
      input,
      "/tmp/AGENTS.md",
      "/tmp/tali-nemoclaw-start",
      "/tmp/openshell-policy.yaml",
    );

    expect(args).not.toContain("--cpu");
    expect(args).not.toContain("--memory");
    expect(
      JSON.parse(args[args.indexOf("--driver-config-json") + 1] ?? "null"),
    ).toEqual({
      kubernetes: {
        containers: {
          agent: {
            resources: {
              limits: { cpu: "1", memory: "2Gi" },
              requests: { cpu: "500m", memory: "2Gi" },
            },
          },
        },
      },
    });
    vi.unstubAllEnvs();
  });

  it.each([undefined, "250m"])("keeps memory requests separate from platform limits (CPU request: %s)", (cpuRequest) => {
    getRunnerConfig().openshell.sandbox.cpuRequest = cpuRequest;
    getRunnerConfig().openshell.sandbox.memoryRequest = "128Mi";
    const args = openShellSandboxCreateArguments(
      { ...input, sandboxResources: { cpu: "1500m", memory: "4Gi" } },
      "/tmp/AGENTS.md",
      "/tmp/tali-nemoclaw-start",
      "/tmp/openshell-policy.yaml",
    );

    // When driver resources are used, pass complete CPU and memory limits/requests
    // so OpenShell never drops one dimension during container resource merging.
    expect(args).not.toContain("--memory");
    expect(args).not.toContain("--cpu");
    const resources = JSON.parse(args[args.indexOf("--driver-config-json") + 1]!)
      .kubernetes.containers.agent.resources;
    expect(resources).toEqual({
      limits: { cpu: "1500m", memory: "4Gi" },
      requests: { cpu: cpuRequest ?? "1500m", memory: "128Mi" },
    });
  });

  it("leaves inference routing to the attached Provider profile", () => {
    const policy = composeOpenShellInferencePolicy(
      "version: 1\nnetwork_policies:\n  github:\n    name: github\n  tali_inference_gateway:\n    name: legacy\n",
      "http://tali-litellm.tali-sandboxes.svc.cluster.local:4000/v1",
      "hermes",
    );

    expect(policy).toContain("github:");
    expect(policy).not.toContain("tali_inference_gateway:");
    expect(policy).not.toContain("tali-litellm");
  });

  it("allows the Hermes runtime to post lifecycle telemetry", () => {
    const policy = composeOpenShellInferencePolicy(
      "version: 1\n",
      "https://inference.example.com/v1",
      "hermes",
      "http://tali-control.tali.svc.cluster.local:38080/api/internal/run-events",
    );

    expect(policy).not.toContain("tali_run_telemetry:");
    const profile = taliLiteLlmProviderProfile("https://inference.example.com/v1", undefined, undefined,
      "http://tali-control.tali.svc.cluster.local:38080/api/internal/run-events");
    expect(profile).toContain("host: tali-control.tali.svc.cluster.local");
    expect(profile).toContain("/opt/fabric/bin/python");
    expect(profile).toContain("run_telemetry_token");
    expect(policy).not.toContain("/usr/bin/curl");
  });

  it("allows Hermes to allocate nested PTYs through the devpts mount", () => {
    const policy = composeOpenShellInferencePolicy(
      "version: 1\nfilesystem_policy:\n  read_write:\n    - /sandbox\n    - /tmp\n    - /dev/null\n",
      "https://inference.example.com/v1",
      "hermes",
    );

    expect(policy).toContain("- /dev/pts");
    expect(policy).not.toContain("/dev/ptmx");
    expect(policy.match(/- \/dev\/pts/g)).toHaveLength(1);
  });

  it("leaves Runtime Bridge routing to its attached Provider profile", () => {
    const policy = composeOpenShellInferencePolicy(
      "version: 1\n",
      "https://inference.example.com/v1",
      "hermes",
      undefined,
      "http://tali-agent-runtime-bridge.tp-abcdefghijklm.svc.cluster.local:8080",
    );

    expect(policy).toContain("version: 1\n");
    expect(policy).toContain("- /dev/pts");
    expect(policy).not.toContain("network_policies:");
  });

  it("allows only the runtime binary to post lifecycle telemetry to Control", () => {
    const policy = composeOpenShellInferencePolicy(
      "version: 1\n",
      "http://tali-litellm:4000/v1",
      "hermes",
      "http://tali-control.tali.svc.cluster.local:38080/api/internal/run-events",
    );

    expect(policy).not.toContain("tali_run_telemetry:");
    const profile = taliLiteLlmProviderProfile("http://tali-litellm:4000/v1", undefined, undefined,
      "http://tali-control.tali.svc.cluster.local:38080/api/internal/run-events");
    expect(profile).toContain("host: tali-control.tali.svc.cluster.local");
    expect(profile).toContain("port: 38080");
    expect(profile).toContain("/usr/local/bin/node");
    expect(profile).not.toContain("/usr/bin/curl");
    expect(policy).not.toContain("/usr/bin/curl");
  });

  it("reads and parses OpenShell OCSF policy decisions", () => {
    expect(openShellAuditArguments(input.name).slice(-6)).toEqual([
      "logs",
      input.name,
      "--source",
      "sandbox",
      "--since",
      "24h",
    ]);
    const events = parseOpenShellAuditLog(
      "[1775014132.118] [sandbox] [OCSF ] [ocsf] NET:OPEN [INFO] ALLOWED /usr/bin/curl(58) -> api.github.com:443 [policy:github_api engine:opa]\n" +
      "[1775014132.690] [sandbox] [OCSF ] [ocsf] NET:OPEN [MED] DENIED /usr/bin/curl(64) -> httpbin.org:443 [policy:- engine:opa] [reason:no matching policy]\n" +
      "[1775014113.058] [sandbox] [INFO ] [openshell_sandbox] Starting sandbox\n",
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      category: "NET:OPEN",
      severity: "MED",
      decision: "DENIED",
    });
    expect(events[1]).toMatchObject({
      decision: "ALLOWED",
      policy: "github_api",
    });
  });

  it("only marks the runtime healthy after the NemoClaw gateway responds", () => {
    const args = openShellNemoClawProbeArguments(
      input.name,
      input.agentPlatform,
    );
    expect(args).toContain(input.name);
    expect(args.at(-1)).toBe("/usr/local/bin/tali-fabric check");
  });

  it("opens only the Gateway-backed Hermes TUI", () => {
    const args = openShellTerminalArguments(input.name, input.agentPlatform);
    expect(args).toContain(input.name);
    expect(args).toContain("--tty");
    expect(args).toContain("--timeout");
    expect(args).toContain("TERM=xterm-256color");
    expect(args.at(-1)).toBe("exec /usr/local/bin/tali-fabric terminal");
    expect(args.at(-1)).not.toContain("--local");
    expect(args.at(-1)).not.toContain("/bin/bash -l");
  });








  it("exposes the NemoClaw Web UI as a named OpenShell service", () => {
    expect(openShellWebUiServiceArguments(input.name, "expose").slice(-5)).toEqual([
      "service",
      "expose",
      input.name,
      "18789",
      "webui",
    ]);
    expect(openShellWebUiServiceArguments(input.name, "get").slice(-4)).toEqual([
      "service",
      "get",
      input.name,
      "webui",
    ]);
    expect(openShellWebUiServiceArguments(input.name, "delete").slice(-4)).toEqual([
      "service",
      "delete",
      input.name,
      "webui",
    ]);
  });

  it("extracts the browser endpoint from colored OpenShell output", () => {
    expect(
      parseOpenShellServiceUrl(
        "URL: \u001b[36mhttp://default--sandbox--webui.openshell.localhost:8080/\u001b[39m\n",
      ),
    ).toBe("http://default--sandbox--webui.openshell.localhost:8080/");
    expect(parseOpenShellServiceUrl("service endpoint not found")).toBeUndefined();
  });


  it("uses and validates the OpenShell workspace in routed origins", () => {
    getRunnerConfig().openshell.workspace = "team-a";
    expect(openShellWorkspace()).toBe("team-a");
    expect(openShellWebUiOrigin("sandbox-a")).toBe(
      "http://team-a--sandbox-a--webui.openshell.localhost:8080",
    );

    getRunnerConfig().openshell.workspace = "team--a";
    expect(() => openShellWorkspace()).toThrow("OPENSHELL_WORKSPACE");
    vi.unstubAllEnvs();
  });

  it("initializes a routed workspace through the bootstrapped default scope", () => {
    const target = {
      gatewayEndpoint:
        "http://openshell-tp-abcdefghijklm.tp-abcdefghijklm.svc.cluster.local:8080",
      serviceBaseUrl: "http://openshell.localhost:8080",
      workspace: "tp-abcdefghijklm",
    };
    expect(
      openShellWorkspaceAdminArguments([
        "workspace",
        "create",
        "--name",
        target.workspace,
      ], target),
    ).toEqual([
      "--gateway-endpoint",
      target.gatewayEndpoint,
      "--workspace",
      "default",
      "workspace",
      "create",
      "--name",
      target.workspace,
    ]);
  });

  it("issues a short-lived user-scoped Hermes dashboard access token", () => {
    const endpoint = "https://tali-hermes--webui.example.test/";
    const tokenized = new URL(tokenizedHermesDashboardUrl(
      endpoint,
      "a-safe-instance-secret-with-more-than-32-bytes",
      "local-admin@example.test",
      Date.parse("2026-08-13T00:00:00.000Z"),
      "one-time-nonce",
    ));
    const token = tokenized.searchParams.get("access_token");
    expect(token).toBeTruthy();
    const [encodedPayload, signature] = token!.split(".");
    const payload = JSON.parse(
      Buffer.from(encodedPayload!, "base64url").toString("utf8"),
    );
    expect(payload).toMatchObject({
      aud: "tali-hermes-dashboard",
      exp: 1786579500,
      iat: 1786579200,
      jti: "one-time-nonce",
      typ: "access",
    });
    expect(payload.sub).not.toContain("local-admin");
    expect(signature).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(openShellHermesWebUiSecretArguments(input.name).at(-1)).toContain(
      "/tmp/tali-hermes-webui-secret",
    );
    expect(openShellHermesWebUiProbeArguments(input.name).at(-1)).toContain(
      "/__tali/health",
    );
    expect(openShellHermesWebUiProbeArguments(input.name).at(-1)).toContain(
      "http://127.0.0.1:18790/",
    );
  });

  it("round-trips bounded browser terminal resize messages", () => {
    expect(
      parseTerminalClientMessage(
        encodeTerminalResize({ cols: 120, rows: 36 }),
      ),
    ).toEqual({ type: "resize", cols: 120, rows: 36 });
    expect(parseTerminalClientMessage("plain terminal input")).toEqual({
      type: "input",
      data: "plain terminal input",
    });
    expect(parseTerminalClientMessage("\u0000TALI_RESIZE:120:36:1")).toEqual({
      type: "invalid-control",
    });
    expect(
      parseTerminalClientMessage(encodeTerminalResize({ cols: 2, rows: 1 })),
    ).toEqual({ type: "resize", cols: 2, rows: 1 });
    expect(
      parseTerminalClientMessage(encodeTerminalResize({ cols: 0, rows: 0 })),
    ).toEqual({ type: "invalid-control" });
  });
});

afterEach(() => setRunnerConfigForTests());
