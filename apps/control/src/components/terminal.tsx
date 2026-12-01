import "@xterm/xterm/css/xterm.css";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from "react";
import { encodeTerminalResize, type AgentPlatformId } from "@tali/contracts";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import { api } from "@/lib/api";
import {
  acquireTerminalSession,
  releaseTerminalSession,
  resetTerminalSession,
  type TerminalSession,
  type TerminalSessionEvent,
} from "@/lib/terminal-session";
import { getAgentPlatformPresentation } from "@/lib/agent-platforms";

function errorMessage(reason: unknown): string {
  return reason instanceof Error ? reason.message : "Terminal unavailable.";
}

export type TerminalConnectionState =
  | "connecting"
  | "connected"
  | "closed"
  | "error";

export interface TerminalConnectionSnapshot {
  state: TerminalConnectionState;
  message?: string;
}

export interface AgentTerminalHandle {
  clear: () => void;
  clearSearch: () => void;
  copySelection: () => Promise<boolean>;
  findNext: (query: string, caseSensitive?: boolean) => boolean;
  findPrevious: (query: string, caseSensitive?: boolean) => boolean;
  fit: () => void;
  focus: () => void;
  hasSelection: () => boolean;
  pasteText: (text: string) => void;
  selectAll: () => void;
}

export interface AgentTerminalProps {
  active?: boolean;
  agentId: string;
  agentPlatform: AgentPlatformId;
  fontSize?: number;
  onConnectionChange: (snapshot: TerminalConnectionSnapshot) => void;
  onContextMenu?: (event: React.MouseEvent<HTMLDivElement>) => void;
  onRequestSearch?: () => void;
  reconnectAttempt: number;
  sessionId?: string;
  targetId: string;
  targetLabel: string;
}

const TERMINAL_THEME = {
  background: "#0b0f0e",
  foreground: "#e4ebe7",
  cursor: "#b9f45a",
  cursorAccent: "#0b0f0e",
  selectionBackground: "#365314b3",
  selectionInactiveBackground: "#36531466",
  black: "#181d1b",
  red: "#f87171",
  green: "#4ade80",
  yellow: "#facc15",
  blue: "#60a5fa",
  magenta: "#c084fc",
  cyan: "#22d3ee",
  white: "#e4ebe7",
  brightBlack: "#64746e",
  brightRed: "#fca5a5",
  brightGreen: "#86efac",
  brightYellow: "#fde047",
  brightBlue: "#93c5fd",
  brightMagenta: "#d8b4fe",
  brightCyan: "#67e8f9",
  brightWhite: "#ffffff",
} as const;

const SEARCH_DECORATIONS = {
  matchBackground: "#854d0e",
  matchBorder: "#eab308",
  matchOverviewRuler: "#eab308",
  activeMatchBackground: "#b9f45a",
  activeMatchBorder: "#ecfccb",
  activeMatchColorOverviewRuler: "#b9f45a",
} as const;

export const AgentTerminal = forwardRef<AgentTerminalHandle, AgentTerminalProps>(
  function AgentTerminal(
    {
      active = true,
      agentId,
      agentPlatform,
      fontSize = 13,
      onConnectionChange,
      onContextMenu,
      onRequestSearch,
      reconnectAttempt,
      sessionId = "main",
      targetId,
      targetLabel,
    },
    ref,
  ) {
    const platform = getAgentPlatformPresentation(agentPlatform);
    const container = useRef<HTMLDivElement>(null);
    const terminalRef = useRef<Terminal | null>(null);
    const fitAddonRef = useRef<FitAddon | null>(null);
    const searchAddonRef = useRef<SearchAddon | null>(null);
    const sessionRef = useRef<TerminalSession | null>(null);
    const connectionChange = useRef(onConnectionChange);
    const requestSearch = useRef(onRequestSearch);

    useEffect(() => {
      connectionChange.current = onConnectionChange;
    }, [onConnectionChange]);

    useEffect(() => {
      requestSearch.current = onRequestSearch;
    }, [onRequestSearch]);

    useImperativeHandle(
      ref,
      () => ({
        clear: () => {
          terminalRef.current?.clear();
        },
        clearSearch: () => {
          searchAddonRef.current?.clearDecorations();
        },
        copySelection: async () => {
          const text = terminalRef.current?.getSelection() ?? "";
          if (!text) return false;
          try {
            await navigator.clipboard.writeText(text);
            terminalRef.current?.clearSelection();
            return true;
          } catch {
            return false;
          }
        },
        findNext: (query: string, caseSensitive = false) => {
          if (!query || !searchAddonRef.current) return false;
          return searchAddonRef.current.findNext(query, {
            caseSensitive,
            decorations: SEARCH_DECORATIONS,
          });
        },
        findPrevious: (query: string, caseSensitive = false) => {
          if (!query || !searchAddonRef.current) return false;
          return searchAddonRef.current.findPrevious(query, {
            caseSensitive,
            decorations: SEARCH_DECORATIONS,
          });
        },
        fit: () => {
          const host = container.current;
          if (!host || host.clientWidth < 16 || host.clientHeight < 16) return;
          try {
            fitAddonRef.current?.fit();
          } catch {
            // Ignore transient layout measurements while animating.
          }
        },
        focus: () => {
          terminalRef.current?.focus();
        },
        hasSelection: () => Boolean(terminalRef.current?.hasSelection()),
        pasteText: (text: string) => {
          if (!text) return;
          if (terminalRef.current) {
            terminalRef.current.paste(text);
          } else if (sessionRef.current?.socket.readyState === WebSocket.OPEN) {
            sessionRef.current.socket.send(text);
          }
        },
        selectAll: () => {
          terminalRef.current?.selectAll();
        },
      }),
      [],
    );

    useEffect(() => {
      const terminal = terminalRef.current;
      if (!terminal) return;
      terminal.options.fontSize = fontSize;
      const host = container.current;
      if (host && host.clientWidth >= 16 && host.clientHeight >= 16) {
        try {
          fitAddonRef.current?.fit();
        } catch {
          // Ignore transient resize errors.
        }
      }
    }, [fontSize]);

    useEffect(() => {
      if (!active) return;
      const frame = window.requestAnimationFrame(() => {
        const host = container.current;
        if (host && host.clientWidth >= 16 && host.clientHeight >= 16) {
          try {
            fitAddonRef.current?.fit();
          } catch {
            // Ignore transient layout errors.
          }
        }
        terminalRef.current?.focus();
      });
      return () => window.cancelAnimationFrame(frame);
    }, [active]);

    useEffect(() => {
      const host = container.current;
      if (!host) return;
      const sessionKey = `agent/${agentId}/${targetId}/${sessionId}`;
      if (reconnectAttempt > 0) resetTerminalSession(sessionKey);
      connectionChange.current({ state: "connecting" });

      let disposed = false;
      let terminal: Terminal | undefined;
      let session: TerminalSession | undefined;
      let sessionListener: ((event: TerminalSessionEvent) => void) | undefined;
      let inputSubscription: { dispose: () => void } | undefined;
      let resizeSubscription: { dispose: () => void } | undefined;
      let webglAddon: WebglAddon | undefined;
      let resizeObserver: ResizeObserver | undefined;
      let resizeFrame: number | undefined;
      let connectionTimer: number | undefined;
      let receivedOutput = false;
      let latestResize: string | undefined;
      let lastSentResize: string | undefined;

      const notify = (snapshot: TerminalConnectionSnapshot) => {
        if (!disposed) connectionChange.current(snapshot);
      };
      const clearConnectionTimer = () => {
        if (connectionTimer === undefined) return;
        window.clearTimeout(connectionTimer);
        connectionTimer = undefined;
      };
      const sendLatestResize = (force = false) => {
        if (
          !latestResize ||
          !session ||
          session.socket.readyState !== WebSocket.OPEN ||
          (!force && latestResize === lastSentResize)
        )
          return;
        session.socket.send(latestResize);
        lastSentResize = latestResize;
      };

      const start = async () => {
        try {
          const openedTerminal = new Terminal({
            allowProposedApi: true,
            convertEol: false,
            cursorBlink: true,
            cursorStyle: "block",
            fontFamily:
              '"SFMono-Regular", "JetBrains Mono", Menlo, Monaco, Consolas, "Cascadia Code", monospace',
            fontSize,
            lineHeight: 1.2,
            macOptionIsMeta: true,
            scrollback: 5_000,
            theme: TERMINAL_THEME,
          });
          terminal = openedTerminal;
          terminalRef.current = openedTerminal;

          const fit = new FitAddon();
          const search = new SearchAddon();
          const webLinks = new WebLinksAddon((_event, uri) => {
            window.open(uri, "_blank", "noopener,noreferrer");
          });
          const unicode11 = new Unicode11Addon();

          openedTerminal.loadAddon(fit);
          openedTerminal.loadAddon(search);
          openedTerminal.loadAddon(webLinks);
          openedTerminal.loadAddon(unicode11);
          openedTerminal.unicode.activeVersion = "11";

          fitAddonRef.current = fit;
          searchAddonRef.current = search;

          openedTerminal.open(host);

          try {
            const webgl = new WebglAddon();
            webgl.onContextLoss(() => {
              webgl.dispose();
              if (webglAddon === webgl) webglAddon = undefined;
            });
            openedTerminal.loadAddon(webgl);
            webglAddon = webgl;
          } catch {
            // Fall back cleanly to xterm's standard DOM renderer when WebGL is unavailable.
          }

          openedTerminal.attachCustomKeyEventHandler((event) => {
            if (event.type !== "keydown") return true;
            const mod = event.metaKey || event.ctrlKey;
            if (event.ctrlKey && !event.metaKey && !event.altKey && event.key === "`") {
              return false;
            }
            if (mod && !event.shiftKey && event.key.toLowerCase() === "f") {
              event.preventDefault();
              requestSearch.current?.();
              return false;
            }
            if (mod && !event.shiftKey && event.key.toLowerCase() === "k") {
              event.preventDefault();
              openedTerminal.clear();
              return false;
            }
            if (mod && event.key.toLowerCase() === "c" && openedTerminal.hasSelection()) {
              const selected = openedTerminal.getSelection();
              if (selected) {
                event.preventDefault();
                void navigator.clipboard.writeText(selected).catch(() => {});
                openedTerminal.clearSelection();
                return false;
              }
            }
            return true;
          });

          host.setAttribute(
            "aria-label",
            `Interactive ${platform.name} terminal for ${targetLabel}`,
          );

          inputSubscription = openedTerminal.onData((data) => {
            if (session?.socket.readyState === WebSocket.OPEN)
              session.socket.send(data);
          });
          resizeSubscription = openedTerminal.onResize(({ cols, rows }) => {
            latestResize = encodeTerminalResize({ cols, rows });
            sendLatestResize();
          });

          const safeFit = () => {
            if (disposed || host.clientWidth < 16 || host.clientHeight < 16) return;
            try {
              fit.fit();
            } catch {
              // Ignore transient resize measurements.
            }
          };

          safeFit();
          latestResize = encodeTerminalResize({
            cols: openedTerminal.cols,
            rows: openedTerminal.rows,
          });

          resizeObserver = new ResizeObserver(() => {
            if (resizeFrame !== undefined) window.cancelAnimationFrame(resizeFrame);
            resizeFrame = window.requestAnimationFrame(() => {
              resizeFrame = undefined;
              safeFit();
            });
          });
          resizeObserver.observe(host);

          connectionTimer = window.setTimeout(() => {
            if (disposed || receivedOutput) return;
            notify({ state: "error", message: "Terminal connection timed out." });
            if (
              session?.socket.readyState === WebSocket.OPEN ||
              session?.socket.readyState === WebSocket.CONNECTING
            )
              session.socket.close(4000, "terminal connection timed out");
          }, 15_000);

          session = await acquireTerminalSession(sessionKey, async () => {
            const created = await api.createTerminalSession(agentId, targetId);
            const protocol = location.protocol === "https:" ? "wss:" : "ws:";
            return `${protocol}//${location.host}${created.websocketUrl}`;
          });
          sessionRef.current = session;
          if (disposed) {
            releaseTerminalSession(sessionKey);
            return;
          }

          sessionListener = (event) => {
            if (disposed) return;
            switch (event.type) {
              case "open":
                safeFit();
                sendLatestResize(true);
                openedTerminal.focus();
                break;
              case "message":
                if (!receivedOutput) {
                  receivedOutput = true;
                  clearConnectionTimer();
                  notify({ state: "connected" });
                }
                openedTerminal.write(event.data);
                break;
              case "close":
                clearConnectionTimer();
                notify({
                  state: "closed",
                  ...(event.event.reason ? { message: event.event.reason } : {}),
                });
                break;
              case "error":
                clearConnectionTimer();
                notify({
                  state: "error",
                  message: "Unable to connect to the Agent terminal.",
                });
            }
          };
          session.listeners.add(sessionListener);

          if (session.buffer.length) {
            receivedOutput = true;
            clearConnectionTimer();
            notify({ state: "connected" });
            openedTerminal.write(session.buffer.join(""));
            session.buffer.length = 0;
          }
          if (session.connected) {
            safeFit();
            sendLatestResize(true);
            openedTerminal.focus();
          }
        } catch (reason: unknown) {
          clearConnectionTimer();
          notify({ state: "error", message: errorMessage(reason) });
        }
      };

      void start();

      return () => {
        disposed = true;
        clearConnectionTimer();
        if (resizeFrame !== undefined) window.cancelAnimationFrame(resizeFrame);
        resizeObserver?.disconnect();
        if (session && sessionListener) session.listeners.delete(sessionListener);
        releaseTerminalSession(sessionKey);
        inputSubscription?.dispose();
        resizeSubscription?.dispose();
        webglAddon?.dispose();
        terminal?.dispose();
        terminalRef.current = null;
        fitAddonRef.current = null;
        searchAddonRef.current = null;
        sessionRef.current = null;
      };
      // fontSize and active are synced via dedicated effects without tearing down the PTY session.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [agentId, agentPlatform, reconnectAttempt, sessionId, targetId, targetLabel]);

    return (
      <div
        ref={container}
        onContextMenu={onContextMenu}
        aria-label={`Interactive ${platform.name} terminal for ${targetLabel}`}
        className="relative min-h-0 flex-1 cursor-text overflow-hidden bg-[#0b0f0e] px-3 py-2 outline-none [&_.xterm]:h-full [&_.xterm-viewport]:!bg-[#0b0f0e]"
      />
    );
  },
);
