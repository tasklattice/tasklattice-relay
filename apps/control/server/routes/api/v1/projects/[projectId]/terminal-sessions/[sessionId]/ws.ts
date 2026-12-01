import { parseTerminalClientMessage } from "@tali/contracts";
import { getLocalOpenShellRunner } from "@tali/runner";
import { defineWebSocketHandler } from "nitro";
import type { IPty } from "node-pty";
import type { InstanceService } from "../../../../../../../instances/instance-service";
import {
  createStructuredLogger,
  serializeError,
} from "../../../../../../../observability/structured-logger";
import { getInstanceServiceForProject } from "../../../../../../../services";
import {
  consumeTerminalSession,
  type TerminalSessionRecord,
} from "../../../../../../../terminal/terminal-sessions";

interface TerminalPeerContext {
  service: InstanceService;
  session: TerminalSessionRecord;
}

interface TerminalConnection {
  terminal?: IPty;
  pendingMessages: string[];
  closed: boolean;
  timeout: ReturnType<typeof setTimeout> | undefined;
}

const logger = createStructuredLogger("control-terminal");

const connections = new Map<string, TerminalConnection>();
const connectTimeoutMs = 15_000;

function clearConnectionTimeout(connection: TerminalConnection): void {
  if (!connection.timeout) return;
  clearTimeout(connection.timeout);
  connection.timeout = undefined;
}

function dispatchTerminalMessage(terminal: IPty, raw: string): void {
  const message = parseTerminalClientMessage(raw);
  if (message.type === "resize") {
    terminal.resize(message.cols, message.rows);
  } else if (message.type === "input") {
    terminal.write(message.data);
  }
}

export default defineWebSocketHandler({
  async upgrade(request) {
    const url = new URL(request.url);
    const segments = url.pathname.split("/");
    const sessionId = segments.at(-2) ?? "";
    const token = url.searchParams.get("token") ?? "";
    const session = consumeTerminalSession(sessionId, token);
    if (!session) {
      throw new Response("Invalid terminal session.", { status: 401 });
    }
    const projectId = decodeURIComponent(url.pathname.split("/")[4] ?? "");
    if (projectId !== session.projectId) {
      throw new Response("Invalid project context.", { status: 401 });
    }
    // Browser WebSocket clients cannot attach the Bearer header used by the
    // JSON API. The short-lived, single-use terminal token was issued only
    // after the caller passed Project authorization, so it is the capability
    // for this upgrade. Scope the service exclusively from that token rather
    // than trying to authenticate the WebSocket as a second HTTP request.
    const service = getInstanceServiceForProject(session.projectId);
    const agent = await service.get(session.agentId);
    if (!agent || agent.status !== "READY") {
      throw new Response(
        "Terminal is available only when the Agent is healthy and running.",
        { status: 409 },
      );
    }
    return { context: { service, session } };
  },
  async open(peer) {
    const { service, session } = peer.context as unknown as TerminalPeerContext;
    const connectionId = peer.id.slice(0, 8);
    logger.log("info", "terminal.connecting", {
      connectionId,
      sandboxName: session.sandboxName,
    });
    const connection: TerminalConnection = {
      pendingMessages: [],
      closed: false,
      timeout: undefined,
    };
    connections.set(peer.id, connection);
    connection.timeout = setTimeout(() => {
      if (connections.get(peer.id) !== connection) return;
      connection.closed = true;
      connections.delete(peer.id);
      logger.log("error", "terminal.connect_timeout", {
        connectionId,
        timeoutMs: connectTimeoutMs,
      });
      peer.send(
        "\r\nUnable to open the runtime terminal before the connection timeout.\r\n",
      );
      peer.close(1011, "Runtime terminal connection timed out");
      try {
        connection.terminal?.kill();
      } catch {
        // PTY may already have exited.
      }
    }, connectTimeoutMs);

    try {
      const target = await service.runnerRuntimeTarget();
      const terminal = await getLocalOpenShellRunner().spawnTerminal(
        session.sandboxName,
        session.agentPlatform,
        target,
      );
      if (connection.closed || connections.get(peer.id) !== connection) {
        try {
          terminal.kill();
        } catch {
          // Ignore cleanup errors.
        }
        return;
      }

      connection.terminal = terminal;
      logger.log("info", "terminal.connected", { connectionId });

      let receivedOutput = false;
      terminal.onData((data) => {
        if (!receivedOutput) {
          receivedOutput = true;
          clearConnectionTimeout(connection);
        }
        if (!connection.closed) {
          peer.send(data);
        }
      });

      terminal.onExit(({ exitCode }) => {
        clearConnectionTimeout(connection);
        connection.closed = true;
        connections.delete(peer.id);
        logger.log(exitCode === 0 ? "info" : "warning", "terminal.exited", {
          connectionId,
          exitCode,
        });
        peer.close(1000, `Terminal exited ${exitCode}`);
      });

      peer.send(
        `Connected to OpenShell runtime ${session.sandboxName}\r\n` +
          `Opening the ${session.agentPlatform} TUI inside the Sandbox…\r\n`,
      );
      clearConnectionTimeout(connection);

      for (const raw of connection.pendingMessages.splice(0)) {
        dispatchTerminalMessage(terminal, raw);
      }
    } catch (error) {
      if (connections.get(peer.id) !== connection) return;
      clearConnectionTimeout(connection);
      connection.closed = true;
      connections.delete(peer.id);
      logger.log("error", "terminal.connect_failed", {
        connectionId,
        ...serializeError(error),
      });
      peer.send(
        `Unable to allocate Agent terminal: ${error instanceof Error ? error.message : "unknown error"}\r\n`,
      );
      peer.close(1011, "Runtime terminal unavailable");
    }
  },
  message(peer, message) {
    const connection = connections.get(peer.id);
    if (!connection || connection.closed) return;
    const raw = message.text();
    if (!connection.terminal) {
      connection.pendingMessages.push(raw);
      return;
    }
    dispatchTerminalMessage(connection.terminal, raw);
  },
  close(peer) {
    const connection = connections.get(peer.id);
    if (!connection) return;
    connection.closed = true;
    clearConnectionTimeout(connection);
    connections.delete(peer.id);
    try {
      connection.terminal?.kill();
    } catch {
      // PTY may already have exited on its own.
    }
  },
});
