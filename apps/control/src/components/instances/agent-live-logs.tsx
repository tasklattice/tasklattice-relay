import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  PodLogViewer,
  type PodLogConnectionState,
} from "@/components/shared/pod-log-viewer";
import { api } from "@/lib/api";
import {
  acquireTerminalSession,
  releaseTerminalSession,
  resetTerminalSession,
  type TerminalSession,
  type TerminalSessionEvent,
} from "@/lib/terminal-session";

const MAX_LOG_LINES = 10_000;

function appendLogChunk(
  current: readonly string[],
  pendingRef: { current: string },
  chunk: string,
): string[] {
  const normalized = (pendingRef.current + chunk)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  const parts = normalized.split("\n");
  pendingRef.current = parts.pop() ?? "";
  if (!parts.length) return current as string[];
  const next = [...current, ...parts];
  return next.length > MAX_LOG_LINES
    ? next.slice(next.length - MAX_LOG_LINES)
    : next;
}

export function AgentLiveLogs({
  containers,
  defaultContainer = "agent",
  extraActions,
  initContainers,
  instanceId,
  podName,
  streamLabel,
}: {
  containers?: readonly string[];
  defaultContainer?: string;
  extraActions?: ReactNode;
  initContainers?: readonly string[];
  instanceId: string;
  podName: string;
  streamLabel?: string;
}) {
  const mainContainers = containers?.length ? containers : [defaultContainer];
  const initContainerList = initContainers ?? [];
  const totalContainers = mainContainers.length + initContainerList.length;
  const [container, setContainer] = useState(defaultContainer);
  const [previous, setPrevious] = useState(false);
  const [tailLines, setTailLines] = useState(500);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PodLogConnectionState>("connecting");
  const [message, setMessage] = useState("Connecting to Agent console logs…");
  const [lines, setLines] = useState<string[]>([]);
  const pendingChunkRef = useRef("");

  useEffect(() => {
    const valid = mainContainers.includes(container) || initContainerList.includes(container);
    if (!valid) {
      setContainer(mainContainers[0] ?? initContainerList[0] ?? defaultContainer);
    }
  }, [containers, initContainers, container, defaultContainer]);

  useEffect(() => {
    const sessionKey = `agent-logs/${instanceId}/${container}/${previous ? "prev" : "cur"}/${tailLines}`;
    if (attempt > 0) resetTerminalSession(sessionKey);
    pendingChunkRef.current = "";
    setLines([]);
    setState("connecting");
    setMessage("Connecting to Agent console logs…");
    let disposed = false;
    let session: TerminalSession | undefined;
    let listener: ((event: TerminalSessionEvent) => void) | undefined;

    const pushChunk = (data: string) => {
      setLines((prev) => appendLogChunk(prev, pendingChunkRef, data));
    };

    const start = async () => {
      try {
        session = await acquireTerminalSession(sessionKey, async () => {
          const created = await api.createInstanceLogSession(instanceId, {
            ...(totalContainers > 1 ? { container } : {}),
            tailLines,
            timestamps: true,
            previous,
          });
          const protocol = location.protocol === "https:" ? "wss:" : "ws:";
          return `${protocol}//${location.host}${created.websocketUrl}`;
        });
        if (disposed) {
          releaseTerminalSession(sessionKey);
          return;
        }
        listener = (event) => {
          if (disposed) return;
          if (event.type === "open") {
            setState("connected");
            setMessage(
              previous
                ? "Previous restart"
                : totalContainers > 1
                  ? `Streaming ${container}`
                  : "Streaming console",
            );
          } else if (event.type === "message") {
            pushChunk(event.data);
          } else if (event.type === "close") {
            if (pendingChunkRef.current) {
              const tail = pendingChunkRef.current;
              pendingChunkRef.current = "";
              setLines((prev) => [...prev, tail]);
            }
            setState("closed");
            setMessage(event.event.reason || "Stream ended");
          } else if (event.type === "error") {
            setState("error");
            setMessage("Unable to connect to the live log stream");
          }
        };
        session.listeners.add(listener);
        if (session.buffer.length) {
          pushChunk(session.buffer.join(""));
          session.buffer.length = 0;
        }
        if (session.connected) {
          setState("connected");
          setMessage(
            previous
              ? "Previous restart"
              : totalContainers > 1
                ? `Streaming ${container}`
                : "Streaming console",
          );
        }
      } catch (error) {
        if (disposed) return;
        setState("error");
        setMessage(
          error instanceof Error ? error.message : "Live logs unavailable",
        );
      }
    };
    void start();
    return () => {
      disposed = true;
      if (session && listener) session.listeners.delete(listener);
      releaseTerminalSession(sessionKey);
    };
  }, [attempt, container, totalContainers, instanceId, podName, previous, tailLines]);

  return (
    <PodLogViewer
      container={container}
      containers={mainContainers}
      extraActions={extraActions}
      initContainers={initContainerList}
      lines={lines}
      onContainerChange={(next) => {
        setContainer(next);
        setAttempt((value) => value + 1);
      }}
      onPreviousChange={(next) => {
        setPrevious(next);
        setAttempt((value) => value + 1);
      }}
      onTailLinesChange={(next) => {
        setTailLines(next);
        setAttempt((value) => value + 1);
      }}
      onReconnect={() => setAttempt((value) => value + 1)}
      podName={podName}
      previous={previous}
      state={state}
      statusMessage={message}
      {...(streamLabel ? { streamLabel } : {})}
      tailLines={tailLines}
    />
  );
}
